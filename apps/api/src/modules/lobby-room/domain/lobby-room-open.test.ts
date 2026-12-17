import { describe, expect, it } from 'vitest';
import { SequentialIdGenerator, type MatchMember, type RoomStage } from '../../../shared-kernel/index.ts';
import { GameName } from './game-name.ts';
import { LobbyRoom, type OpenRoomInput } from './lobby-room.ts';
import { Observation } from './observation.ts';
import type { ListedActivity } from './room-listing.ts';

const NOW = new Date('2026-11-29T10:00:00.000Z');

function input(overrides: Partial<OpenRoomInput> = {}): OpenRoomInput {
  return {
    hostAccountId: 'ana',
    hostCharacterId: 'ana-sorc',
    activity: 'baal',
    difficulty: 'hell',
    tags: [],
    region: 'americas',
    ladder: 'sc-ladder',
    era: 'lod',
    ...overrides,
  };
}

function opened(overrides: Partial<OpenRoomInput> = {}, n = 7): LobbyRoom {
  const result = LobbyRoom.open(input(overrides), n, new SequentialIdGenerator('room'), NOW);
  if (!result.ok) {
    throw new Error(`expected the room to open: ${result.error}`);
  }
  return result.value.room;
}

/** A stored room opened from the list, with `present` members (the first is the host, every one confirmed unless named). */
function stored(options: {
  readonly mode: 'pvp' | 'leveling';
  readonly stage: RoomStage;
  readonly present: number;
  readonly capacity: number;
  readonly unconfirmed?: readonly string[];
  readonly source?: 'match' | 'list';
}): LobbyRoom {
  const members: MatchMember[] = Array.from({ length: options.present }, (_, index) => ({
    accountId: `m${index}`,
    characterId: `c${index}`,
    joinOrder: index,
    role: index === 0 ? ('host' as const) : ('member' as const),
    confirmed: !(options.unconfirmed ?? []).includes(`m${index}`),
    elsewhere: false,
  }));
  const gameName = GameName.of(options.mode === 'pvp' ? 'pvp' : 'baal', 'hell', 5);
  if (!gameName.ok) {
    throw new Error('name');
  }
  const restored = LobbyRoom.restore({
    id: 'room-x',
    matchId: 'room-x',
    mode: options.mode,
    activity: options.mode === 'pvp' ? 'pvp' : 'baal',
    difficulty: 'hell',
    hostAccountId: 'm0',
    stage: options.stage,
    currentRun: 2,
    gameName: gameName.value,
    members,
    awaitingSince: options.stage === 'awaiting_host' ? NOW : null,
    createdAt: NOW,
    listing: { region: 'americas', ladder: 'sc-ladder', era: 'lod', capacity: options.capacity },
    source: options.source ?? 'list',
  });
  if (!restored.ok) {
    throw new Error('expected the room to restore');
  }
  return restored.value;
}

function seen(room: LobbyRoom, accountId: string) {
  const observation = Observation.of({
    agentId: `agent-${accountId}`,
    idempotencyKey: `key-${accountId}-${room.currentRun}`,
    roomId: room.id,
    accountId,
    type: 'GAME_NAME_SEEN',
    run: room.currentRun,
    value: room.gameName.value,
    confidence: 0.9,
    capturedAt: NOW,
  });
  if (!observation.ok) {
    throw new Error('observation');
  }
  return room.observe(observation.value);
}

describe('LobbyRoom.open (OPR-01, OPR-02)', () => {
  it('opens a leveling room with the host as its only member, formed, run 1', () => {
    const room = opened({ tags: ['teleporter'] });

    expect(room.stage).toBe('formed');
    expect(room.currentRun).toBe(1);
    expect(room.mode).toBe('leveling');
    expect(room.activity).toBe('baal');
    expect(room.members).toEqual([
      {
        accountId: 'ana',
        characterId: 'ana-sorc',
        joinOrder: 1,
        role: 'host',
        confirmed: false,
        elsewhere: false,
      },
    ]);
    expect(room.hostAccountId).toBe('ana');
    expect(room.tags).toEqual(['teleporter']);
    expect(room.source).toBe('list');
    expect(room.listing).toEqual({ region: 'americas', ladder: 'sc-ladder', era: 'lod', capacity: 8 });
    expect(room.password).toBe('');
    expect(room.createdAt).toEqual(NOW);
    expect(room.awaitingSince).toBeNull();
  });

  it('names the game mm{activity}{difficulty}-{n} (INV-08)', () => {
    expect(opened({ activity: 'cows', difficulty: 'normal' }, 12).gameName.value).toBe('mmcowsn-12');
    expect(opened({ activity: 'tz', difficulty: 'nightmare' }, 3).gameName.value).toBe('mmtzm-3');
  });

  it('reserves the name of the next run when it is given the number, as a match room does (RSC-13)', () => {
    const result = LobbyRoom.open(
      input({ activity: 'duel1v1' }),
      7,
      new SequentialIdGenerator('room'),
      NOW,
      8,
    );
    if (!result.ok) throw new Error('open');
    expect(result.value.room.nextGameName?.value).toBe('mmpvph-8');
    expect(opened().nextGameName).toBeNull();
  });

  it('is its own match: the match id is the room id', () => {
    const room = opened();
    expect(room.matchId).toBe(room.id);
  });

  it('opens a PvP duel as a matched duel is: activity pvp, the name mmpvp', () => {
    const room = opened({ activity: 'duel2v2' }, 3);

    expect(room.mode).toBe('pvp');
    expect(room.activity).toBe('pvp');
    expect(room.gameName.value).toBe('mmpvph-3');
    expect(room.listing?.capacity).toBe(4);
  });

  it.each<[ListedActivity, 'pvp' | 'leveling', number]>([
    ['baal', 'leveling', 8],
    ['chaos', 'leveling', 8],
    ['cows', 'leveling', 8],
    ['tz', 'leveling', 8],
    ['heralds', 'leveling', 8],
    ['duel1v1', 'pvp', 2],
    ['duel2v2', 'pvp', 4],
    ['arena6', 'pvp', 6],
  ])('%s is a %s room for %i', (activity, mode, capacity) => {
    const room = opened({ activity });
    expect(room.mode).toBe(mode);
    expect(room.listing?.capacity).toBe(capacity);
  });

  it('carries the ladder, core and era of the host’s character', () => {
    const room = opened({ region: 'europe', ladder: 'hc-nonladder', era: 'rotw' });
    expect(room.listing).toEqual({ region: 'europe', ladder: 'hc-nonladder', era: 'rotw', capacity: 8 });
  });

  it('refuses tags outside the predefined set and creates nothing', () => {
    const result = LobbyRoom.open(
      input({ tags: ['meet me at the waypoint'] }),
      1,
      new SequentialIdGenerator('room'),
      NOW,
    );
    expect(result).toEqual({ ok: false, error: 'invalid-tags' });
  });

  it('refuses a fourth tag and a repeated one', () => {
    const ids = new SequentialIdGenerator('room');
    expect(
      LobbyRoom.open(input({ tags: ['teleporter', 'chill', 'fast-runs', 'no-leechers'] }), 1, ids, NOW).ok,
    ).toBe(false);
    expect(LobbyRoom.open(input({ tags: ['chill', 'chill'] }), 1, ids, NOW).ok).toBe(false);
  });

  it('emits the assignment of run 1 and the formed stage, as a match does', () => {
    const result = LobbyRoom.open(input(), 7, new SequentialIdGenerator('room'), NOW);
    if (!result.ok) {
      throw new Error('open');
    }
    expect(result.value.events.map((event) => event.type)).toEqual([
      'RoomAssignmentChanged',
      'RoomStageChanged',
    ]);
    expect(result.value.events[0]?.payload).toMatchObject({
      roomId: result.value.room.id,
      run: 1,
      expectedGameName: 'mmbaalh-7',
    });
  });

  it('expires 3 minutes after it opened when the host never creates the game (OPR-13)', () => {
    const room = opened();
    expect(room.expiresAt).toEqual(new Date(NOW.getTime() + 3 * 60 * 1000));
    expect(room.expireIfDue(new Date(NOW.getTime() + 3 * 60 * 1000 - 1))).toBeNull();
    expect(room.expireIfDue(new Date(NOW.getTime() + 3 * 60 * 1000))?.room.stage).toBe('expired');
  });

  it('restores its tags and source, and a room with neither is a match room with no tag', () => {
    const room = stored({ mode: 'leveling', stage: 'created', present: 2, capacity: 8 });
    expect(room.source).toBe('list');
    expect(room.tags).toEqual([]);
    const restored = LobbyRoom.restore({
      id: 'r',
      matchId: 'm',
      mode: 'leveling',
      activity: 'baal',
      difficulty: 'hell',
      hostAccountId: 'm0',
      stage: 'formed',
      currentRun: 1,
      gameName: (() => {
        const name = GameName.of('baal', 'hell', 1);
        if (!name.ok) throw new Error('name');
        return name.value;
      })(),
      members: [{ accountId: 'm0', characterId: null, joinOrder: 0, role: 'host' }],
      createdAt: NOW,
      tags: ['chill'],
    });
    if (!restored.ok) throw new Error('restore');
    expect(restored.value.tags).toEqual(['chill']);
    expect(restored.value.source).toBe('match');
  });
});

describe('LobbyRoom.join (OPR-06, OPR-08, OPR-09, OPR-11)', () => {
  it.each<['leveling' | 'pvp', RoomStage, boolean]>([
    ['leveling', 'formed', true],
    ['leveling', 'awaiting_host', true],
    ['leveling', 'created', true],
    ['leveling', 'active', true],
    ['pvp', 'formed', true],
    ['pvp', 'awaiting_host', true],
    ['pvp', 'created', true],
    ['pvp', 'active', false],
  ])('a %s room that is %s with a free slot accepts a join: %s', (mode, stage, accepted) => {
    const room = stored({ mode, stage, present: 1, capacity: 4 });
    const result = room.join('bruno', 'bruno-pal');
    expect(result.ok).toBe(accepted);
    if (!accepted && !result.ok) {
      expect(result.error).toBe('room-not-joinable');
    }
  });

  it.each<RoomStage>(['closed', 'expired'])('a %s room refuses with room-closed', (stage) => {
    const room = stored({ mode: 'leveling', stage, present: 2, capacity: 8 });
    expect(room.join('bruno', 'c')).toEqual({ ok: false, error: 'room-closed' });
  });

  it('answers room-closed before already-member and room-full', () => {
    const room = stored({ mode: 'leveling', stage: 'closed', present: 8, capacity: 8 });
    expect(room.join('m3', 'c')).toEqual({ ok: false, error: 'room-closed' });
  });

  it('refuses a member who is in the room already, before room-full', () => {
    const room = stored({ mode: 'leveling', stage: 'created', present: 8, capacity: 8 });
    expect(room.join('m3', 'c3')).toEqual({ ok: false, error: 'already-member' });
  });

  it('takes the seventh and the eighth player, and refuses the ninth', () => {
    const seven = stored({ mode: 'leveling', stage: 'created', present: 7, capacity: 8 });
    const joined = seven.join('bruno', 'c');
    if (!joined.ok) throw new Error('7 of 8 accepts one more');
    expect(joined.value.room.members).toHaveLength(8);
    expect(joined.value.room.join('carla', 'c')).toEqual({ ok: false, error: 'room-full' });
  });

  it('answers room-full before the stage rule: a full PvP room that is active is full', () => {
    const room = stored({ mode: 'pvp', stage: 'active', present: 2, capacity: 2 });
    expect(room.join('bruno', 'c')).toEqual({ ok: false, error: 'room-full' });
  });

  it('refuses a room with no listing facts: it was never listed', () => {
    const restored = LobbyRoom.restore({
      id: 'r',
      matchId: 'm',
      mode: 'leveling',
      activity: 'baal',
      difficulty: 'hell',
      hostAccountId: 'm0',
      stage: 'created',
      currentRun: 1,
      gameName: (() => {
        const name = GameName.of('baal', 'hell', 1);
        if (!name.ok) throw new Error('name');
        return name.value;
      })(),
      members: [{ accountId: 'm0', characterId: null, joinOrder: 0, role: 'host' }],
      createdAt: NOW,
    });
    if (!restored.ok) throw new Error('restore');
    expect(restored.value.join('bruno', 'c')).toEqual({ ok: false, error: 'room-not-joinable' });
  });

  it('adds the joiner as an unconfirmed member after the last, and moves no stage', () => {
    const room = stored({ mode: 'leveling', stage: 'created', present: 2, capacity: 8 });
    const result = room.join('bruno', 'bruno-pal');
    if (!result.ok) throw new Error('join');
    const after = result.value.room;

    expect(after.stage).toBe('created');
    expect(after.members.at(-1)).toEqual({
      accountId: 'bruno',
      characterId: 'bruno-pal',
      joinOrder: 2,
      role: 'member',
      confirmed: false,
      elsewhere: false,
    });
    expect(after.members.slice(0, 2)).toEqual(room.members);
    expect(after.hostAccountId).toBe('m0');
    expect(room.members).toHaveLength(2);
  });

  it('gives the joiner an order after every member, even when a lower one left', () => {
    const base = stored({ mode: 'leveling', stage: 'created', present: 3, capacity: 8 });
    const left = base.leave('m1');
    if (!left.ok) throw new Error('leave');
    const joined = left.value.room.join('bruno', 'c');
    if (!joined.ok) throw new Error('join');
    expect(joined.value.room.members.map((member) => member.joinOrder)).toEqual([0, 2, 3]);
  });

  it('keeps an active leveling room active, the joiner unconfirmed and the others confirmed (OPR-09)', () => {
    const room = stored({ mode: 'leveling', stage: 'active', present: 3, capacity: 8 });
    const result = room.join('bruno', 'c');
    if (!result.ok) throw new Error('join');
    const after = result.value.room;

    expect(after.stage).toBe('active');
    expect(after.members.map((member) => member.confirmed)).toEqual([true, true, true, false]);
  });

  it('emits the member change and the assignment of the current run (OPR-11)', () => {
    const room = stored({ mode: 'leveling', stage: 'created', present: 2, capacity: 8 });
    const result = room.join('bruno', 'c');
    if (!result.ok) throw new Error('join');

    expect(result.value.events.map((event) => event.type)).toEqual([
      'RoomMemberChanged',
      'RoomAssignmentChanged',
    ]);
    expect(result.value.events[0]?.payload).toMatchObject({
      roomId: 'room-x',
      change: 'joined',
      accountId: 'bruno',
    });
    expect(result.value.events[1]?.payload).toMatchObject({
      roomId: 'room-x',
      run: 2,
      expectedGameName: 'mmbaalh-5',
    });
    const assigned = result.value.events[1];
    if (assigned?.type !== 'RoomAssignmentChanged') throw new Error('assignment');
    expect(assigned.payload.members.map((member) => member.accountId)).toEqual(['m0', 'm1', 'bruno']);
  });
});

describe('readyToStart and the confirmation of a joiner (OPR-09, OPR-10)', () => {
  it('a host alone is never ready, even confirmed', () => {
    expect(stored({ mode: 'leveling', stage: 'created', present: 1, capacity: 8 }).readyToStart).toBe(false);
  });

  it('two confirmed members of a leveling room are ready; one unconfirmed makes it not ready', () => {
    expect(stored({ mode: 'leveling', stage: 'created', present: 2, capacity: 8 }).readyToStart).toBe(true);
    expect(
      stored({ mode: 'leveling', stage: 'created', present: 2, capacity: 8, unconfirmed: ['m1'] })
        .readyToStart,
    ).toBe(false);
  });

  it('a PvP room is ready only when full and confirmed', () => {
    expect(stored({ mode: 'pvp', stage: 'created', present: 3, capacity: 4 }).readyToStart).toBe(false);
    expect(stored({ mode: 'pvp', stage: 'created', present: 4, capacity: 4 }).readyToStart).toBe(true);
    expect(stored({ mode: 'pvp', stage: 'created', present: 2, capacity: 2 }).readyToStart).toBe(true);
  });

  it('a room a match formed keeps its rule: every member confirmed, even one member', () => {
    expect(
      stored({ mode: 'pvp', stage: 'created', present: 1, capacity: 2, source: 'match' }).readyToStart,
    ).toBe(true);
    expect(
      stored({
        mode: 'pvp',
        stage: 'created',
        present: 2,
        capacity: 2,
        source: 'match',
        unconfirmed: ['m1'],
      }).readyToStart,
    ).toBe(false);
  });

  it('the host creating the game moves a room to created, and a host alone stays there', () => {
    const outcome = seen(opened(), 'ana');
    if (outcome.outcome !== 'created') throw new Error('created');
    expect(outcome.room.stage).toBe('created');
    expect(outcome.room.members[0]?.confirmed).toBe(true);
  });

  it('the first joiner confirmed in a created room makes it active', () => {
    const created = seen(opened(), 'ana');
    if (created.outcome !== 'created') throw new Error('created');
    const joined = created.room.join('bruno', 'c');
    if (!joined.ok) throw new Error('join');
    expect(joined.value.room.stage).toBe('created');

    const confirmed = seen(joined.value.room, 'bruno');
    expect(confirmed.outcome).toBe('active');
    if (confirmed.outcome === 'active') {
      expect(confirmed.room.stage).toBe('active');
    }
  });

  it('a duel for 4 stays created until the last slot is taken and confirmed', () => {
    const created = seen(opened({ activity: 'duel2v2' }), 'ana');
    if (created.outcome !== 'created') throw new Error('created');
    let room = created.room;
    for (const name of ['bruno', 'carla']) {
      const joined = room.join(name, 'c');
      if (!joined.ok) throw new Error('join');
      const confirmed = seen(joined.value.room, name);
      if (confirmed.outcome !== 'confirmed') throw new Error(`confirmed ${name}`);
      room = confirmed.room;
      expect(room.stage).toBe('created');
      expect(room.join('x', 'c').ok).toBe(true);
    }
    const last = room.join('dani', 'c');
    if (!last.ok) throw new Error('join');
    const finish = seen(last.value.room, 'dani');
    expect(finish.outcome).toBe('active');
  });

  it('a joiner of an active leveling room is confirmed when the agent reads the name, and the stage stays', () => {
    const joined = stored({ mode: 'leveling', stage: 'active', present: 3, capacity: 8 }).join('bruno', 'c');
    if (!joined.ok) throw new Error('join');

    const outcome = seen(joined.value.room, 'bruno');

    expect(outcome.outcome).toBe('confirmed');
    if (outcome.outcome !== 'confirmed') return;
    expect(outcome.room.stage).toBe('active');
    expect(outcome.room.members.every((member) => member.confirmed)).toBe(true);
    expect(outcome.events.map((event) => event.type)).toEqual(['RoomMemberChanged']);
    expect(outcome.events[0]?.payload).toMatchObject({ change: 'confirmed', accountId: 'bruno' });
  });

  it('a second sighting of a confirmed member in an active room changes nothing', () => {
    const room = stored({ mode: 'leveling', stage: 'active', present: 3, capacity: 8 });
    expect(seen(room, 'm1').outcome).toBe('ignored');
  });

  it('a member leaving a created list room makes it active when the rest are ready, and not when one is left alone', () => {
    const ready = stored({
      mode: 'leveling',
      stage: 'created',
      present: 3,
      capacity: 8,
      unconfirmed: ['m2'],
    }).leave('m2');
    if (!ready.ok) throw new Error('leave');
    expect(ready.value.room.stage).toBe('active');

    const alone = stored({
      mode: 'leveling',
      stage: 'created',
      present: 2,
      capacity: 8,
      unconfirmed: ['m1'],
    }).leave('m1');
    if (!alone.ok) throw new Error('leave');
    expect(alone.value.room.stage).toBe('created');
  });
});

describe('a slot that reopens (OPR-12)', () => {
  it('a full leveling room takes a join again after a member leaves', () => {
    const full = stored({ mode: 'leveling', stage: 'active', present: 8, capacity: 8 });
    expect(full.join('bruno', 'c')).toEqual({ ok: false, error: 'room-full' });
    const left = full.leave('m5');
    if (!left.ok) throw new Error('leave');
    expect(left.value.room.join('bruno', 'c').ok).toBe(true);
  });

  it('the host leaving hands the role on by join order and the room stays open', () => {
    const joined = opened().join('bruno', 'c');
    if (!joined.ok) throw new Error('join');
    const left = joined.value.room.leave('ana');
    if (!left.ok) throw new Error('leave');
    expect(left.value.room.hostAccountId).toBe('bruno');
    expect(left.value.room.stage).toBe('formed');
  });

  it('the last member leaving closes the room', () => {
    const left = opened().leave('ana');
    if (!left.ok) throw new Error('leave');
    expect(left.value.room.stage).toBe('closed');
  });
});
