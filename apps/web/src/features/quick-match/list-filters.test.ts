import { ROOM_ACTIVITIES } from '@d2rmm/contracts';
import { describe, expect, it } from 'vitest';
import { quickMatchFilters } from './list-filters.ts';

describe('quickMatchFilters', () => {
  it('leaves an open filter open, for the short step to ask', () => {
    expect(quickMatchFilters({ activity: 'all', difficulty: 'all' })).toStrictEqual({
      activity: null,
      difficulty: null,
    });
  });

  it.each(['duel1v1', 'duel2v2', 'arena6'] as const)('reads %s as PvP', (activity) => {
    expect(quickMatchFilters({ activity, difficulty: 'hell' })).toStrictEqual({
      activity: 'pvp',
      difficulty: 'hell',
    });
  });

  it.each(['baal', 'chaos', 'cows', 'tz', 'heralds'] as const)(
    'keeps the leveling activity %s',
    (activity) => {
      expect(quickMatchFilters({ activity, difficulty: 'nightmare' })).toStrictEqual({
        activity,
        difficulty: 'nightmare',
      });
    },
  );

  it('knows every activity the list has', () => {
    for (const activity of ROOM_ACTIVITIES) {
      expect(quickMatchFilters({ activity, difficulty: 'normal' }).activity).not.toBeNull();
    }
  });
});
