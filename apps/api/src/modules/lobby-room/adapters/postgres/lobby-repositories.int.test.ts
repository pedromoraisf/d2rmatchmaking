import { randomUUID } from 'node:crypto';
import type { KyselyPlugin } from 'kysely';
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
import { GameName } from '../../domain/game-name.ts';
import { LobbyRoom, type RoomChange } from '../../domain/lobby-room.ts';
import { Observation } from '../../domain/observation.ts';
import { newestRoomIdQuery } from './newest-room-query.ts';
import { PostgresGameNameSequence } from './postgres-game-name-sequence.ts';
import { PostgresLobbyRoomRepository } from './postgres-lobby-room-repository.ts';
import { PostgresObservationRepository } from './postgres-observation-repository.ts';
import { PostgresRoomTraceContexts } from './postgres-room-trace-contexts.ts';
import type { LobbyDatabase } from './schema.ts';

const NOW = new Date('2026-10-31T12:00:00.000Z');

let database: MigratedTestDatabase<LobbyDatabase>;
let rooms: PostgresLobbyRoomRepository;
let observations: PostgresObservationRepository;
let sequence: PostgresGameNameSequence;
let traceContexts: PostgresRoomTraceContexts;

beforeAll(async () => {
  database = await createMigratedTestDatabase<LobbyDatabase>();
});

afterAll(async () => {
  await database.close();
});

beforeEach(async () => {
  await database.pool.query('delete from lobby.observations');
  await database.pool.query('delete from lobby.runs');
  await database.pool.query('delete from lobby.members');
  await database.pool.query('delete from lobby.rooms');
  const clock = new FakeClock(NOW);
  rooms = new PostgresLobbyRoomRepository(database.db, clock);
  observations = new PostgresObservationRepository(database.db, clock);
  sequence = new PostgresGameNameSequence(database.db);
  traceContexts = new PostgresRoomTraceContexts(database.db);
});

/** Runs the work in a real transaction and hands it the opaque token, as the platform's unit of work does. */
async function inTransaction<T>(work: (tx: Transaction) => Promise<T>): Promise<T> {
  return database.db.transaction().execute((trx) => work(trx as unknown as Transaction));
}

const ids: IdGenerator = { next: () => randomUUID() };

/** A hell Baal match of two uuid accounts, the host being the lower join order (accounts are uuids in the schema). */
function match(matchId: string = randomUUID()): MatchFormedPayload {
  return {
    matchId,
    mode: 'leveling',
    activity: 'baal',
    difficulty: 'hell',
    region: 'americas',
    ladder: 'sc-ladder',
    era: 'rotw',
    members: [
      { accountId: randomUUID(), characterId: null, joinOrder: 2, role: 'member' },
      { accountId: randomUUID(), characterId: null, joinOrder: 1, role: 'host' },
    ],
  };
}

function formed(payload: MatchFormedPayload, n: number): LobbyRoom {
  const result = LobbyRoom.fromMatch(payload, n, ids, NOW);
  if (!result.ok) {
    throw new Error('expected the room to open');
  }
  return result.value.room;
}

function observation(agentId: string, idempotencyKey: string): Observation {
  const result = Observation.of({
    agentId,
    idempotencyKey,
    roomId: randomUUID(),
    accountId: randomUUID(),
    type: 'GAME_NAME_SEEN',
    run: 1,
    value: 'mmbaalh-12',
    confidence: 0.9,
    capturedAt: NOW,
  });
  if (!result.ok) {
    throw new Error('expected a valid observation');
  }
  return result.value;
}

describe('Lobby Room Postgres adapters', () => {
  it('openedAt returns the instant the room opened', async () => {
    const room = formed(match(), 13);
    await inTransaction((tx) => rooms.insert(tx, room));

    expect(await rooms.openedAt(room.id)).toEqual(NOW);
    expect(await rooms.openedAt(randomUUID())).toBeUndefined();
  });

  it('a room round-trips with members and run 1', async () => {
    const room = formed(match(), 12);
    await inTransaction((tx) => rooms.insert(tx, room));

    const found = await rooms.findById(room.id);

    expect(found?.id).toBe(room.id);
    expect(found?.matchId).toBe(room.matchId);
    expect(found?.stage).toBe('formed');
    expect(found?.currentRun).toBe(1);
    expect(found?.gameName.value).toBe('mmbaalh-12');
    expect(found?.hostAccountId).toBe(room.hostAccountId);
    expect(found?.members).toEqual(room.members);
    expect((await rooms.findByMatchId(room.matchId))?.id).toBe(room.id);
    expect((await rooms.findNewestByAccount(room.hostAccountId))?.id).toBe(room.id);
  });

  it('a second room with the same match_id fails on the unique constraint', async () => {
    const payload = match();
    await inTransaction((tx) => rooms.insert(tx, formed(payload, 12)));

    const duplicate = inTransaction((tx) => rooms.insert(tx, formed(payload, 13)));

    await expect(duplicate).rejects.toMatchObject({ code: '23505' });
  });

  it('reads a room written without a traceparent as having none', async () => {
    const room = formed(match(), 14);
    await inTransaction((tx) => rooms.insert(tx, room));

    expect(await traceContexts.find(room.id)).toBeNull();
  });

  it("stores and reads a room's traceparent", async () => {
    const room = formed(match(), 15);
    const traceparent = '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01';
    await inTransaction((tx) => rooms.insert(tx, room));

    await inTransaction((tx) => traceContexts.record(tx, room.id, traceparent));

    expect(await traceContexts.find(room.id)).toBe(traceparent);
  });

  it('two sequence values differ and increase', async () => {
    const first = await sequence.next();
    const second = await sequence.next();

    expect(first).toBeGreaterThan(0);
    expect(second).toBeGreaterThan(first);
  });

  it('the same idempotency key for two agents is stored twice, for one agent once', async () => {
    const agentA = randomUUID();
    const agentB = randomUUID();
    await inTransaction(async (tx) => {
      await observations.insert(tx, observation(agentA, 'shared-key'));
      await observations.insert(tx, observation(agentB, 'shared-key'));
    });

    const stored = await database.pool.query<{ count: string }>(
      `select count(*)::text as count from lobby.observations where idempotency_key = 'shared-key'`,
    );
    expect(stored.rows[0]?.count).toBe('2');
    expect(await observations.exists(agentA, 'shared-key')).toBe(true);
    expect(await observations.exists(agentB, 'shared-key')).toBe(true);
    expect(await observations.exists(randomUUID(), 'shared-key')).toBe(false);

    const again = inTransaction((tx) => observations.insert(tx, observation(agentA, 'shared-key')));
    await expect(again).rejects.toMatchObject({ code: '23505' });
  });
});

describe('the room stages in Postgres (lobby-rooms)', () => {
  const LATER = new Date('2026-10-31T12:05:00.000Z');

  /** A three-member room in `formed`; member 1 hosts. */
  function trio(): LobbyRoom {
    const payload = match();
    return formed(
      {
        ...payload,
        members: [
          ...payload.members,
          { accountId: randomUUID(), characterId: null, joinOrder: 3, role: 'member' as const },
        ],
      },
      21,
    );
  }

  function changed(change: RoomChange | null): LobbyRoom {
    if (change === null) {
      throw new Error('expected a change');
    }
    return change.room;
  }

  function seen(room: LobbyRoom, accountId: string): LobbyRoom {
    const made = Observation.of({
      agentId: randomUUID(),
      idempotencyKey: randomUUID(),
      roomId: room.id,
      accountId,
      type: 'GAME_NAME_SEEN',
      run: room.currentRun,
      value: room.gameName.value,
      confidence: 0.9,
      capturedAt: NOW,
    });
    if (!made.ok) {
      throw new Error('expected an observation');
    }
    const outcome = room.observe(made.value);
    if (outcome.outcome === 'ignored') {
      throw new Error('expected a change');
    }
    return outcome.room;
  }

  async function save(room: LobbyRoom): Promise<void> {
    await inTransaction((tx) => rooms.save(tx, room));
  }

  it('stores when the room entered awaiting_host and reads it back', async () => {
    const room = trio();
    await inTransaction((tx) => rooms.insert(tx, room));
    const waiting = changed(room.markAssignmentDelivered(room.hostAccountId, LATER));

    await save(waiting);

    const found = await rooms.findById(room.id);
    expect(found?.stage).toBe('awaiting_host');
    expect(found?.awaitingSince).toEqual(LATER);
    expect(found?.expiresAt).toEqual(new Date(LATER.getTime() + 180_000));
  });

  it('stores each confirmation for the current run and the stage that follows', async () => {
    const room = trio();
    await inTransaction((tx) => rooms.insert(tx, room));
    const [host, second, third] = room.members.map((member) => member.accountId) as [string, string, string];
    let current = changed(room.markAssignmentDelivered(host, NOW));
    current = seen(current, host);
    await save(current);
    expect((await rooms.findById(room.id))?.members.map((member) => member.confirmed)).toEqual([
      true,
      false,
      false,
    ]);

    current = seen(seen(current, second), third);
    await save(current);

    const found = await rooms.findById(room.id);
    expect(found?.stage).toBe('active');
    expect(found?.members.map((member) => member.confirmed)).toEqual([true, true, true]);
  });

  it('stores the game closed mark for the current run, reads it back, and clears it with the next run (GCM-01, GCM-03)', async () => {
    const room = trio();
    await inTransaction((tx) => rooms.insert(tx, room));
    const [host, second, third] = room.members.map((member) => member.accountId) as [string, string, string];
    let current = seen(changed(room.markAssignmentDelivered(host, NOW)), host);
    current = seen(seen(current, second), third);
    const stopped = changed(current.gameStopped(second));
    await save(stopped);

    const found = await rooms.findById(room.id);
    expect(found?.members.map((member) => member.gameClosed === true)).toEqual([false, true, false]);
    expect(found?.members.map((member) => member.confirmed)).toEqual([true, true, true]);

    const back = seen(stopped, second);
    await save(back);
    expect((await rooms.findById(room.id))?.members.some((member) => member.gameClosed === true)).toBe(false);

    await save(stopped);
    const name = GameName.of('baal', 'hell', 22);
    if (!name.ok) {
      throw new Error('expected a name');
    }
    const next = stopped.openNextRun(host, name.value, LATER);
    if (!next.ok) {
      throw new Error('expected a next run');
    }
    await save(next.value.room);
    expect((await rooms.findById(room.id))?.members.some((member) => member.gameClosed === true)).toBe(false);
  });

  it('clears the confirmations and adds the run when the next run opens', async () => {
    const room = trio();
    await inTransaction((tx) => rooms.insert(tx, room));
    const [host, second, third] = room.members.map((member) => member.accountId) as [string, string, string];
    let current = seen(changed(room.markAssignmentDelivered(host, NOW)), host);
    current = seen(seen(current, second), third);
    await save(current);
    const name = GameName.of('baal', 'hell', 22);
    if (!name.ok) {
      throw new Error('expected a name');
    }
    const next = current.openNextRun(host, name.value, LATER);
    if (!next.ok) {
      throw new Error('expected a next run');
    }

    await save(next.value.room);

    const found = await rooms.findById(room.id);
    expect(found).toMatchObject({ stage: 'awaiting_host', currentRun: 2 });
    expect(found?.gameName.value).toBe('mmbaalh-22');
    expect(found?.members.every((member) => !member.confirmed)).toBe(true);
    expect(await rooms.runsOf(room.id)).toEqual([
      { run: 1, gameName: room.gameName.value, openedAt: NOW },
      { run: 2, gameName: 'mmbaalh-22', openedAt: NOW },
    ]);
  });

  it('stores the reserved name of the next run, reads it back, and clears it when the room ends (RSC-27)', async () => {
    const payload = match();
    const opened = LobbyRoom.fromMatch(payload, 31, ids, NOW, 32);
    if (!opened.ok) {
      throw new Error('expected the room to open');
    }
    const room = opened.value.room;
    await inTransaction((tx) => rooms.insert(tx, room));
    expect((await rooms.findById(room.id))?.nextGameName?.value).toBe('mmbaalh-32');
    const column = await database.pool.query('select next_game_number from lobby.rooms where id = $1', [
      room.id,
    ]);
    expect(column.rows[0]).toEqual({ next_game_number: 32 });

    const closed = room.close(room.hostAccountId);
    if (!closed.ok) {
      throw new Error('expected the room to close');
    }
    await save(closed.value.room);

    expect((await rooms.findById(room.id))?.nextGameName).toBeNull();
    const cleared = await database.pool.query('select next_game_number from lobby.rooms where id = $1', [
      room.id,
    ]);
    expect(cleared.rows[0]).toEqual({ next_game_number: null });
  });

  it('reads a room stored with no reservation as holding none, and the next run keeps the reservation it was given', async () => {
    const room = trio();
    await inTransaction((tx) => rooms.insert(tx, room));
    expect((await rooms.findById(room.id))?.nextGameName).toBeNull();
    const [host, second, third] = room.members.map((member) => member.accountId) as [string, string, string];
    let current = seen(changed(room.markAssignmentDelivered(host, NOW)), host);
    current = seen(seen(current, second), third);
    const name = GameName.of('baal', 'hell', 40);
    const after = GameName.of('baal', 'hell', 41);
    if (!name.ok || !after.ok) {
      throw new Error('expected names');
    }
    const next = current.openNextRun(host, name.value, LATER, after.value);
    if (!next.ok) {
      throw new Error('expected a next run');
    }

    await save(next.value.room);

    const found = await rooms.findById(room.id);
    expect(found?.gameName.value).toBe('mmbaalh-40');
    expect(found?.nextGameName?.value).toBe('mmbaalh-41');
  });

  it('keeps a member who left out of the room, passes the host role on and skips the room for them', async () => {
    const room = trio();
    await inTransaction((tx) => rooms.insert(tx, room));
    const [host, second, third] = room.members.map((member) => member.accountId) as [string, string, string];
    const left = room.leave(host);
    if (!left.ok) {
      throw new Error('expected a leave');
    }

    await save(left.value.room);

    const found = await rooms.findById(room.id);
    expect(found?.members.map((member) => [member.accountId, member.role])).toEqual([
      [second, 'host'],
      [third, 'member'],
    ]);
    expect(found?.hostAccountId).toBe(second);
    expect(await rooms.findNewestByAccount(host)).toBeNull();
    expect((await rooms.findNewestByAccount(third))?.id).toBe(room.id);
    const row = await database.pool.query<{ left_at: Date | null }>(
      'select left_at from lobby.members where room_id = $1 and account_id = $2',
      [room.id, host],
    );
    expect(row.rows[0]?.left_at).toEqual(NOW);
  });

  it('reads a consistent room when the host leaves between its statements (LBR-07)', async () => {
    const room = trio();
    await inTransaction((tx) => rooms.insert(tx, room));
    const host = room.members[0]?.accountId as string;
    const left = room.leave(host);
    if (!left.ok) {
      throw new Error('expected a leave');
    }
    // Commits the leave right after the read of the room row, before the read of its members.
    let fired = false;
    const interleaving: KyselyPlugin = {
      transformQuery: (args) => args.node,
      transformResult: async (args) => {
        const first = (args.result.rows[0] ?? {}) as { host_account_id?: string };
        if (!fired && first.host_account_id === host) {
          fired = true;
          await save(left.value.room);
        }
        return args.result;
      },
    };
    const reader = new PostgresLobbyRoomRepository(database.db.withPlugin(interleaving), new FakeClock(NOW));

    const found = await reader.findById(room.id);

    expect(fired).toBe(true);
    expect(found?.members.map((member) => member.accountId)).toContain(found?.hostAccountId);
    // The route's read (GET /v1/me/room) goes through findNewestByAccount, then findById: the new host sees the room.
    // The host who stays (found is the snapshot before the leave, so its host is the one who left).
    const newHost = left.value.room.hostAccountId;
    expect((await reader.findNewestByAccount(newHost))?.id).toBe(room.id);
  });

  it('keeps the last member to leave listed in the closed room', async () => {
    const room = formed(
      { ...match(), members: [{ accountId: randomUUID(), characterId: null, joinOrder: 1, role: 'host' }] },
      23,
    );
    await inTransaction((tx) => rooms.insert(tx, room));
    const left = room.leave(room.hostAccountId);
    if (!left.ok) {
      throw new Error('expected a leave');
    }

    await save(left.value.room);

    const found = await rooms.findById(room.id);
    expect(found?.stage).toBe('closed');
    expect(found?.members).toHaveLength(1);
    expect((await rooms.findNewestByAccount(room.hostAccountId))?.id).toBe(room.id);
  });

  it('lists only the open rooms, and stamps when a room ended', async () => {
    const open = trio();
    const ended = formed(match(), 24);
    await inTransaction(async (tx) => {
      await rooms.insert(tx, open);
      await rooms.insert(tx, ended);
    });
    const closed = ended.close(ended.hostAccountId);
    if (!closed.ok) {
      throw new Error('expected a close');
    }
    await save(closed.value.room);

    expect((await rooms.findOpen()).map((room) => room.id)).toEqual([open.id]);
    const row = await database.pool.query<{ closed_at: Date | null }>(
      'select closed_at from lobby.rooms where id = $1',
      [ended.id],
    );
    expect(row.rows[0]?.closed_at).toEqual(NOW);
  });
});

describe('rooms opened from the list in Postgres (open-rooms)', () => {
  function listed(overrides: Partial<Parameters<typeof LobbyRoom.open>[0]> = {}, n = 31): LobbyRoom {
    const result = LobbyRoom.open(
      {
        hostAccountId: randomUUID(),
        hostCharacterId: randomUUID(),
        activity: 'baal',
        difficulty: 'hell',
        tags: ['teleporter', 'chill'],
        region: 'americas',
        ladder: 'sc-ladder',
        era: 'lod',
        ...overrides,
      },
      n,
      ids,
      NOW,
    );
    if (!result.ok) {
      throw new Error('expected the room to open');
    }
    return result.value.room;
  }

  async function save(room: LobbyRoom): Promise<void> {
    await inTransaction((tx) => rooms.save(tx, room));
  }

  function joined(room: LobbyRoom, accountId: string): LobbyRoom {
    const result = room.join(accountId, randomUUID());
    if (!result.ok) {
      throw new Error(`expected a join: ${result.error}`);
    }
    return result.value.room;
  }

  it('stores and restores its tags, its source and its listing facts, its match being itself', async () => {
    const room = listed();
    await inTransaction((tx) => rooms.insert(tx, room));

    const found = await rooms.findById(room.id);

    expect(found?.tags).toEqual(['teleporter', 'chill']);
    expect(found?.source).toBe('list');
    expect(found?.listing).toEqual({ region: 'americas', ladder: 'sc-ladder', era: 'lod', capacity: 8 });
    expect(found?.matchId).toBe(room.id);
    expect(found?.gameName.value).toBe('mmbaalh-31');
    expect((await rooms.findByMatchId(room.id))?.id).toBe(room.id);
  });

  it('restores a duel under its pvp activity and the game name mmpvp', async () => {
    const room = listed({ activity: 'duel1v1', tags: [] }, 32);
    await inTransaction((tx) => rooms.insert(tx, room));

    const found = await rooms.findById(room.id);

    expect(found?.mode).toBe('pvp');
    expect(found?.gameName.value).toBe('mmpvph-32');
    expect(found?.listing?.capacity).toBe(2);
    expect(found?.tags).toEqual([]);
  });

  it('reads a room a match formed as a match room with no tag', async () => {
    const room = formed(match(), 33);
    await inTransaction((tx) => rooms.insert(tx, room));

    const found = await rooms.findById(room.id);

    expect(found?.source).toBe('match');
    expect(found?.tags).toEqual([]);
  });

  it('persists a join as a new unconfirmed member after the host, and the room lists them', async () => {
    const room = listed();
    await inTransaction((tx) => rooms.insert(tx, room));
    const bruno = randomUUID();

    await save(joined(room, bruno));

    const found = await rooms.findById(room.id);
    expect(
      found?.members.map((member) => [member.accountId, member.role, member.joinOrder, member.confirmed]),
    ).toEqual([
      [room.hostAccountId, 'host', 1, false],
      [bruno, 'member', 2, false],
    ]);
    expect((await rooms.findNewestByAccount(bruno))?.id).toBe(room.id);
  });

  it('writes a joiner of an active room unconfirmed and keeps the others confirmed', async () => {
    const room = listed();
    await inTransaction((tx) => rooms.insert(tx, room));
    const bruno = randomUUID();
    const withBruno = joined(room, bruno);
    await save(withBruno);
    const hostSeen = Observation.of({
      agentId: randomUUID(),
      idempotencyKey: randomUUID(),
      roomId: room.id,
      accountId: room.hostAccountId,
      type: 'GAME_NAME_SEEN',
      run: 1,
      value: room.gameName.value,
      confidence: 0.9,
      capturedAt: NOW,
    });
    if (!hostSeen.ok) throw new Error('observation');
    const created = withBruno.observe(hostSeen.value);
    if (created.outcome !== 'created') throw new Error('created');
    await save(created.room);
    const brunoSeen = Observation.of({
      agentId: randomUUID(),
      idempotencyKey: randomUUID(),
      roomId: room.id,
      accountId: bruno,
      type: 'GAME_NAME_SEEN',
      run: 1,
      value: room.gameName.value,
      confidence: 0.9,
      capturedAt: NOW,
    });
    if (!brunoSeen.ok) throw new Error('observation');
    const active = created.room.observe(brunoSeen.value);
    if (active.outcome !== 'active') throw new Error('active');
    await save(active.room);
    const carla = randomUUID();

    await save(joined(active.room, carla));

    const found = await rooms.findById(room.id);
    expect(found?.stage).toBe('active');
    expect(found?.members.map((member) => member.confirmed)).toEqual([true, true, false]);
  });

  it('lets a member who left come back: the same row is present again with a new order', async () => {
    const room = listed();
    await inTransaction((tx) => rooms.insert(tx, room));
    const bruno = randomUUID();
    const withBruno = joined(room, bruno);
    await save(withBruno);
    const left = withBruno.leave(bruno);
    if (!left.ok) throw new Error('leave');
    await save(left.value.room);
    expect(await rooms.findNewestByAccount(bruno)).toBeNull();

    await save(joined(left.value.room, bruno));

    const found = await rooms.findById(room.id);
    expect(found?.members.map((member) => member.accountId)).toEqual([room.hostAccountId, bruno]);
    const rows = await database.pool.query<{ left_at: Date | null }>(
      'select left_at from lobby.members where room_id = $1 and account_id = $2',
      [room.id, bruno],
    );
    expect(rows.rows).toHaveLength(1);
    expect(rows.rows[0]?.left_at).toBeNull();
  });

  it('refuses a tag outside the set, a fourth tag and a bad source in the table itself', async () => {
    const insertWith = (tags: string, source = 'list') =>
      database.pool.query(
        `insert into lobby.rooms (id, match_id, mode, activity, difficulty, host_account_id, stage, current_run, created_at, tags, source)
         values ($1, $1, 'leveling', 'baal', 'hell', $2, 'formed', 1, now(), $3::text[], $4)`,
        [randomUUID(), randomUUID(), tags, source],
      );

    await expect(insertWith('{meet me at the waypoint}')).rejects.toThrow();
    await expect(insertWith('{teleporter,chill,fast-runs,no-leechers}')).rejects.toThrow();
    await expect(insertWith('{chill}', 'elsewhere')).rejects.toThrow();
    await expect(insertWith('{chill,teleporter,fast-runs}')).resolves.toBeDefined();
  });

  it('drops a stored tag that is no longer in the set when it reads the room', async () => {
    const room = listed({ tags: ['chill'] });
    await inTransaction((tx) => rooms.insert(tx, room));
    const definition = await database.pool.query<{ def: string }>(
      `select pg_get_constraintdef(oid) as def from pg_constraint where conname = 'rooms_tags_check'`,
    );
    const check = definition.rows[0]?.def;
    if (check === undefined) throw new Error('the tags check has an unexpected name');
    await database.pool.query('alter table lobby.rooms drop constraint rooms_tags_check');
    try {
      await database.pool.query(`update lobby.rooms set tags = '{chill,old-tag}' where id = $1`, [room.id]);
      expect((await rooms.findById(room.id))?.tags).toEqual(['chill']);
    } finally {
      await database.pool.query(`update lobby.rooms set tags = '{chill}' where id = $1`, [room.id]);
      await database.pool.query(`alter table lobby.rooms add constraint rooms_tags_check ${check}`);
    }
  });
});

describe('the newest room of an account in Postgres (ended-room-list, ERL-05)', () => {
  let clock: FakeClock;
  let repository: PostgresLobbyRoomRepository;

  beforeEach(() => {
    clock = new FakeClock(NOW);
    repository = new PostgresLobbyRoomRepository(database.db, clock);
  });

  /** A solo room of the account; the order between rooms comes from the game name number, never from an instant. */
  async function open(accountId: string, n: number): Promise<LobbyRoom> {
    const room = formed(
      { ...match(), members: [{ accountId, characterId: null, joinOrder: 1, role: 'host' }] },
      n,
    );
    await inTransaction((tx) => repository.insert(tx, room));
    return room;
  }

  async function close(room: LobbyRoom): Promise<void> {
    const closed = room.close(room.hostAccountId);
    if (!closed.ok) {
      throw new Error('expected a close');
    }
    await inTransaction((tx) => repository.save(tx, closed.value.room));
  }

  it('answers the fourth room after three that ended, one after the other', async () => {
    const account = randomUUID();
    for (const n of [31, 32, 33]) {
      await close(await open(account, n));
    }
    const fourth = await open(account, 34);

    const newest = await repository.findNewestByAccount(account);

    expect(newest?.id).toBe(fourth.id);
    expect(newest?.stage).toBe('formed');
  });

  it('answers the newest ended room while the account has no open one', async () => {
    const account = randomUUID();
    await close(await open(account, 41));
    const second = await open(account, 42);
    await close(second);

    expect((await repository.findNewestByAccount(account))?.id).toBe(second.id);
  });

  it('never answers a room the account left, nor a room of another account', async () => {
    const account = randomUUID();
    const payload = match();
    const room = formed(
      {
        ...payload,
        members: [
          { accountId: account, characterId: null, joinOrder: 2, role: 'member' },
          { accountId: randomUUID(), characterId: null, joinOrder: 1, role: 'host' },
        ],
      },
      51,
    );
    await inTransaction((tx) => repository.insert(tx, room));
    await open(randomUUID(), 52);
    const left = room.leave(account);
    if (!left.ok) {
      throw new Error('expected a leave');
    }
    await inTransaction((tx) => repository.save(tx, left.value.room));

    expect(await repository.findNewestByAccount(account)).toBeNull();
  });

  it('reads the account through lobby_members_account_idx', async () => {
    const account = randomUUID();
    await open(account, 61);
    const compiled = newestRoomIdQuery(database.db, account).compile();
    const client = await database.pool.connect();
    try {
      await client.query('begin');
      await client.query('set local enable_seqscan = off');
      const plan = await client.query<{ 'QUERY PLAN': string }>(`explain ${compiled.sql}`, [
        ...compiled.parameters,
      ]);
      await client.query('rollback');
      expect(plan.rows.map((row) => row['QUERY PLAN']).join('\n')).toContain('lobby_members_account_idx');
    } finally {
      client.release();
    }
  });
});
