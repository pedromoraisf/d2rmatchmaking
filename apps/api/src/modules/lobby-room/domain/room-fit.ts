import type { GameDifficulty } from './game-name.ts';

/** Why a character does not fit a room, in the order they are reported (RLS-07). */
export const FIT_REASONS = [
  'undeclared-character',
  'difficulty-locked',
  'below-floor',
  'ladder-mismatch',
  'era-mismatch',
] as const;
export type FitReason = (typeof FIT_REASONS)[number];

export type Fit = { readonly ok: true } | { readonly ok: false; readonly reasons: readonly FitReason[] };

/** What a room asks of a character. */
export interface FitRoom {
  readonly mode: 'pvp' | 'leveling';
  readonly difficulty: GameDifficulty;
  readonly ladder: 'ladder' | 'non-ladder';
  readonly core: 'softcore' | 'hardcore';
  readonly era: 'lod' | 'rotw' | 'classic';
}

/** What a character brings: what the agent read and what the player declared (CHR-15). */
export interface FitCharacter {
  readonly level: number;
  readonly hardcore: boolean;
  readonly ladder: 'ladder' | 'non-ladder' | null;
  readonly era: 'lod' | 'rotw' | 'classic' | null;
  readonly unlockedDifficulties: readonly GameDifficulty[];
}

/** The level a character needs per difficulty in leveling; passed in from Matchmaking's entry rule, never copied here. */
export type LevelFloors = Readonly<Record<GameDifficulty, number>>;

/**
 * Whether a character fits a room, with every reason that applies. A character with no declared ladder or era is only
 * `undeclared-character`: its pool cannot be compared. PvP has no level rule (INV-02). The site mirrors this rule and both
 * run `packages/contracts/fixtures/room-fit-cases.json`.
 */
export function fitOf(room: FitRoom, character: FitCharacter, floors: LevelFloors): Fit {
  const reasons: FitReason[] = [];
  const declared = character.ladder !== null && character.era !== null;
  if (!declared) {
    reasons.push('undeclared-character');
  }
  if (!character.unlockedDifficulties.includes(room.difficulty)) {
    reasons.push('difficulty-locked');
  }
  if (room.mode === 'leveling' && character.level < floors[room.difficulty]) {
    reasons.push('below-floor');
  }
  if (declared) {
    if (character.ladder !== room.ladder || (character.hardcore ? 'hardcore' : 'softcore') !== room.core) {
      reasons.push('ladder-mismatch');
    }
    if (character.era !== room.era) {
      reasons.push('era-mismatch');
    }
  }
  return reasons.length === 0 ? { ok: true } : { ok: false, reasons };
}
