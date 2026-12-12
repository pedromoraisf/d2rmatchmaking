// The room list through the whole app (room-list RLS-11 … RLS-15): a durable room event on the bus marks its room, a window
// of one second sends one `rooms.changed`, and the stream that opened with `rooms=1` gets it after its snapshot.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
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
const FRAME_TIMEOUT_MS = 3_000;

let database: MigratedTestDatabase<AppDatabase>;
let clock: FakeClock;
let built: BuiltApp;
let baseUrl: string;
let rooms: PostgresLobbyRoomRepository;
const readers: ReadableStreamDefaultReader<Uint8Array>[] = [];
let sequence = 700;
let eventId = 1000;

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
  clock = new FakeClock(START);
  rooms = new PostgresLobbyRoomRepository(database.db as never, clock);
  built = await buildApp({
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
  baseUrl = await built.app.listen({ host: '127.0.0.1', port: 0 });
});

afterEach(async () => {
  for (const reader of readers.splice(0)) {
    await reader.cancel().catch(() => undefined);
  }
  built.hub.closeAll();
  await built.app.close();
});

async function signIn(): Promise<string> {
  const login = await built.app.inject({
    method: 'POST',
    url: '/v1/auth/test-login',
    headers: { origin: SITE_ORIGIN, 'content-type': 'application/json' },
    payload: { name: `p${randomUUID().replaceAll('-', '').slice(0, 14)}` },
  });
  const header = login.headers['set-cookie'];
  const first = Array.isArray(header) ? header[0] : header;
  return typeof first === 'string' ? (first.split(';')[0] ?? '') : '';
}

interface Frame {
  readonly event?: string;
  readonly data?: unknown;
}

/** Reads the data frames of a site stream. */
async function openStream(cookie: string, query: string) {
  const response = await fetch(`${baseUrl}/v1/stream${query}`, { headers: { cookie } });
  const reader = (response.body as ReadableStream<Uint8Array>).getReader();
  readers.push(reader);
  const decoder = new TextDecoder();
  let buffer = '';
  const raws: string[] = [];
  return {
    raws,
    async next(): Promise<Frame> {
      for (;;) {
        const separator = buffer.indexOf('\n\n');
        if (separator !== -1) {
          const raw = buffer.slice(0, separator);
          buffer = buffer.slice(separator + 2);
          raws.push(raw);
          if (raw.startsWith(':')) continue;
          const frame: { event?: string; data?: unknown } = {};
          for (const line of raw.split('\n')) {
            if (line.startsWith('event: ')) frame.event = line.slice(7);
            if (line.startsWith('data: ')) frame.data = JSON.parse(line.slice(6));
          }
          return frame;
        }
        const chunk = await Promise.race([
          reader.read(),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error(`no frame within ${FRAME_TIMEOUT_MS} ms`)), FRAME_TIMEOUT_MS),
          ),
        ]);
        if (chunk.done) throw new Error('the stream ended');
        buffer += decoder.decode(chunk.value, { stream: true });
      }
    },
  };
}

async function openRoom(overrides: Partial<MatchFormedPayload> = {}): Promise<LobbyRoom> {
  const members = Array.from({ length: 8 }, (_, index) => ({
    accountId: randomUUID(),
    characterId: null,
    joinOrder: index + 1,
    role: index === 0 ? ('host' as const) : ('member' as const),
  }));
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
    (sequence += 1),
    new RandomUuidGenerator(),
    START,
  );
  if (!opened.ok) throw new Error('expected the room to open');
  await database.db
    .transaction()
    .execute((trx) => rooms.insert(trx as unknown as Transaction, opened.value.room));
  return opened.value.room;
}

async function leave(room: LobbyRoom, accountId: string): Promise<LobbyRoom> {
  const left = room.leave(accountId);
  if (!left.ok) throw new Error('expected the member to leave');
  await database.db
    .transaction()
    .execute((trx) => rooms.save(trx as unknown as Transaction, left.value.room));
  return left.value.room;
}

/** What the relay does after a room commit: the durable event reaches the bus. */
async function announce(room: LobbyRoom): Promise<void> {
  await built.bus.publish({
    kind: 'durable',
    id: BigInt((eventId += 1)),
    event: {
      type: 'RoomStageChanged',
      payload: { roomId: room.id, stage: room.stage, members: room.members },
    },
  });
}

describe('the room list through the app', () => {
  it('opens with the list and then gets one change for a room that gained a free slot (RLS-11, RLS-12)', async () => {
    const cookie = await signIn();
    const stream = await openStream(cookie, '?rooms=1');
    const snapshot = await stream.next();
    expect(snapshot).toMatchObject({
      event: 'rooms.snapshot',
      data: { region: 'americas', seq: 0, rooms: [] },
    });

    const full = await openRoom();
    const room = await leave(full, full.members[7]?.accountId ?? '');
    await announce(room);
    clock.advance(1000);
    await new Promise((resolve) => setTimeout(resolve, 50));

    const change = await stream.next();
    expect(change.event).toBe('rooms.changed');
    expect(change.data).toMatchObject({ seq: 1, changed: [], removed: [] });
    expect((change.data as { added: { id: string; members: number }[] }).added).toMatchObject([
      { id: room.id, members: 7, capacity: 8, origin: 'platform' },
    ]);
  });

  it('a stream that does not watch gets nothing of the list (RLS-15)', async () => {
    const cookie = await signIn();
    const plain = await openStream(cookie, '');
    const watching = await openStream(cookie, '?rooms=1');
    await watching.next();
    const full = await openRoom();
    const room = await leave(full, full.members[7]?.accountId ?? '');

    await announce(room);
    clock.advance(1000);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect((await watching.next()).event).toBe('rooms.changed');

    await built.bus.publish({
      kind: 'durable',
      id: 999_999_999n,
      event: { type: 'CharactersRecorded', payload: { accountId: 'x' } },
    });
    await expect(plain.next()).rejects.toThrow(/no frame/);
  });

  it("another region's room does not reach an Americas stream (RLS-15)", async () => {
    const cookie = await signIn();
    const stream = await openStream(cookie, '?rooms=1');
    await stream.next();
    const europe = await openRoom({ region: 'europe' });
    const room = await leave(europe, europe.members[7]?.accountId ?? '');

    await announce(room);
    clock.advance(1000);
    await new Promise((resolve) => setTimeout(resolve, 50));

    await expect(stream.next()).rejects.toThrow(/no frame/);
  });

  it('a site stream opened with the address the load journey builds starts with the list (RLS-18)', async () => {
    // The k6 journey opens `BASE + '/v1/stream?rooms=1'`; read the address from the script, so the two cannot drift apart.
    const script = readFileSync(
      new URL('../../../../../scripts/load/k6/journey.mjs', import.meta.url),
      'utf8',
    );
    const address = /BASE \+ '(\/v1\/stream\?[^']*)'/.exec(script)?.[1];
    expect(address, 'the journey opens a stream with a query').toBeDefined();
    const cookie = await signIn();

    const stream = await openStream(cookie, (address ?? '').replace('/v1/stream', ''));

    const first = await stream.next();
    expect(first.event).toBe('rooms.snapshot');
    expect(JSON.stringify(first.data).length).toBeGreaterThan(0);
  });

  it("the load run's model of the snapshot is the size of the real frame (RLS-18)", async () => {
    // The load run cannot measure a snapshot (it falls at connect, outside the window), so it models one: `snapshotFrameBytes`.
    // The same 10 rooms, with the facts `rowOf` gives them, are made here and the real frame is measured.
    const modelPath = new URL('../../../../../scripts/load/lib/listed-rooms.mjs', import.meta.url).href;
    const model = (await import(modelPath)) as {
      LISTED_ROOMS: number;
      roomIdOf(index: number): string;
      memberIdOf(index: number, member: number): string;
      gameNameOf(index: number): string;
      snapshotFrameBytes(count: number): number;
    };
    for (let index = 1; index <= model.LISTED_ROOMS; index += 1) {
      const id = model.roomIdOf(index);
      const gameNumber = Number(model.gameNameOf(index).split('-')[1]);
      const members = Array.from({ length: 8 }, (_, offset) => ({
        accountId: model.memberIdOf(index, offset + 1),
        characterId: null,
        joinOrder: offset + 1,
        role: offset === 0 ? ('host' as const) : ('member' as const),
      }));
      const opened = LobbyRoom.fromMatch(
        {
          matchId: id,
          mode: 'leveling',
          activity: 'baal',
          difficulty: 'hell',
          region: 'americas',
          ladder: 'sc-ladder',
          era: 'lod',
          members,
        },
        gameNumber,
        { next: () => id },
        START,
      );
      if (!opened.ok) throw new Error('expected the room to open');
      await database.db
        .transaction()
        .execute((trx) => rooms.insert(trx as unknown as Transaction, opened.value.room));
      let room = opened.value.room;
      for (const leaving of members.slice(3)) {
        const left = room.leave(leaving.accountId);
        if (!left.ok) throw new Error('expected the member to leave');
        room = left.value.room;
      }
      await database.db.transaction().execute((trx) => rooms.save(trx as unknown as Transaction, room));
    }
    const cookie = await signIn();

    const stream = await openStream(cookie, '?rooms=1');
    const first = await stream.next();

    expect(first.event).toBe('rooms.snapshot');
    expect((first.data as { rooms: unknown[] }).rooms).toHaveLength(model.LISTED_ROOMS);
    // The frame on the wire is `id: <cursor>.<n>`, the event and the data; the journey counts the last two (`frameBytes`).
    const raw = stream.raws[0] ?? '';
    const counted = Buffer.byteLength(raw.slice(raw.indexOf('event: ')) + '\n\n');
    expect(counted).toBe(model.snapshotFrameBytes(model.LISTED_ROOMS));
  });
});
