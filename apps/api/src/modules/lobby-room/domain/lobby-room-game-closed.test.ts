import { describe, expect, it } from 'vitest';
import { SequentialIdGenerator, type MatchFormedPayload } from '../../../shared-kernel/index.ts';
import { LobbyRoom } from './lobby-room.ts';
import { Observation, type ObservationType } from './observation.ts';

const T0 = new Date('2026-11-01T10:00:00.000Z');

const match: MatchFormedPayload = {
  matchId: 'match-1',
  mode: 'leveling',
  activity: 'baal',
  difficulty: 'hell',
  region: 'americas',
  ladder: 'sc-ladder',
  era: 'rotw',
  members: [1, 2].map((order) => ({
    accountId: `account-${order}`,
    characterId: null,
    joinOrder: order,
    role: order === 1 ? ('host' as const) : ('member' as const),
  })),
};

let sequence = 0;

function observation(
  accountId: string,
  type: ObservationType,
  options: { run?: number; value?: string } = {},
): Observation {
  const made = Observation.of({
    agentId: `agent-${accountId}`,
    idempotencyKey: `${accountId}-${type}-${String(options.run ?? 1)}-${String(++sequence)}`,
    roomId: 'room-1',
    accountId,
    type,
    run: options.run ?? 1,
    value: options.value ?? (type === 'OTHER_GAME_SEEN' ? '' : 'mmbaalh-12'),
    confidence: 0.9,
    capturedAt: T0,
  });
  if (!made.ok) {
    throw new Error('expected an observation');
  }
  return made.value;
}

function formed(): LobbyRoom {
  const opened = LobbyRoom.fromMatch(match, 12, new SequentialIdGenerator('room'), T0);
  if (!opened.ok) {
    throw new Error('expected the room to open');
  }
  return opened.value.room;
}

/** A `created` room: the host confirmed, the guest not yet. */
function created(): LobbyRoom {
  const outcome = formed().observe(observation('account-1', 'GAME_NAME_SEEN'));
  if (outcome.outcome !== 'created') {
    throw new Error('expected created');
  }
  return outcome.room;
}

function active(): LobbyRoom {
  const outcome = created().observe(observation('account-2', 'GAME_NAME_SEEN'));
  if (outcome.outcome !== 'active') {
    throw new Error('expected active');
  }
  return outcome.room;
}

function closedOf(room: LobbyRoom, accountId: string): boolean {
  return room.members.find((member) => member.accountId === accountId)?.gameClosed === true;
}

describe('LobbyRoom.gameStopped (GCM-01, GCM-04)', () => {
  it('marks a confirmed member of a created room, tells the site and keeps everything else', () => {
    const room = created();
    const change = room.gameStopped('account-1');
    if (change === null) {
      throw new Error('expected a change');
    }
    expect(closedOf(change.room, 'account-1')).toBe(true);
    expect(closedOf(change.room, 'account-2')).toBe(false);
    expect(change.room.members.find((member) => member.accountId === 'account-1')?.confirmed).toBe(true);
    expect(change.room.stage).toBe('created');
    expect(change.room.hostAccountId).toBe('account-1');
    expect(change.room.currentRun).toBe(room.currentRun);
    expect(change.room.gameName).toBe(room.gameName);
    expect(change.events.map((event) => event.type)).toEqual(['RoomMemberChanged']);
    expect(change.events[0]?.payload).toMatchObject({ change: 'game_closed', accountId: 'account-1' });
  });

  it('keeps an active room active', () => {
    const change = active().gameStopped('account-2');
    expect(change?.room.stage).toBe('active');
    expect(change === null ? null : closedOf(change.room, 'account-2')).toBe(true);
    expect(change?.events).toHaveLength(1);
  });

  it('marks a member who is also elsewhere without lifting that mark', () => {
    const away = created().observe(observation('account-1', 'OTHER_GAME_SEEN'));
    if (away.outcome !== 'elsewhere') {
      throw new Error('expected elsewhere');
    }
    const change = away.room.gameStopped('account-1');
    expect(change === null ? null : closedOf(change.room, 'account-1')).toBe(true);
    expect(change?.room.members[0]?.elsewhere).toBe(true);
  });

  it('changes nothing for a repeat', () => {
    const first = created().gameStopped('account-1');
    expect(first?.room.gameStopped('account-1')).toBeNull();
  });

  it('changes nothing for a member who is not confirmed or a stranger', () => {
    const room = created();
    expect(room.gameStopped('account-2')).toBeNull();
    expect(room.gameStopped('account-9')).toBeNull();
  });

  it('changes nothing in a room that is not created or active', () => {
    expect(formed().gameStopped('account-1')).toBeNull();
    const awaiting = formed().markAssignmentDelivered('account-1', T0);
    expect(awaiting?.room.gameStopped('account-1')).toBeNull();
    const closed = created().close('account-1');
    if (!closed.ok) {
      throw new Error('expected closed');
    }
    expect(closed.value.room.gameStopped('account-1')).toBeNull();
  });
});

describe('LobbyRoom.observe after gameStopped (GCM-03)', () => {
  function stopped(room: LobbyRoom, accountId: string): LobbyRoom {
    const change = room.gameStopped(accountId);
    if (change === null) {
      throw new Error('expected a change');
    }
    return change.room;
  }

  it('lifts the mark when the room game name is read for the current run, with a member event only', () => {
    const outcome = stopped(created(), 'account-1').observe(observation('account-1', 'GAME_NAME_SEEN'));
    if (outcome.outcome !== 'returned') {
      throw new Error('expected returned');
    }
    expect(closedOf(outcome.room, 'account-1')).toBe(false);
    expect(outcome.room.stage).toBe('created');
    expect(outcome.events.map((event) => event.type)).toEqual(['RoomMemberChanged']);
    expect(outcome.events[0]?.payload).toMatchObject({ change: 'returned', accountId: 'account-1' });
  });

  it('lifts both marks of a member who was elsewhere and closed the game', () => {
    const away = created().observe(observation('account-1', 'OTHER_GAME_SEEN'));
    if (away.outcome !== 'elsewhere') {
      throw new Error('expected elsewhere');
    }
    const outcome = stopped(away.room, 'account-1').observe(observation('account-1', 'GAME_NAME_SEEN'));
    expect(outcome.outcome).toBe('returned');
    const member = outcome.outcome === 'returned' ? outcome.room.members[0] : undefined;
    expect(member?.gameClosed).toBeUndefined();
    expect(member?.elsewhere).toBe(false);
  });

  it('lifts only the returning member and leaves the other member marks as they were (GCM-03, ARL-10)', () => {
    const room = active();
    const first = room.observe(observation('account-1', 'OTHER_GAME_SEEN'));
    const second =
      first.outcome === 'elsewhere' ? first.room.observe(observation('account-2', 'OTHER_GAME_SEEN')) : first;
    if (second.outcome !== 'elsewhere') {
      throw new Error('expected elsewhere');
    }
    const both = stopped(stopped(second.room, 'account-1'), 'account-2');
    expect(both.members.map((member) => [member.gameClosed === true, member.elsewhere])).toEqual([
      [true, true],
      [true, true],
    ]);

    const outcome = both.observe(observation('account-1', 'GAME_NAME_SEEN'));
    if (outcome.outcome !== 'returned') {
      throw new Error('expected returned');
    }
    expect(outcome.room.members.map((member) => [member.gameClosed === true, member.elsewhere])).toEqual([
      [false, false],
      [true, true],
    ]);
  });

  it('confirms a guest again in an active room', () => {
    const outcome = stopped(active(), 'account-2').observe(observation('account-2', 'GAME_NAME_SEEN'));
    expect(outcome.outcome === 'returned' ? outcome.room.stage : null).toBe('active');
  });

  it('does not lift it for a wrong name or a stale run', () => {
    const room = stopped(created(), 'account-1');
    expect(room.observe(observation('account-1', 'GAME_NAME_SEEN', { value: 'mmbaaxh-12' })).outcome).toBe(
      'ignored',
    );
    expect(room.observe(observation('account-1', 'GAME_NAME_SEEN', { run: 2 })).outcome).toBe('ignored');
  });

  it('clears it when the next run opens', () => {
    const next = LobbyRoom.fromMatch(match, 13, new SequentialIdGenerator('x'), T0);
    if (!next.ok) {
      throw new Error('name');
    }
    const opened = stopped(active(), 'account-1').openNextRun('account-1', next.value.room.gameName, T0);
    if (!opened.ok) {
      throw new Error('expected the next run');
    }
    expect(opened.value.room.members.every((member) => member.gameClosed === undefined)).toBe(true);
  });

  it('is restored from stored state', () => {
    const room = stopped(created(), 'account-1');
    const restored = LobbyRoom.restore({
      id: room.id,
      matchId: room.matchId,
      mode: room.mode,
      activity: room.activity,
      difficulty: room.difficulty,
      hostAccountId: room.hostAccountId,
      stage: room.stage,
      currentRun: room.currentRun,
      gameName: room.gameName,
      members: room.members,
      createdAt: room.createdAt,
    });
    if (!restored.ok) {
      throw new Error('expected restore');
    }
    expect(closedOf(restored.value, 'account-1')).toBe(true);
    expect(closedOf(restored.value, 'account-2')).toBe(false);
  });
});
