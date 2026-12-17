import type { CharacterView } from '@d2rmm/contracts';
import { describe, expect, it } from 'vitest';
import {
  characterGate,
  defaultMinLevel,
  planQuickMatch,
  type QuickMatchAnswers,
  type QuickMatchFilters,
} from './quick-match-request.ts';

const SORC: CharacterView = {
  id: 'c-sorc',
  name: 'Sorc',
  class: 'sorceress',
  level: 80,
  hardcore: false,
  ladder: 'ladder',
  era: 'lod',
  unlockedDifficulties: ['normal', 'nightmare', 'hell'],
  readAt: '2026-11-10T12:00:00.000Z',
};

const OPEN: QuickMatchFilters = { activity: null, difficulty: null };

function plan(filters: QuickMatchFilters, answers: QuickMatchAnswers = {}, character = SORC) {
  return planQuickMatch({ filters, answers, character, region: 'americas' });
}

describe('characterGate', () => {
  it('has no reason for a character that declared ladder and era', () => {
    expect(characterGate(SORC)).toBeNull();
  });
  it('says no character is read', () => {
    expect(characterGate(undefined)).toBe('noCharacter');
  });
  it.each([
    ['ladder', { ladder: null }],
    ['era', { era: null }],
  ])('says undeclared when the %s is not declared', (_name, change) => {
    expect(characterGate({ ...SORC, ...change })).toBe('undeclared');
  });
});

describe('planQuickMatch: what the step asks', () => {
  it('asks only the leveling questions when the filters say Baal and Hell', () => {
    const result = plan({ activity: 'baal', difficulty: 'hell' });
    expect(result.ask).toStrictEqual(['role', 'minLevel']);
    expect(result.missing).toStrictEqual(['role']);
    expect(result.request).toBeNull();
  });

  it('asks the format and the rules when the filters say PvP and Hell', () => {
    const result = plan({ activity: 'pvp', difficulty: 'hell' });
    expect(result.ask).toStrictEqual(['format', 'rules']);
    expect(result.missing).toStrictEqual(['format', 'rules']);
  });

  it('asks the activity and the difficulty when both filters are open, and nothing else yet', () => {
    const result = plan(OPEN);
    expect(result.ask).toStrictEqual(['activity', 'difficulty']);
    expect(result.missing).toStrictEqual(['activity', 'difficulty']);
    expect(result.activity).toBeNull();
    expect(result.difficulty).toBeNull();
    expect(result.request).toBeNull();
  });

  it('asks the difficulty alone when only the activity is filtered', () => {
    const result = plan({ activity: 'cows', difficulty: null });
    expect(result.ask).toStrictEqual(['difficulty', 'role', 'minLevel']);
    // The minimum level has no default until the difficulty is known.
    expect(result.missing).toStrictEqual(['difficulty', 'role', 'minLevel']);
  });

  it('adds the mode questions once the open activity is answered', () => {
    expect(plan(OPEN, { activity: 'pvp' }).ask).toStrictEqual(['activity', 'difficulty', 'format', 'rules']);
    expect(plan(OPEN, { activity: 'chaos' }).ask).toStrictEqual([
      'activity',
      'difficulty',
      'role',
      'minLevel',
    ]);
  });

  it('keeps a set filter over a different answer', () => {
    const result = plan(
      { activity: 'baal', difficulty: 'hell' },
      { activity: 'pvp', difficulty: 'normal', role: 'teleporter' },
    );
    expect(result.activity).toBe('baal');
    expect(result.difficulty).toBe('hell');
    expect(result.request).toMatchObject({ mode: 'leveling', difficulty: 'hell', activity: 'baal' });
  });
});

describe('planQuickMatch: the request', () => {
  it('builds a leveling ticket from the filters and the answers, in the player region', () => {
    const result = plan({ activity: 'baal', difficulty: 'hell' }, { role: 'teleporter', minLevel: 75 });
    expect(result.missing).toStrictEqual([]);
    expect(result.reason).toBeNull();
    expect(result.request).toStrictEqual({
      mode: 'leveling',
      characterId: 'c-sorc',
      difficulty: 'hell',
      region: 'americas',
      activity: 'baal',
      role: 'teleporter',
      minLevel: 75,
    });
  });

  it('builds a PvP ticket', () => {
    const result = plan({ activity: 'pvp', difficulty: 'hell' }, { format: '2v2', rules: 'bm' });
    expect(result.request).toStrictEqual({
      mode: 'pvp',
      characterId: 'c-sorc',
      difficulty: 'hell',
      region: 'americas',
      format: '2v2',
      rules: 'bm',
    });
  });

  it('builds a ticket from answers alone when both filters are open', () => {
    const result = plan(OPEN, { activity: 'pvp', difficulty: 'nightmare', format: 'duel', rules: 'gm' });
    expect(result.request).toMatchObject({ mode: 'pvp', difficulty: 'nightmare', region: 'americas' });
  });

  it('sends no request while one question is missing, each alone', () => {
    const filters: QuickMatchFilters = { activity: 'pvp', difficulty: 'hell' };
    expect(plan(filters, { rules: 'gm' }).missing).toStrictEqual(['format']);
    expect(plan(filters, { rules: 'gm' }).request).toBeNull();
    expect(plan(filters, { format: 'duel' }).missing).toStrictEqual(['rules']);
    expect(plan(filters, { format: 'duel' }).request).toBeNull();
  });

  it('starts the minimum level at the floor of the difficulty (★3)', () => {
    expect(defaultMinLevel('normal')).toBe(10);
    expect(defaultMinLevel('nightmare')).toBe(40);
    expect(defaultMinLevel('hell')).toBe(70);
    const result = plan({ activity: 'baal', difficulty: 'nightmare' }, { role: 'killer' });
    expect(result.request).toMatchObject({ minLevel: 40 });
  });
});

describe('planQuickMatch: the entry reasons', () => {
  const filters: QuickMatchFilters = { activity: 'baal', difficulty: 'hell' };
  const answers: QuickMatchAnswers = { role: 'killer' };

  it('shows the character reasons before any choice is complete', () => {
    expect(plan(OPEN, {}, { ...SORC, ladder: null }).reason).toBe('undeclared');
    expect(
      planQuickMatch({ filters: OPEN, answers: {}, character: undefined, region: 'europe' }).reason,
    ).toBe('noCharacter');
  });

  it('refuses a locked difficulty', () => {
    const result = plan(filters, answers, { ...SORC, unlockedDifficulties: ['normal'] });
    expect(result.reason).toBe('difficultyLocked');
    expect(result.request).toBeNull();
  });

  it('refuses a minimum level under the floor, and accepts the floor itself', () => {
    expect(plan(filters, { ...answers, minLevel: 69 }).reason).toBe('minimumBelowFloor');
    expect(plan(filters, { ...answers, minLevel: 69 }).request).toBeNull();
    expect(plan(filters, { ...answers, minLevel: 70 }).reason).toBeNull();
  });

  it('refuses a minimum level above the character level, and accepts it equal', () => {
    expect(plan(filters, { ...answers, minLevel: 81 }).reason).toBe('belowMinimum');
    expect(plan(filters, { ...answers, minLevel: 80 }).reason).toBeNull();
  });

  it('refuses a character under the level for the difficulty', () => {
    expect(plan(filters, answers, { ...SORC, level: 69 }).reason).toBe('belowFloor');
  });

  it('refuses a minimum level that is not a whole number', () => {
    expect(plan(filters, { ...answers, minLevel: 70.5 }).reason).toBe('minimumBelowFloor');
  });

  it('refuses Heralds outside Hell and Reign of the Warlock', () => {
    expect(plan({ activity: 'heralds', difficulty: 'hell' }, answers).reason).toBe('activityNotAvailable');
    expect(
      plan({ activity: 'heralds', difficulty: 'hell' }, answers, { ...SORC, era: 'rotw' }).reason,
    ).toBeNull();
  });

  it('never refuses PvP for a level', () => {
    const result = plan(
      { activity: 'pvp', difficulty: 'hell' },
      { format: 'duel', rules: 'gm' },
      { ...SORC, level: 1, unlockedDifficulties: ['normal', 'nightmare', 'hell'] },
    );
    expect(result.reason).toBeNull();
    expect(result.request).not.toBeNull();
  });
});
