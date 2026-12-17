import { describe, expect, it } from 'vitest';
import { SequentialIdGenerator, type MatchFormedPayload } from '../../../shared-kernel/index.ts';
import { GameName } from './game-name.ts';
import { LobbyRoom } from './lobby-room.ts';
import { Observation } from './observation.ts';

// The name the next run will have, reserved when a run opens (room-screens RSC-13, RSC-27).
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

function name(n: number): GameName {
  const made = GameName.of('baal', 'hell', n);
  if (!made.ok) {
    throw new Error('expected a game name');
  }
  return made.value;
}

function opened(reserved?: number): LobbyRoom {
  const result = LobbyRoom.fromMatch(match, 12, new SequentialIdGenerator('room'), T0, reserved);
  if (!result.ok) {
    throw new Error('expected the room to open');
  }
  return result.value.room;
}

function seen(accountId: string, value: string): Observation {
  const made = Observation.of({
    agentId: `agent-${accountId}`,
    idempotencyKey: `${accountId}-${value}`,
    roomId: 'room-1',
    accountId,
    type: 'GAME_NAME_SEEN',
    run: 1,
    value,
    confidence: 0.9,
    capturedAt: T0,
  });
  if (!made.ok) {
    throw new Error('expected an observation');
  }
  return made.value;
}

function active(reserved: number): LobbyRoom {
  const awaiting = opened(reserved).markAssignmentDelivered('account-1', T0)?.room;
  const created = awaiting?.observe(seen('account-1', 'mmbaalh-12'));
  const second =
    created?.outcome === 'created' ? created.room.observe(seen('account-2', 'mmbaalh-12')) : undefined;
  if (second?.outcome !== 'active') {
    throw new Error('expected an active room');
  }
  return second.room;
}

describe('LobbyRoom.nextGameName (RSC-13, RSC-27)', () => {
  it('holds the reserved name from the moment the room opens, built like every game name', () => {
    expect(opened(13).nextGameName?.value).toBe('mmbaalh-13');
  });

  it('holds none for a room opened without a reservation', () => {
    expect(opened().nextGameName).toBeNull();
  });

  it('keeps the reservation through the stage changes of a run', () => {
    expect(active(13).nextGameName?.value).toBe('mmbaalh-13');
  });

  it('reserves the name after the one it opens: run 2 takes the reserved name and a new one is reserved', () => {
    const result = active(13).openNextRun('account-1', name(13), new Date(T0.getTime() + 60_000), name(14));
    if (!result.ok) {
      throw new Error('expected a new run');
    }
    expect(result.value.room.gameName.value).toBe('mmbaalh-13');
    expect(result.value.room.nextGameName?.value).toBe('mmbaalh-14');
  });

  it('holds none after a run opened with no reservation after it', () => {
    const result = active(13).openNextRun('account-1', name(13), T0);
    if (!result.ok) {
      throw new Error('expected a new run');
    }
    expect(result.value.room.nextGameName).toBeNull();
  });

  it('releases the reservation when the host closes the room', () => {
    const closed = active(13).close('account-1');
    expect(closed.ok && closed.value.room.nextGameName).toBeNull();
  });

  it('releases the reservation when the room expires', () => {
    const awaiting = opened(13).markAssignmentDelivered('account-1', T0)?.room;
    const expired = awaiting?.expireIfDue(new Date(T0.getTime() + 181_000));
    expect(expired?.room.stage).toBe('expired');
    expect(expired?.room.nextGameName).toBeNull();
  });

  it('releases the reservation when the last member leaves and closes the room', () => {
    const alone = opened(13).leave('account-2');
    if (!alone.ok) {
      throw new Error('expected a leave');
    }
    const closed = alone.value.room.leave('account-1');
    expect(closed.ok && closed.value.room.stage).toBe('closed');
    expect(closed.ok && closed.value.room.nextGameName).toBeNull();
  });

  it('keeps the reservation when a member leaves and the room stays open', () => {
    const left = opened(13).leave('account-2');
    expect(left.ok && left.value.room.nextGameName?.value).toBe('mmbaalh-13');
  });

  it('restores the reservation it was stored with, and none when it was stored with none', () => {
    const base = {
      id: 'room-1',
      matchId: 'match-1',
      mode: 'leveling' as const,
      activity: 'baal',
      difficulty: 'hell' as const,
      hostAccountId: 'account-1',
      stage: 'active' as const,
      currentRun: 1,
      gameName: name(12),
      members: [
        { accountId: 'account-1', characterId: null, joinOrder: 1, role: 'host' as const },
        { accountId: 'account-2', characterId: null, joinOrder: 2, role: 'member' as const },
      ],
      createdAt: T0,
    };
    const withName = LobbyRoom.restore({ ...base, nextGameName: name(13) });
    const without = LobbyRoom.restore(base);
    expect(withName.ok && withName.value.nextGameName?.value).toBe('mmbaalh-13');
    expect(without.ok && without.value.nextGameName).toBeNull();
  });
});

describe('LobbyRoom.nextRunRefusal (RSC-13)', () => {
  it('says why a request cannot start the next run, and is null for the host of an active room', () => {
    expect(active(13).nextRunRefusal('account-1')).toBeNull();
    expect(active(13).nextRunRefusal('account-2')).toBe('not-host');
    expect(active(13).nextRunRefusal('account-9')).toBe('not-member');
    expect(opened(13).nextRunRefusal('account-1')).toBe('wrong-stage');
  });

  it('refuses the host of a room that is over', () => {
    const closed = active(13).close('account-1');
    expect(closed.ok && closed.value.room.nextRunRefusal('account-1')).toBe('wrong-stage');
  });
});
