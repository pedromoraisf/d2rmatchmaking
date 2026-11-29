import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createMigratedTestDatabase,
  type MigratedTestDatabase,
} from '../../../test/support/migrated-database.ts';
import {
  FakeClock,
  FakeScheduler,
  type MatchFormedPayload,
  type Transaction,
} from '../../shared-kernel/index.ts';
import { LobbyRoom } from '../../modules/lobby-room/domain/lobby-room.ts';
import { PostgresLobbyRoomRepository } from '../../modules/lobby-room/adapters/postgres/postgres-lobby-room-repository.ts';
import { buildApp, type AppDatabase, type BuiltApp } from '../app.ts';
import { NodeRandomSource, RandomUuidGenerator } from '../runtime.ts';

const START = new Date('2026-11-28T12:00:00.000Z');
const SITE_ORIGIN = 'https://site.example';

let database: MigratedTestDatabase<AppDatabase>;
let app: BuiltApp;
let rooms: PostgresLobbyRoomRepository;
let sequence = 1000;

beforeAll(async () => {
  database = await createMigratedTestDatabase<AppDatabase>();
});

afterAll(async () => {
  await database.close();
});

beforeEach(async () => {
  for (const table of ['observations', 'runs', 'members', 'rooms']) {
    await database.pool.query(`delete from lobby.${table}`);
  }
  const clock = new FakeClock(START);
  rooms = new PostgresLobbyRoomRepository(database.db as never, clock);
  app = await buildApp({
    db: database.db,
    config: { stagingEndpoints: true, minAgentVersion: '0.0.1', siteOrigin: SITE_ORIGIN, trustProxyHops: 1 },
    clock,
    scheduler: new FakeScheduler(clock),
    random: new NodeRandomSource(),
    ids: new RandomUuidGenerator(),
    logSink: new Writable({
      write(_chunk, _encoding, callback) {
        callback();
      },
    }),
  });
});

afterEach(async () => {
  await app.app.close();
});

async function signIn(): Promise<{ cookie: string; accountId: string }> {
  const name = `p${randomUUID().replaceAll('-', '').slice(0, 14)}`;
  const response = await app.app.inject({
    method: 'POST',
    url: '/v1/auth/test-login',
    headers: { origin: SITE_ORIGIN, 'content-type': 'application/json' },
    payload: { name },
  });
  const header = response.headers['set-cookie'];
  const setCookie = Array.isArray(header) ? (header[0] ?? '') : String(header ?? '');
  return {
    cookie: setCookie.split(';')[0] ?? '',
    accountId: (response.json() as { accountId: string }).accountId,
  };
}

function list(cookie: string | undefined, query = '') {
  return app.app.inject({
    method: 'GET',
    url: `/v1/rooms${query}`,
    ...(cookie === undefined ? {} : { headers: { cookie } }),
  });
}

/** A live room of eight with one slot freed, so it is listed. */
async function openRoom(overrides: Partial<MatchFormedPayload> = {}, at: Date = START): Promise<string> {
  const members = Array.from({ length: 8 }, (_, index) => ({
    accountId: randomUUID(),
    characterId: null,
    joinOrder: index + 1,
    role: index === 0 ? ('host' as const) : ('member' as const),
  }));
  sequence += 1;
  const opened = LobbyRoom.fromMatch(
    {
      matchId: randomUUID(),
      mode: 'leveling',
      activity: 'baal',
      difficulty: 'hell',
      region: 'americas',
      ladder: 'sc-ladder',
      era: 'lod',
      members,
      ...overrides,
    },
    sequence,
    new RandomUuidGenerator(),
    at,
  );
  if (!opened.ok) {
    throw new Error('expected the room to open');
  }
  await database.db
    .transaction()
    .execute((trx) => rooms.insert(trx as unknown as Transaction, opened.value.room));
  const left = opened.value.room.leave(members[7]?.accountId ?? '');
  if (!left.ok) {
    throw new Error('expected the member to leave');
  }
  await database.db
    .transaction()
    .execute((trx) => rooms.save(trx as unknown as Transaction, left.value.room));
  return opened.value.room.id;
}

describe('GET /v1/rooms', () => {
  it('answers 401 and lists nothing without a session (RLS-03)', async () => {
    await openRoom();

    const response = await list(undefined);

    expect(response.statusCode).toBe(401);
    expect(response.body).not.toContain('mmbaalh');
  });

  it('lists the rooms of the player region, named, with no-store (RLS-02, RLS-04)', async () => {
    const { cookie } = await signIn();
    const americas = await openRoom();
    await openRoom({ region: 'europe' });

    const response = await list(cookie);

    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    const body = response.json() as { region: string; rooms: { id: string; origin: string }[] };
    expect(body.region).toBe('americas');
    expect(body.rooms.map((row) => row.id)).toEqual([americas]);
    expect(body.rooms[0]?.origin).toBe('platform');
  });

  it('does not list a room opened by the staging test match, which is full from the start', async () => {
    const { cookie } = await signIn();
    await app.app.inject({
      method: 'POST',
      url: '/v1/staging/match-formed',
      headers: { origin: SITE_ORIGIN, 'content-type': 'application/json', cookie },
      payload: {},
    });
    await app.relay.settled();

    expect(((await list(cookie)).json() as { rooms: unknown[] }).rooms).toEqual([]);
  });

  it('refuses a region parameter and an activity outside the glossary with 400 (RLS-04, RLS-05)', async () => {
    const { cookie } = await signIn();

    expect((await list(cookie, '?region=europe')).statusCode).toBe(400);
    expect((await list(cookie, '?activity=rush')).statusCode).toBe(400);
    expect((await list(cookie, '?freeSlot=false')).statusCode).toBe(400);
  });

  it('keeps the rooms that match the filters (RLS-05)', async () => {
    const { cookie } = await signIn();
    const baal = await openRoom();
    await openRoom({ activity: 'chaos' });
    await openRoom({ ladder: 'hc-nonladder' });

    const response = await list(
      cookie,
      '?activity=baal&ladder=ladder&core=softcore&difficulty=hell&origin=platform',
    );

    expect((response.json() as { rooms: { id: string }[] }).rooms.map((row) => row.id)).toEqual([baal]);
    expect(((await list(cookie, '?origin=spotted')).json() as { rooms: unknown[] }).rooms).toEqual([]);
  });

  it('refuses joinable with no character with 400, and a character that is not the player with 404 (RLS-07, RLS-08)', async () => {
    const { cookie } = await signIn();
    const other = await signIn();
    const stranger = await database.db
      .insertInto('identity.characters')
      .values({
        account_id: other.accountId,
        name: `Strange${randomUUID()
          .slice(0, 4)
          .replaceAll(/[0-9-]/g, 'a')}`,
        class: 'paladin',
        level: 80,
        hardcore: false,
        ladder: 'ladder',
        era: 'lod',
        unlocked_difficulties: ['normal', 'nightmare', 'hell'],
        read_at: START,
      })
      .returning('id')
      .executeTakeFirstOrThrow();

    expect((await list(cookie, '?joinable=true')).statusCode).toBe(400);
    expect((await list(cookie, `?characterId=${stranger.id}`)).statusCode).toBe(404);
  });

  it("gives each row the fit of the player's character and filters by it (RLS-07, RLS-08)", async () => {
    const { cookie, accountId } = await signIn();
    const fits = await openRoom();
    const no = await openRoom({ ladder: 'sc-nonladder' });
    const character = await database.db
      .insertInto('identity.characters')
      .values({
        account_id: accountId,
        name: `Sorc${randomUUID()
          .slice(0, 4)
          .replaceAll(/[0-9-]/g, 'a')}`,
        class: 'sorceress',
        level: 80,
        hardcore: false,
        ladder: 'ladder',
        era: 'lod',
        unlocked_difficulties: ['normal', 'nightmare', 'hell'],
        read_at: START,
      })
      .returning('id')
      .executeTakeFirstOrThrow();

    const all = (await list(cookie, `?characterId=${character.id}`)).json() as {
      rooms: { id: string; fit: unknown }[];
    };
    const joinable = (await list(cookie, `?characterId=${character.id}&joinable=true`)).json() as {
      rooms: { id: string }[];
    };

    expect(Object.fromEntries(all.rooms.map((row) => [row.id, row.fit]))).toEqual({
      [fits]: { ok: true },
      [no]: { ok: false, reasons: ['ladder-mismatch'] },
    });
    expect(joinable.rooms.map((row) => row.id)).toEqual([fits]);
  });

  it('carries counts and facts only: no account, no member, no name on the wire (RLS-10)', async () => {
    const { cookie } = await signIn();
    const id = await openRoom();
    const members = await database.db
      .selectFrom('lobby.members')
      .select('account_id')
      .where('room_id', '=', id)
      .execute();

    const response = await list(cookie);

    const row = (response.json() as { rooms: Record<string, unknown>[] }).rooms[0] ?? {};
    expect(Object.keys(row).sort()).toEqual(
      [
        'acceptsJoin',
        'activity',
        'capacity',
        'core',
        'difficulty',
        'era',
        'gameName',
        'id',
        'ladder',
        'members',
        'origin',
        'stage',
        'tags',
      ].sort(),
    );
    expect(row['members']).toBe(7);
    for (const member of members) {
      expect(response.body).not.toContain(member.account_id);
    }
  });
});

describe('GET /v1/me (D-02)', () => {
  it('names the region of the player, the Americas by default', async () => {
    const { cookie } = await signIn();

    const response = await app.app.inject({ method: 'GET', url: '/v1/me', headers: { cookie } });

    expect((response.json() as { region: string }).region).toBe('americas');
  });
});
