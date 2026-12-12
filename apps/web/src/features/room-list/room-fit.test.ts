// @vitest-environment node
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import type { CharacterView, RoomRow } from '@d2rmm/contracts';
import {
  acceptsJoin,
  fitOf,
  fitOfRow,
  ROOM_LEVEL_FLOORS,
  modeOfActivity,
  type FitCharacter,
  type FitRoom,
  type LevelFloors,
} from './room-fit.ts';

// Resolved through the package, not by a relative path: the mutation sandbox sits two folders deeper than the source.
const FIXTURE = '@d2rmm/contracts/fixtures/room-fit-cases.json';

interface FitCase {
  readonly name: string;
  readonly room: FitRoom;
  readonly character: FitCharacter;
  readonly reasons: readonly string[];
}

// The table the API's rule runs too (RLU-04): a divergence fails on either side.
const table = JSON.parse(readFileSync(createRequire(import.meta.url).resolve(FIXTURE), 'utf8')) as {
  floors: LevelFloors;
  cases: FitCase[];
};

describe('fitOf (RLU-04)', () => {
  it.each(table.cases)('$name', ({ room, character, reasons }) => {
    expect(fitOf(room, character, table.floors)).toEqual(
      reasons.length === 0 ? { ok: true } : { ok: false, reasons },
    );
  });

  it('keeps the floors of the shared case table', () => {
    expect(ROOM_LEVEL_FLOORS).toEqual(table.floors);
  });
});

const row: RoomRow = {
  id: '11111111-1111-4111-8111-111111111111',
  origin: 'platform',
  gameName: 'mmbaalhell-1',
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

const sorceress: CharacterView = {
  id: '22222222-2222-4222-8222-222222222222',
  name: 'Ana',
  class: 'sorceress',
  level: 80,
  hardcore: false,
  unlockedDifficulties: ['normal', 'nightmare', 'hell'],
  ladder: 'ladder',
  era: 'lod',
  readAt: '2026-11-29T10:00:00.000Z',
};

describe('fitOfRow', () => {
  it('has no fit without an active character', () => {
    expect(fitOfRow(row, null)).toBeNull();
  });

  it('applies the rule to the row and the character', () => {
    expect(fitOfRow(row, sorceress)).toEqual({ ok: true });
    expect(fitOfRow({ ...row, core: 'hardcore' }, sorceress)).toEqual({
      ok: false,
      reasons: ['ladder-mismatch'],
    });
  });

  it('has no level rule for a PvP activity', () => {
    expect(fitOfRow({ ...row, activity: 'duel1v1' }, { ...sorceress, level: 1 })).toEqual({ ok: true });
  });
});

describe('modeOfActivity', () => {
  it.each(['duel1v1', 'duel2v2', 'arena6'] as const)('%s is PvP', (activity) => {
    expect(modeOfActivity(activity)).toBe('pvp');
  });
  it.each(['baal', 'chaos', 'cows', 'tz', 'heralds'] as const)('%s is leveling', (activity) => {
    expect(modeOfActivity(activity)).toBe('leveling');
  });
});

describe('acceptsJoin (FR-26)', () => {
  it('takes a join with a free slot in a live leveling room, even active', () => {
    expect(acceptsJoin({ ...row, stage: 'active' })).toBe(true);
  });
  it('refuses a PvP room once active, accepts it before', () => {
    expect(acceptsJoin({ ...row, activity: 'duel1v1', stage: 'active', members: 1, capacity: 2 })).toBe(
      false,
    );
    expect(acceptsJoin({ ...row, activity: 'duel1v1', stage: 'created', members: 1, capacity: 2 })).toBe(
      true,
    );
  });
  it('refuses a full or ended room', () => {
    expect(acceptsJoin({ ...row, members: 8 })).toBe(false);
    expect(acceptsJoin({ ...row, stage: 'closed' })).toBe(false);
    expect(acceptsJoin({ ...row, stage: 'expired' })).toBe(false);
  });
});
