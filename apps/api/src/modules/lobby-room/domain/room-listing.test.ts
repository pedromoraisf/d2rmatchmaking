import { describe, expect, it } from 'vitest';
import {
  SequentialIdGenerator,
  type MatchFormedPayload,
  type RoomStage,
} from '../../../shared-kernel/index.ts';
import { LobbyRoom } from './lobby-room.ts';
import {
  acceptsJoin,
  activityOf,
  capacityOf,
  listingOf,
  modeOfActivity,
  unlistedReason,
} from './room-listing.ts';

const NOW = new Date('2026-11-28T10:00:00.000Z');

function members(count: number): MatchFormedPayload['members'] {
  return Array.from({ length: count }, (_, index) => ({
    accountId: `account-${index + 1}`,
    characterId: null,
    joinOrder: index + 1,
    role: index === 0 ? ('host' as const) : ('member' as const),
  }));
}

function room(overrides: Partial<MatchFormedPayload> = {}): LobbyRoom {
  const opened = LobbyRoom.fromMatch(
    {
      matchId: 'match-1',
      mode: 'leveling',
      activity: 'baal',
      difficulty: 'hell',
      region: 'europe',
      ladder: 'hc-nonladder',
      era: 'rotw',
      members: members(8),
      ...overrides,
    },
    12,
    new SequentialIdGenerator('room'),
    NOW,
  );
  if (!opened.ok) {
    throw new Error('expected the room to open');
  }
  return opened.value.room;
}

describe('the listing facts of a room (RLS-01)', () => {
  it('keeps the match region, ladder and era and a capacity of its members', () => {
    expect(room().listing).toEqual({ region: 'europe', ladder: 'hc-nonladder', era: 'rotw', capacity: 8 });
    expect(room({ mode: 'pvp', activity: 'pvp', members: members(2) }).listing?.capacity).toBe(2);
  });

  it('keeps them through every transition', () => {
    const next = room().markAssignmentDelivered('account-1', NOW);
    expect(next?.room.listing).toEqual(room().listing);
  });

  it('restores a room with none as one that is never listed', () => {
    const base = room();
    const restored = LobbyRoom.restore({
      id: base.id,
      matchId: base.matchId,
      mode: base.mode,
      activity: base.activity,
      difficulty: base.difficulty,
      hostAccountId: base.hostAccountId,
      stage: 'created',
      currentRun: 1,
      gameName: base.gameName,
      members: base.members,
      createdAt: NOW,
    });
    expect(restored.ok && restored.value.listing).toBeNull();
    expect(restored.ok && listingOf(restored.value)).toBeNull();
  });
});

describe('listingOf (RLS-02, RLS-10)', () => {
  it('lists a room with a free slot as counts and facts only', () => {
    const listed = room({ members: members(8) });
    const left = listed.leave('account-8');
    if (!left.ok) {
      throw new Error('expected the member to leave');
    }
    expect(listingOf(left.value.room)).toEqual({
      id: listed.id,
      origin: 'platform',
      region: 'europe',
      gameName: 'mmbaalh-12',
      activity: 'baal',
      difficulty: 'hell',
      ladder: 'non-ladder',
      core: 'hardcore',
      era: 'rotw',
      stage: 'formed',
      members: 7,
      capacity: 8,
      tags: [],
    });
  });

  it('does not list a full room, and says why it left', () => {
    expect(listingOf(room())).toBeNull();
    expect(unlistedReason(room())).toBe('full');
  });

  it('does not list a room that ended, and says how', () => {
    const closed = room().close('account-1');
    if (!closed.ok) {
      throw new Error('expected the host to close it');
    }
    expect(listingOf(closed.value.room)).toBeNull();
    expect(unlistedReason(closed.value.room)).toBe('closed');
  });

  it('names a PvP room by its format', () => {
    expect(activityOf('pvp', 'pvp', 2)).toBe('duel1v1');
    expect(activityOf('pvp', 'pvp', 4)).toBe('duel2v2');
    expect(activityOf('pvp', 'pvp', 6)).toBe('arena6');
    expect(activityOf('pvp', 'pvp', 3)).toBeNull();
  });

  it('names only the glossary activities in leveling', () => {
    expect(activityOf('leveling', 'heralds', 8)).toBe('heralds');
    expect(activityOf('leveling', 'rush', 8)).toBeNull();
    expect(activityOf('leveling', 'duel1v1', 8)).toBeNull();
  });

  it('knows the mode of each activity', () => {
    expect(modeOfActivity('cows')).toBe('leveling');
    expect(modeOfActivity('arena6')).toBe('pvp');
  });
});

describe('acceptsJoin (RLS-06, FR-26)', () => {
  const stages: RoomStage[] = ['formed', 'awaiting_host', 'created', 'active', 'closed', 'expired'];

  it.each(stages)('a leveling room with a free slot at %s', (stage) => {
    expect(acceptsJoin({ mode: 'leveling', stage, members: 3, capacity: 8 })).toBe(
      stage !== 'closed' && stage !== 'expired',
    );
  });

  it.each(stages)('a PvP room with a free slot at %s', (stage) => {
    expect(acceptsJoin({ mode: 'pvp', stage, members: 1, capacity: 2 })).toBe(
      stage !== 'closed' && stage !== 'expired' && stage !== 'active',
    );
  });

  it('refuses a room with no free slot, at the boundary', () => {
    expect(acceptsJoin({ mode: 'leveling', stage: 'created', members: 7, capacity: 8 })).toBe(true);
    expect(acceptsJoin({ mode: 'leveling', stage: 'created', members: 8, capacity: 8 })).toBe(false);
  });
});

describe('capacityOf (OPR-01)', () => {
  it.each([
    ['baal', 8],
    ['chaos', 8],
    ['cows', 8],
    ['tz', 8],
    ['heralds', 8],
    ['duel1v1', 2],
    ['duel2v2', 4],
    ['arena6', 6],
  ] as const)('%s holds %i', (activity, capacity) => {
    expect(capacityOf(activity)).toBe(capacity);
  });
});
