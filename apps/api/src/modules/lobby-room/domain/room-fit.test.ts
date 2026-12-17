import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { fitOf, type FitCharacter, type FitReason, type FitRoom, type LevelFloors } from './room-fit.ts';

// Resolved through the package, not by a relative path: the mutation sandbox sits two folders deeper than the source.
const FIXTURE = '@d2rmm/contracts/fixtures/room-fit-cases.json';

interface FitCase {
  readonly name: string;
  readonly room: FitRoom;
  readonly character: FitCharacter;
  readonly reasons: readonly FitReason[];
}

// The table both this rule and the site's mirror run (design.md § Fit). Read as a file: the domain imports no contracts.
const table = JSON.parse(readFileSync(createRequire(import.meta.url).resolve(FIXTURE), 'utf8')) as {
  floors: LevelFloors;
  cases: FitCase[];
};

describe('fitOf (RLS-07)', () => {
  it.each(table.cases)('$name', ({ room, character, reasons }) => {
    const fit = fitOf(room, character, table.floors);
    expect(fit).toEqual(reasons.length === 0 ? { ok: true } : { ok: false, reasons });
  });

  it('reads the floor it is given, not one of its own', () => {
    const room: FitRoom = {
      mode: 'leveling',
      difficulty: 'normal',
      ladder: 'ladder',
      core: 'softcore',
      era: 'lod',
    };
    const character: FitCharacter = {
      level: 12,
      hardcore: false,
      ladder: 'ladder',
      era: 'lod',
      unlockedDifficulties: ['normal'],
    };
    expect(fitOf(room, character, { normal: 13, nightmare: 40, hell: 70 })).toEqual({
      ok: false,
      reasons: ['below-floor'],
    });
    expect(fitOf(room, character, { normal: 12, nightmare: 40, hell: 70 })).toEqual({ ok: true });
  });
});
