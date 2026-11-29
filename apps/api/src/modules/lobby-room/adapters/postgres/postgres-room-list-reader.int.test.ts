import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createMigratedTestDatabase,
  type MigratedTestDatabase,
} from '../../../../../test/support/migrated-database.ts';
import {
  FakeClock,
  type IdGenerator,
  type MatchFormedPayload,
  type Transaction,
} from '../../../../shared-kernel/index.ts';
import { LobbyRoom } from '../../domain/lobby-room.ts';
import { PostgresLobbyRoomRepository } from './postgres-lobby-room-repository.ts';
import { PostgresRoomListReader } from './postgres-room-list-reader.ts';
import type { LobbyDatabase } from './schema.ts';

const NOW = new Date('2026-11-28T12:00:00.000Z');
const ids: IdGenerator = { next: () => randomUUID() };

let database: MigratedTestDatabase<LobbyDatabase>;
let rooms: PostgresLobbyRoomRepository;
let reader: PostgresRoomListReader;
let sequence = 100;

beforeAll(async () => {
  database = await createMigratedTestDatabase<LobbyDatabase>();
});

afterAll(async () => {
  await database.close();
});

beforeEach(async () => {
  for (const table of ['observations', 'runs', 'members', 'rooms']) {
    await database.pool.query(`delete from lobby.${table}`);
  }
  rooms = new PostgresLobbyRoomRepository(database.db, new FakeClock(NOW));
  reader = new PostgresRoomListReader(database.db);
});

async function inTransaction<T>(work: (tx: Transaction) => Promise<T>): Promise<T> {
  return database.db.transaction().execute((trx) => work(trx as unknown as Transaction));
}

function match(overrides: Partial<MatchFormedPayload> = {}): MatchFormedPayload {
  return {
    matchId: randomUUID(),
    mode: 'leveling',
    activity: 'baal',
    difficulty: 'hell',
    region: 'americas',
    ladder: 'sc-ladder',
    era: 'lod',
    members: Array.from({ length: 8 }, (_, index) => ({
      accountId: randomUUID(),
      characterId: null,
      joinOrder: index + 1,
      role: index === 0 ? ('host' as const) : ('member' as const),
    })),
    ...overrides,
  };
}

async function open(payload: MatchFormedPayload, at: Date = NOW): Promise<LobbyRoom> {
  sequence += 1;
  const opened = LobbyRoom.fromMatch(payload, sequence, ids, at);
  if (!opened.ok) {
    throw new Error('expected the room to open');
  }
  await inTransaction((tx) => rooms.insert(tx, opened.value.room));
  return opened.value.room;
}

async function leave(room: LobbyRoom, accountId: string): Promise<LobbyRoom> {
  const left = room.leave(accountId);
  if (!left.ok) {
    throw new Error('expected the member to leave');
  }
  await inTransaction((tx) => rooms.save(tx, left.value.room));
  return left.value.room;
}

describe('Postgres RoomListReader (RLS-01, RLS-02, RLS-04)', () => {
  it('writes and restores the listing facts of a room', async () => {
    const room = await open(match({ region: 'europe', ladder: 'hc-nonladder', era: 'rotw' }));

    expect((await rooms.findById(room.id))?.listing).toEqual({
      region: 'europe',
      ladder: 'hc-nonladder',
      era: 'rotw',
      capacity: 8,
    });
  });

  it('lists a room that has a free slot, with the members still in it', async () => {
    const payload = match();
    const room = await open(payload);
    await leave(room, payload.members[7]?.accountId ?? '');

    expect(await reader.listLive('americas')).toEqual([
      {
        id: room.id,
        origin: 'platform',
        region: 'americas',
        gameName: room.gameName.value,
        activity: 'baal',
        difficulty: 'hell',
        ladder: 'ladder',
        core: 'softcore',
        era: 'lod',
        stage: 'formed',
        members: 7,
        capacity: 8,
        tags: [],
      },
    ]);
  });

  it('does not list a full room', async () => {
    await open(match());

    expect(await reader.listLive('americas')).toEqual([]);
  });

  it('lists only the asked region', async () => {
    const europe = match({ region: 'europe' });
    const room = await open(europe);
    await leave(room, europe.members[7]?.accountId ?? '');

    expect(await reader.listLive('americas')).toEqual([]);
    expect((await reader.listLive('europe')).map((row) => row.id)).toEqual([room.id]);
  });

  it('does not list a room that has ended', async () => {
    const payload = match();
    const room = await open(payload);
    const left = await leave(room, payload.members[7]?.accountId ?? '');
    const closed = left.close(left.hostAccountId);
    if (!closed.ok) {
      throw new Error('expected the host to close it');
    }
    await inTransaction((tx) => rooms.save(tx, closed.value.room));

    expect(await reader.listLive('americas')).toEqual([]);
  });

  it('never lists a room that has no facts', async () => {
    const payload = match();
    const room = await open(payload);
    await leave(room, payload.members[7]?.accountId ?? '');
    await database.pool.query(
      'update lobby.rooms set region = null, ladder = null, era = null, capacity = null where id = $1',
      [room.id],
    );

    expect(await reader.listLive('americas')).toEqual([]);
  });

  it('never lists a room older than migration 0012, which has no capacity', async () => {
    const payload = match();
    const room = await open(payload);
    await leave(room, payload.members[7]?.accountId ?? '');
    await database.pool.query('update lobby.rooms set capacity = null where id = $1', [room.id]);

    expect(await reader.listLive('americas')).toEqual([]);
  });

  it('lists the oldest room first', async () => {
    const newer = match();
    const older = match({ activity: 'chaos' });
    const newerRoom = await open(newer, new Date('2026-11-28T12:05:00.000Z'));
    const olderRoom = await open(older, new Date('2026-11-28T12:00:00.000Z'));
    await leave(newerRoom, newer.members[7]?.accountId ?? '');
    await leave(olderRoom, older.members[7]?.accountId ?? '');

    expect((await reader.listLive('americas')).map((row) => row.id)).toEqual([olderRoom.id, newerRoom.id]);
  });

  it('names a PvP room by its format and counts its members', async () => {
    const duel = match({
      mode: 'pvp',
      activity: 'pvp',
      members: [
        { accountId: randomUUID(), characterId: null, joinOrder: 1, role: 'host' },
        { accountId: randomUUID(), characterId: null, joinOrder: 2, role: 'member' },
      ],
    });
    const room = await open(duel);
    await leave(room, duel.members[1]?.accountId ?? '');

    const [row] = await reader.listLive('americas');

    expect(row).toMatchObject({ activity: 'duel1v1', members: 1, capacity: 2 });
  });
});
