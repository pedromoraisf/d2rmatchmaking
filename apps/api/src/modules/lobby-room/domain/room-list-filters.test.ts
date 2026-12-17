import { describe, expect, it } from 'vitest';
import { listingAcceptsJoin, matchesFilters, rowOf, type RoomListing } from './room-listing.ts';

const listing: RoomListing = {
  id: 'room-1',
  origin: 'platform',
  region: 'americas',
  gameName: 'mmbaalh-12',
  activity: 'baal',
  difficulty: 'hell',
  ladder: 'ladder',
  core: 'softcore',
  era: 'lod',
  stage: 'created',
  members: 3,
  capacity: 8,
  tags: [],
};

describe('matchesFilters (RLS-05)', () => {
  it('matches everything when no filter is given', () => {
    expect(matchesFilters(listing, {})).toBe(true);
  });

  it.each([
    ['origin', { origin: 'platform' as const }, { origin: 'spotted' as const }],
    ['activity', { activity: 'baal' as const }, { activity: 'cows' as const }],
    ['difficulty', { difficulty: 'hell' as const }, { difficulty: 'normal' as const }],
    ['ladder', { ladder: 'ladder' as const }, { ladder: 'non-ladder' as const }],
    ['core', { core: 'softcore' as const }, { core: 'hardcore' as const }],
  ])('filters by %s alone', (_name, matching, other) => {
    expect(matchesFilters(listing, matching)).toBe(true);
    expect(matchesFilters(listing, other)).toBe(false);
  });

  it('needs every filter given to match', () => {
    expect(matchesFilters(listing, { activity: 'baal', difficulty: 'hell', core: 'softcore' })).toBe(true);
    expect(matchesFilters(listing, { activity: 'baal', difficulty: 'hell', core: 'hardcore' })).toBe(false);
  });

  it('shows no spotted room in F3 (RLS-09)', () => {
    expect(matchesFilters(listing, { origin: 'spotted' })).toBe(false);
  });
});

describe('rowOf (RLS-10)', () => {
  it('carries the facts and counts and not the region', () => {
    const row = rowOf({ ...listing, accountId: 'a-1', members2: [] } as unknown as RoomListing);
    expect(row).toEqual({
      id: 'room-1',
      origin: 'platform',
      gameName: 'mmbaalh-12',
      activity: 'baal',
      difficulty: 'hell',
      ladder: 'ladder',
      core: 'softcore',
      era: 'lod',
      stage: 'created',
      members: 3,
      capacity: 8,
      tags: [],
    });
  });
});

describe('listingAcceptsJoin (RLS-06)', () => {
  it('reads the mode from the activity', () => {
    expect(listingAcceptsJoin({ ...listing, stage: 'active' })).toBe(true);
    expect(
      listingAcceptsJoin({ ...listing, activity: 'duel1v1', stage: 'active', members: 1, capacity: 2 }),
    ).toBe(false);
    expect(
      listingAcceptsJoin({
        ...listing,
        activity: 'duel1v1',
        stage: 'awaiting_host',
        members: 1,
        capacity: 2,
      }),
    ).toBe(true);
  });
});
