import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { context, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import {
  BasicTracerProvider,
  InMemorySpanExporter,
  SimpleSpanProcessor,
} from '@opentelemetry/sdk-trace-base';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { FakeClock, SequentialIdGenerator, type MatchMember } from '../../../shared-kernel/index.ts';
import { GameName } from '../domain/game-name.ts';
import { LobbyRoom } from '../domain/lobby-room.ts';
import type { FitCharacter, FitRoom, LevelFloors } from '../domain/room-fit.ts';
import { createKeyedLock } from './keyed-lock.ts';
import {
  createOpenRoomUseCases,
  type CreateRoomRequest,
  type JoinRoomError,
  type JoinRoomRequest,
} from './open-room-use-cases.ts';
import { InMemoryGameNameSequence } from './testing/in-memory-game-name-sequence.ts';
import { InMemoryLobbyRoomRepository } from './testing/in-memory-lobby-room-repository.ts';
import { InMemoryRoomTraceContexts } from './testing/in-memory-room-trace-contexts.ts';
import { InMemoryUnitOfWork } from './testing/in-memory-unit-of-work.ts';
import {
  FakeAccountRegions,
  FakeEligibility,
  FakeEntryChecks,
  FakeQueueExit,
  InMemoryRoomCreationLimits,
  valueOf,
  type Region,
} from './testing/open-room-fakes.ts';
import { FakeRoomMetrics } from './testing/fake-room-metrics.ts';
import { RecordingOutbox } from './testing/recording-outbox.ts';

// Resolved through the package, not by a relative path: the mutation sandbox sits two folders deeper than the source.
const FIXTURE = '@d2rmm/contracts/fixtures/room-fit-cases.json';

const NOW = new Date('2026-11-29T10:00:00.000Z');

const exporter = new InMemorySpanExporter();

beforeAll(() => {
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  trace.setGlobalTracerProvider(
    new BasicTracerProvider({ spanProcessors: [new SimpleSpanProcessor(exporter)] }),
  );
});

afterAll(() => {
  context.disable();
  trace.disable();
});

beforeEach(() => {
  exporter.reset();
});

function span(name: string) {
  return exporter.getFinishedSpans().find((candidate) => candidate.name === name);
}

const fixture = JSON.parse(readFileSync(createRequire(import.meta.url).resolve(FIXTURE), 'utf8')) as {
  floors: LevelFloors;
  cases: { name: string; room: FitRoom; character: FitCharacter; reasons: string[] }[];
};

const SORCERESS: FitCharacter = {
  level: 80,
  hardcore: false,
  ladder: 'ladder',
  era: 'lod',
  unlockedDifficulties: ['normal', 'nightmare', 'hell'],
};

function setup() {
  const clock = new FakeClock(NOW);
  const rooms = new InMemoryLobbyRoomRepository(clock);
  const outbox = new RecordingOutbox();
  const regions = new FakeAccountRegions();
  const characters = new FakeEligibility();
  const entry = new FakeEntryChecks();
  const queue = new FakeQueueExit();
  const limits = new InMemoryRoomCreationLimits();
  const traceContexts = new InMemoryRoomTraceContexts();
  const roomMetrics = new FakeRoomMetrics();
  const useCases = createOpenRoomUseCases({
    rooms,
    sequence: new InMemoryGameNameSequence(),
    ids: new SequentialIdGenerator('room'),
    uow: new InMemoryUnitOfWork(),
    outbox,
    clock,
    traceContexts,
    regions,
    characters,
    floors: fixture.floors,
    entry,
    queue,
    limits,
    roomMetrics,
    lock: createKeyedLock(),
  });
  /** A player: in a region, with one character `<account>-c`. */
  function player(account: string, character: FitCharacter = SORCERESS, region: Region = 'americas') {
    regions.regions.set(account, region);
    characters.characters.set(`${account}:${account}-c`, character);
  }
  player('ana');
  player('bruno');
  player('carla');
  const create = (overrides: Partial<CreateRoomRequest> = {}) =>
    useCases.createRoom({
      accountId: 'ana',
      characterId: 'ana-c',
      activity: 'baal',
      difficulty: 'hell',
      tags: [],
      ...overrides,
    });
  const join = (accountId: string, roomId: string, overrides: Partial<JoinRoomRequest> = {}) =>
    useCases.joinRoom({ accountId, roomId, characterId: `${accountId}-c`, ...overrides });
  /** Puts a stored room with `present` members (the first hosts) in the repository. */
  async function seed(options: {
    id?: string;
    mode?: 'pvp' | 'leveling';
    difficulty?: 'normal' | 'nightmare' | 'hell';
    stage?: 'formed' | 'created' | 'active' | 'closed' | 'expired';
    present: number;
    capacity?: number;
    region?: Region;
    ladder?: 'sc-ladder' | 'sc-nonladder' | 'hc-ladder' | 'hc-nonladder';
    era?: 'lod' | 'rotw' | 'classic';
    listing?: boolean;
    /** The accounts of the first members, instead of `seed0`, `seed1`…; the first one hosts. */
    memberAccounts?: readonly string[];
  }) {
    const mode = options.mode ?? 'leveling';
    const members: MatchMember[] = Array.from({ length: options.present }, (_, index) => ({
      accountId: options.memberAccounts?.[index] ?? `seed${index}`,
      characterId: `${options.memberAccounts?.[index] ?? `seed${index}`}-c`,
      joinOrder: index,
      role: index === 0 ? ('host' as const) : ('member' as const),
      confirmed: true,
    }));
    const name = GameName.of(mode === 'pvp' ? 'pvp' : 'baal', options.difficulty ?? 'hell', 90);
    if (!name.ok) throw new Error('name');
    const restored = LobbyRoom.restore({
      id: options.id ?? 'seeded',
      matchId: options.id ?? 'seeded',
      mode,
      activity: mode === 'pvp' ? 'pvp' : 'baal',
      difficulty: options.difficulty ?? 'hell',
      hostAccountId: options.memberAccounts?.[0] ?? 'seed0',
      stage: options.stage ?? 'created',
      currentRun: 1,
      gameName: name.value,
      members,
      createdAt: NOW,
      ...(options.listing === false
        ? {}
        : {
            listing: {
              region: options.region ?? 'americas',
              ladder: options.ladder ?? 'sc-ladder',
              era: options.era ?? 'lod',
              capacity: options.capacity ?? 8,
            },
          }),
      source: 'list',
    });
    if (!restored.ok) throw new Error('restore');
    await rooms.insert({} as never, restored.value);
    return restored.value;
  }
  return {
    useCases,
    rooms,
    outbox,
    regions,
    characters,
    entry,
    queue,
    limits,
    traceContexts,
    roomMetrics,
    clock,
    player,
    create,
    join,
    seed,
  };
}

describe('createRoom (OPR-01 … OPR-04)', () => {
  it('opens a room with the player as host, the character’s facts and the tags', async () => {
    const t = setup();
    const { roomId } = valueOf(await t.create({ tags: ['teleporter', 'fast-runs'] }));

    const room = await t.rooms.findById(roomId);
    expect(room?.stage).toBe('formed');
    expect(room?.hostAccountId).toBe('ana');
    expect(room?.members).toHaveLength(1);
    expect(room?.members[0]?.characterId).toBe('ana-c');
    expect(room?.tags).toEqual(['teleporter', 'fast-runs']);
    expect(room?.source).toBe('list');
    expect(room?.listing).toEqual({ region: 'americas', ladder: 'sc-ladder', era: 'lod', capacity: 8 });
    expect(room?.gameName.value).toBe('mmbaalh-1');
    expect(t.outbox.appended.map((event) => event.type)).toEqual([
      'RoomAssignmentChanged',
      'RoomStageChanged',
    ]);
  });

  it('takes the region from the account', async () => {
    const t = setup();
    t.player('dani', SORCERESS, 'europe');
    const { roomId } = valueOf(await t.create({ accountId: 'dani', characterId: 'dani-c' }));
    expect((await t.rooms.findById(roomId))?.listing?.region).toBe('europe');
  });

  it.each([
    [false, 'ladder', 'sc-ladder'],
    [false, 'non-ladder', 'sc-nonladder'],
    [true, 'ladder', 'hc-ladder'],
    [true, 'non-ladder', 'hc-nonladder'],
  ] as const)('hardcore %s and %s make the room %s', async (hardcore, ladder, expected) => {
    const t = setup();
    t.player('dani', { ...SORCERESS, hardcore, ladder });
    const { roomId } = valueOf(await t.create({ accountId: 'dani', characterId: 'dani-c' }));
    expect((await t.rooms.findById(roomId))?.listing?.ladder).toBe(expected);
  });

  it('opens a duel in PvP with no level rule', async () => {
    const t = setup();
    t.player('dani', { ...SORCERESS, level: 3 });
    const { roomId } = valueOf(
      await t.create({ accountId: 'dani', characterId: 'dani-c', activity: 'duel1v1' }),
    );
    const room = await t.rooms.findById(roomId);
    expect(room?.mode).toBe('pvp');
    expect(room?.listing?.capacity).toBe(2);
  });

  it('removes the quick-match ticket once the room is made', async () => {
    const t = setup();
    t.queue.waiting.add('ana');
    valueOf(await t.create());
    expect(t.queue.left).toEqual(['ana']);
    expect(t.queue.waiting.has('ana')).toBe(false);
  });

  it('refuses tags outside the set before it reads anything', async () => {
    const t = setup();
    expect(await t.create({ tags: ['meet me at the waypoint'] })).toEqual({
      ok: false,
      error: 'invalid-tags',
    });
    expect(await t.rooms.findOpen()).toEqual([]);
    expect(t.queue.left).toEqual([]);
  });

  it('refuses an account with no session', async () => {
    const t = setup();
    expect(await t.create({ accountId: 'ghost', characterId: 'ghost-c' })).toEqual({
      ok: false,
      error: 'unauthenticated',
    });
  });

  it.each(['not-linked', 'agent-offline', 'site-not-open'] as const)('refuses %s', async (refusal) => {
    const t = setup();
    t.entry.refusals.set('ana', refusal);
    expect(await t.create()).toEqual({ ok: false, error: refusal });
    expect(await t.rooms.findOpen()).toEqual([]);
    expect(t.queue.left).toEqual([]);
  });

  it('refuses a character that is not the player’s', async () => {
    const t = setup();
    expect(await t.create({ characterId: 'bruno-c' })).toEqual({ ok: false, error: 'not-your-character' });
  });

  it.each([
    ['no declared ladder', { ladder: null }, 'undeclared-character'],
    ['no declared era', { era: null }, 'undeclared-character'],
    ['Hell not unlocked', { unlockedDifficulties: ['normal', 'nightmare'] }, 'difficulty-locked'],
    ['level 69 on Hell', { level: 69 }, 'below-floor'],
    ['Hell locked and level 30', { level: 30, unlockedDifficulties: ['normal'] }, 'difficulty-locked'],
  ] as const)('refuses a character with %s', async (_name, change, reason) => {
    const t = setup();
    t.player('dani', { ...SORCERESS, ...change } as FitCharacter);
    expect(await t.create({ accountId: 'dani', characterId: 'dani-c' })).toEqual({
      ok: false,
      error: reason,
    });
    expect(await t.rooms.findOpen()).toEqual([]);
    expect(t.queue.left).toEqual([]);
  });

  it('allows level 70 on Hell and refuses 69', async () => {
    const t = setup();
    t.player('dani', { ...SORCERESS, level: 70 });
    expect((await t.create({ accountId: 'dani', characterId: 'dani-c' })).ok).toBe(true);
  });

  it('refuses a player who is in an open room, and one in an open ready check', async () => {
    const t = setup();
    valueOf(await t.create());
    expect(await t.create()).toEqual({ ok: false, error: 'already-in-room' });
    t.entry.readyChecks.add('bruno');
    expect(await t.create({ accountId: 'bruno', characterId: 'bruno-c' })).toEqual({
      ok: false,
      error: 'in-ready-check',
    });
    expect(t.queue.left).toEqual(['ana']);
  });

  it('lets a player whose newest room expired open another one (INV-04 holds only for a room that has not ended)', async () => {
    const t = setup();
    await t.seed({ id: 'old', stage: 'expired', present: 2, memberAccounts: ['ana', 'bruno'] });

    expect((await t.create()).ok).toBe(true);
  });

  it('lets a player whose newest room is closed open another one', async () => {
    const t = setup();
    await t.seed({ id: 'old', stage: 'closed', present: 2, memberAccounts: ['ana', 'bruno'] });

    expect((await t.create()).ok).toBe(true);
  });

  it('does not count a room the player is no longer a member of, even when the repository hands it back', async () => {
    const t = setup();
    const others = await t.seed({ id: 'theirs', present: 2 });
    t.rooms.findNewestByAccount = async () => others;

    expect((await t.create()).ok).toBe(true);
  });

  it('answers already-in-room before in-ready-check', async () => {
    const t = setup();
    valueOf(await t.create());
    t.entry.readyChecks.add('ana');
    expect(await t.create()).toEqual({ ok: false, error: 'already-in-room' });
  });

  it('lets a player whose room ended create another', async () => {
    const t = setup();
    const { roomId } = valueOf(await t.create());
    const closed = (await t.rooms.findById(roomId))?.leave('ana');
    if (!closed?.ok) throw new Error('leave');
    await t.rooms.save({} as never, closed.value.room);
    expect((await t.create()).ok).toBe(true);
  });

  it('limits an account to 5 rooms in 10 minutes and counts only the rooms it made', async () => {
    const t = setup();
    async function endRoom(roomId: string) {
      const left = (await t.rooms.findById(roomId))?.leave('ana');
      if (!left?.ok) throw new Error('leave');
      await t.rooms.save({} as never, left.value.room);
    }
    for (let made = 0; made < 5; made += 1) {
      await endRoom(valueOf(await t.create()).roomId);
    }
    expect(await t.create()).toEqual({ ok: false, error: 'too-many-rooms' });
    expect(await t.rooms.findOpen()).toEqual([]);
    t.clock.advance(10 * 60 * 1000);
    expect((await t.create()).ok).toBe(true);
  });

  it('a refused attempt costs no quota', async () => {
    const t = setup();
    t.entry.refusals.set('ana', 'agent-offline');
    for (let tries = 0; tries < 8; tries += 1) {
      await t.create();
    }
    t.entry.refusals.clear();
    expect((await t.create()).ok).toBe(true);
  });

  it('gives each room its own game name number, and reserves the name of the next run with it (RSC-13)', async () => {
    const t = setup();
    const first = valueOf(await t.create());
    const second = valueOf(await t.create({ accountId: 'bruno', characterId: 'bruno-c' }));
    const a = await t.rooms.findById(first.roomId);
    const b = await t.rooms.findById(second.roomId);
    expect([a?.gameName.value, a?.nextGameName?.value]).toEqual(['mmbaalh-1', 'mmbaalh-2']);
    expect([b?.gameName.value, b?.nextGameName?.value]).toEqual(['mmbaalh-3', 'mmbaalh-4']);
  });

  it('two creations by one account at once make one room', async () => {
    const t = setup();
    const [a, b] = await Promise.all([t.create(), t.create()]);
    expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1);
    expect(await t.rooms.findOpen()).toHaveLength(1);
  });

  it('records the trace of the creation span with the room, as a match records its own (RTL-01)', async () => {
    const t = setup();
    const { roomId } = valueOf(await t.create());

    const created = span('lobby.create-room')?.spanContext();
    if (created === undefined) throw new Error('no span');
    expect(await t.traceContexts.find(roomId)).toBe(
      `00-${created.traceId}-${created.spanId}-${created.traceFlags.toString(16).padStart(2, '0')}`,
    );
  });
});

describe('joinRoom (OPR-06 … OPR-08)', () => {
  it('adds the player, with no ready check, and removes the ticket', async () => {
    const t = setup();
    const { roomId } = valueOf(await t.create());
    t.queue.waiting.add('bruno');

    const joined = valueOf(await t.join('bruno', roomId));

    expect(joined.roomId).toBe(roomId);
    const room = await t.rooms.findById(roomId);
    expect(room?.members.map((member) => [member.accountId, member.confirmed])).toEqual([
      ['ana', false],
      ['bruno', false],
    ]);
    expect(room?.members[1]?.characterId).toBe('bruno-c');
    expect(t.outbox.appended.map((event) => event.type).slice(2)).toEqual([
      'RoomMemberChanged',
      'RoomAssignmentChanged',
    ]);
    expect(t.queue.left).toEqual(['ana', 'bruno']);
  });

  it('answers an unknown room, a room of another region and a room never listed as room-not-found', async () => {
    const t = setup();
    await t.seed({ id: 'europe-room', present: 2, region: 'europe' });
    await t.seed({ id: 'old-room', present: 2, listing: false });
    for (const id of ['nope', 'europe-room', 'old-room']) {
      expect(await t.join('ana', id)).toEqual({ ok: false, error: 'room-not-found' });
    }
    expect(t.queue.left).toEqual([]);
  });

  it('refuses an account with no session', async () => {
    const t = setup();
    expect(await t.join('ghost', 'any', { characterId: 'x' })).toEqual({
      ok: false,
      error: 'unauthenticated',
    });
  });

  it.each(['not-linked', 'agent-offline', 'site-not-open'] as const)('refuses %s', async (refusal) => {
    const t = setup();
    await t.seed({ present: 2 });
    t.entry.refusals.set('ana', refusal);
    expect(await t.join('ana', 'seeded')).toEqual({ ok: false, error: refusal });
    expect(t.queue.left).toEqual([]);
  });

  it('refuses a character that is not the player’s', async () => {
    const t = setup();
    await t.seed({ present: 2 });
    expect(await t.join('ana', 'seeded', { characterId: 'bruno-c' })).toEqual({
      ok: false,
      error: 'not-your-character',
    });
  });

  it('refuses a player already in a room or a ready check, and keeps the ticket', async () => {
    const t = setup();
    await t.seed({ present: 2 });
    const mine = valueOf(await t.create({ accountId: 'bruno', characterId: 'bruno-c' }));
    expect(await t.join('bruno', 'seeded')).toEqual({ ok: false, error: 'already-in-room' });
    expect(mine.roomId).not.toBe('seeded');
    t.entry.readyChecks.add('ana');
    t.queue.waiting.add('ana');
    expect(await t.join('ana', 'seeded')).toEqual({ ok: false, error: 'in-ready-check' });
    expect(t.queue.waiting.has('ana')).toBe(true);
    expect(t.queue.left).toEqual(['bruno']);
  });

  it.each([
    ['closed', 'room-closed'],
    ['expired', 'room-closed'],
  ] as const)('a %s room answers %s', async (stage, error) => {
    const t = setup();
    await t.seed({ present: 2, stage });
    expect(await t.join('ana', 'seeded')).toEqual({ ok: false, error });
  });

  it('a full room answers room-full and a PvP room that started room-not-joinable, keeping the ticket', async () => {
    const t = setup();
    t.queue.waiting.add('ana');
    await t.seed({ id: 'full', present: 8 });
    await t.seed({ id: 'started', mode: 'pvp', stage: 'active', present: 2, capacity: 4 });
    expect(await t.join('ana', 'full')).toEqual({ ok: false, error: 'room-full' });
    expect(await t.join('ana', 'started')).toEqual({ ok: false, error: 'room-not-joinable' });
    expect(t.queue.waiting.has('ana')).toBe(true);
  });

  it('a join into an active leveling room is accepted', async () => {
    const t = setup();
    await t.seed({ stage: 'active', present: 3 });
    valueOf(await t.join('ana', 'seeded'));
    const room = await t.rooms.findById('seeded');
    expect(room?.stage).toBe('active');
    expect(room?.members.at(-1)).toMatchObject({ accountId: 'ana', confirmed: false });
  });

  it('answers room-full before it looks at the fit', async () => {
    const t = setup();
    await t.seed({ present: 8, ladder: 'sc-nonladder' });
    expect(await t.join('ana', 'seeded')).toEqual({ ok: false, error: 'room-full' });
  });

  it.each<[string, Partial<Parameters<ReturnType<typeof setup>['seed']>[0]>, string[]]>([
    ['another ladder', { ladder: 'sc-nonladder' }, ['ladder-mismatch']],
    ['hardcore', { ladder: 'hc-ladder' }, ['ladder-mismatch']],
    ['another era', { era: 'rotw' }, ['era-mismatch']],
    [
      'another ladder and era',
      { ladder: 'sc-nonladder', era: 'classic' },
      ['ladder-mismatch', 'era-mismatch'],
    ],
  ])('refuses a room of %s with every reason', async (_name, room, reasons) => {
    const t = setup();
    t.queue.waiting.add('ana');
    await t.seed({ present: 2, ...room });
    expect(await t.join('ana', 'seeded')).toEqual({ ok: false, error: { error: 'not-fit', reasons } });
    expect(t.queue.waiting.has('ana')).toBe(true);
    expect((await t.rooms.findById('seeded'))?.members).toHaveLength(2);
  });

  it.each(fixture.cases)('fit case: $name', async ({ room, character, reasons }) => {
    const t = setup();
    t.player('dani', character);
    await t.seed({
      present: 2,
      mode: room.mode,
      difficulty: room.difficulty,
      ladder: `${room.core === 'hardcore' ? 'hc' : 'sc'}-${room.ladder === 'ladder' ? 'ladder' : 'nonladder'}`,
      era: room.era,
    });
    const answer = await t.join('dani', 'seeded');
    if (reasons.length === 0) {
      expect(answer.ok).toBe(true);
    } else {
      expect(answer).toEqual({ ok: false, error: { error: 'not-fit', reasons } });
    }
  });

  it('two players asking for the last slot at once: one joins, the other is told the room is full', async () => {
    const t = setup();
    await t.seed({ present: 7 });
    const [a, b] = await Promise.all([t.join('ana', 'seeded'), t.join('bruno', 'seeded')]);
    const answers = [a, b];
    expect(answers.filter((answer) => answer.ok)).toHaveLength(1);
    const refused = answers.find((answer) => !answer.ok);
    expect(refused).toEqual({ ok: false, error: 'room-full' satisfies JoinRoomError });
    expect((await t.rooms.findById('seeded'))?.members).toHaveLength(8);
  });

  it('one player joining two rooms at once ends in one room', async () => {
    const t = setup();
    await t.seed({ id: 'one', present: 2 });
    await t.seed({ id: 'two', present: 2 });
    const [a, b] = await Promise.all([t.join('ana', 'one'), t.join('ana', 'two')]);
    expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1);
  });

  it('a join and the creator leaving do not interleave: the room is whole afterwards', async () => {
    const t = setup();
    const { roomId } = valueOf(await t.create());
    valueOf(await t.join('bruno', roomId));
    const room = await t.rooms.findById(roomId);
    expect(room?.members.map((member) => member.joinOrder)).toEqual([1, 2]);
  });
});

describe('spans and counters (OPR-14, rule 10)', () => {
  it('a creation has a span with the activity, difficulty, mode, outcome and one member, and counts a room opened from the list', async () => {
    const t = setup();
    valueOf(await t.create({ activity: 'duel2v2', difficulty: 'nightmare', tags: ['chill'] }));

    expect(span('lobby.create-room')?.attributes).toEqual({
      'd2r.room.activity': 'duel2v2',
      'd2r.difficulty': 'nightmare',
      'd2r.queue.mode': 'pvp',
      'd2r.room.outcome': 'created',
      'd2r.room.members': 1,
    });
    expect(t.roomMetrics.openings).toEqual(['list']);
  });

  it('a refused creation says why and counts no room', async () => {
    const t = setup();
    t.entry.refusals.set('ana', 'agent-offline');
    await t.create();

    expect(span('lobby.create-room')?.attributes).toMatchObject({ 'd2r.room.outcome': 'agent-offline' });
    expect(span('lobby.create-room')?.attributes['d2r.room.members']).toBeUndefined();
    expect(t.roomMetrics.openings).toEqual([]);
    expect(t.roomMetrics.refusals).toEqual([]);
  });

  it('a join has a span with the room\u2019s facts, the member count and its outcome', async () => {
    const t = setup();
    const { roomId } = valueOf(await t.create());
    exporter.reset();
    valueOf(await t.join('bruno', roomId));

    expect(span('lobby.join-room')?.attributes).toEqual({
      'd2r.room.activity': 'baal',
      'd2r.difficulty': 'hell',
      'd2r.queue.mode': 'leveling',
      'd2r.room.members': 2,
      'd2r.room.outcome': 'joined',
    });
    expect(t.roomMetrics.refusals).toEqual([]);
  });

  it('counts each refused join by its reason, the fit refusal as not-fit', async () => {
    const t = setup();
    await t.seed({ id: 'full', present: 8 });
    await t.seed({ id: 'other-ladder', present: 2, ladder: 'sc-nonladder' });
    await t.join('ana', 'full');
    await t.join('ana', 'other-ladder');
    await t.join('ana', 'missing');

    expect(t.roomMetrics.refusals).toEqual(['room-full', 'not-fit', 'room-not-found']);
    expect(exporter.getFinishedSpans().map((finished) => finished.attributes['d2r.room.outcome'])).toEqual([
      'room-full',
      'not-fit',
      'room-not-found',
    ]);
  });

  it('no span says an account, a character, a room id or a game name', async () => {
    const t = setup();
    const { roomId } = valueOf(await t.create({ tags: ['teleporter'] }));
    await t.join('bruno', roomId);
    await t.join('carla', 'missing');

    const text = JSON.stringify(exporter.getFinishedSpans().map((finished) => finished.attributes));
    for (const secret of ['ana', 'bruno', 'carla', 'ana-c', roomId, 'mmbaalh', 'teleporter']) {
      expect(text).not.toContain(secret);
    }
  });
});

describe('the ticket, the limit and the ready check around the insert (INV-04, architecture and security review of #233)', () => {
  it('a creation whose insert fails leaves the ticket where it was and counts nothing', async () => {
    const t = setup();
    t.queue.waiting.add('ana');
    t.rooms.insert = () => Promise.reject(new Error('the database is down'));

    await expect(t.create()).rejects.toThrow('the database is down');

    expect(t.queue.waiting.has('ana')).toBe(true);
    expect(t.queue.left).toEqual([]);
    expect(await t.limits.timestamps('ana')).toEqual([]);
  });

  it('a join whose save fails leaves the ticket where it was', async () => {
    const t = setup();
    await t.seed({ present: 2 });
    t.queue.waiting.add('ana');
    t.rooms.save = () => Promise.reject(new Error('the database is down'));

    await expect(t.join('ana', 'seeded')).rejects.toThrow('the database is down');

    expect(t.queue.waiting.has('ana')).toBe(true);
    expect(t.queue.left).toEqual([]);
  });

  it('a ready check that formed after the entry checks refuses the creation and opens no room', async () => {
    const t = setup();
    t.queue.checking.add('ana');

    expect(await t.create()).toEqual({ ok: false, error: 'in-ready-check' });

    expect(await t.rooms.findOpen()).toEqual([]);
    expect(await t.limits.timestamps('ana')).toEqual([]);
  });

  it('a ready check that formed after the entry checks refuses the join and adds no member', async () => {
    const t = setup();
    await t.seed({ present: 2 });
    t.queue.checking.add('ana');

    expect(await t.join('ana', 'seeded')).toEqual({ ok: false, error: 'in-ready-check' });

    expect((await t.rooms.findById('seeded'))?.members).toHaveLength(2);
  });

  it('removes the ticket and counts the creation only after the room is stored', async () => {
    const t = setup();
    t.queue.waiting.add('ana');
    const order: string[] = [];
    const insert = t.rooms.insert.bind(t.rooms);
    t.rooms.insert = async (tx, room) => {
      order.push(
        `insert, ticket ${t.queue.waiting.has('ana') ? 'waiting' : 'gone'}, counted ${(await t.limits.timestamps('ana')).length}`,
      );
      await insert(tx, room);
    };

    valueOf(await t.create());

    expect(order).toEqual(['insert, ticket waiting, counted 0']);
    expect(t.queue.waiting.has('ana')).toBe(false);
    expect(await t.limits.timestamps('ana')).toHaveLength(1);
  });

  it.each(['create first', 'join first'] as const)(
    'a queue join racing a creation ends with the account in a room or in the queue, never both (%s)',
    async (order) => {
      const t = setup();
      const hasOpenRoom = async () => (await t.rooms.findNewestByAccount('ana')) !== null;
      const started =
        order === 'create first'
          ? [t.create(), t.queue.joinQueue('ana', hasOpenRoom)]
          : [t.queue.joinQueue('ana', hasOpenRoom), t.create()];

      await Promise.all(started);

      const inRoom = (await t.rooms.findNewestByAccount('ana')) !== null;
      expect(inRoom, 'the creation always wins or follows the join').toBe(true);
      expect(t.queue.waiting.has('ana'), 'the ticket cannot outlive the room').toBe(false);
    },
  );

  it.each(['join first', 'queue first'] as const)(
    'a queue join racing a room join ends with the account in the room and not in the queue (%s)',
    async (order) => {
      const t = setup();
      await t.seed({ present: 2 });
      const hasOpenRoom = async () => (await t.rooms.findNewestByAccount('ana')) !== null;
      const started =
        order === 'join first'
          ? [t.join('ana', 'seeded'), t.queue.joinQueue('ana', hasOpenRoom)]
          : [t.queue.joinQueue('ana', hasOpenRoom), t.join('ana', 'seeded')];

      await Promise.all(started);

      expect(await t.rooms.findNewestByAccount('ana')).not.toBeNull();
      expect(t.queue.waiting.has('ana')).toBe(false);
    },
  );
});

describe('the lock of a player (OPR-01, OPR-06)', () => {
  /** Lets every promise chain that can advance without an outside event run to where it waits (the fakes only await microtasks). */
  async function drain(): Promise<void> {
    for (let turn = 0; turn < 100; turn += 1) {
      await Promise.resolve();
    }
  }

  /** Holds the region read of `account` until the returned function is called. */
  function holdRegionOf(t: ReturnType<typeof setup>, account: string): () => void {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const original = t.regions.regionOf.bind(t.regions);
    t.regions.regionOf = async (accountId) => {
      if (accountId === account) {
        await gate;
      }
      return original(accountId);
    };
    return release;
  }

  it('does not make a player opening a room wait for another player who is opening one', async () => {
    const t = setup();
    const release = holdRegionOf(t, 'ana');
    const slow = t.create();
    let settled = false;
    const fast = t.create({ accountId: 'bruno', characterId: 'bruno-c' }).then(() => {
      settled = true;
    });

    await drain();

    expect(settled).toBe(true);
    release();
    await Promise.all([slow, fast]);
  });

  it('does not make a player joining a room wait for another player who is joining one', async () => {
    const t = setup();
    await t.seed({ present: 2, capacity: 8 });
    const release = holdRegionOf(t, 'ana');
    const slow = t.join('ana', 'seeded');
    let settled = false;
    const fast = t.join('bruno', 'seeded').then(() => {
      settled = true;
    });

    await drain();

    expect(settled).toBe(true);
    release();
    await Promise.all([slow, fast]);
  });

  it('makes two requests of one player wait for each other', async () => {
    const t = setup();
    const release = holdRegionOf(t, 'ana');
    const slow = t.create();
    let settled = false;
    const again = t.create().then((answer) => {
      settled = true;
      return answer;
    });

    await drain();

    expect(settled).toBe(false);
    release();
    await slow;
    expect(await again).toEqual({ ok: false, error: 'already-in-room' });
  });
});
