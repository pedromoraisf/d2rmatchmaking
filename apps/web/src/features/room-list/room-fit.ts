// The site's mirror of the API's `fitOf` (RLU-04, RLS-07). The stream carries room facts only, so the site applies the rule
// to each row and the active character. Both sides run `packages/contracts/fixtures/room-fit-cases.json`.
import type { CharacterView, RoomFit, RoomFitReason, RoomRow } from '@d2rmm/contracts';

export type RoomMode = 'pvp' | 'leveling';

/** The mode an activity belongs to (the API's `modeOfActivity`). */
export function modeOfActivity(activity: RoomRow['activity']): RoomMode {
  return activity === 'duel1v1' || activity === 'duel2v2' || activity === 'arena6' ? 'pvp' : 'leveling';
}

/** What a room asks of a character. */
export interface FitRoom {
  readonly mode: RoomMode;
  readonly difficulty: RoomRow['difficulty'];
  readonly ladder: RoomRow['ladder'];
  readonly core: RoomRow['core'];
  readonly era: RoomRow['era'];
}

/** What a character brings. */
export type FitCharacter = Pick<
  CharacterView,
  'level' | 'hardcore' | 'ladder' | 'era' | 'unlockedDifficulties'
>;

export type LevelFloors = Readonly<Record<RoomRow['difficulty'], number>>;

/** The level each difficulty needs in leveling; a feature may not import another, so the table is kept here and pinned to the fixture's. */
export const ROOM_LEVEL_FLOORS: LevelFloors = { normal: 10, nightmare: 40, hell: 70 };

export function fitOf(
  room: FitRoom,
  character: FitCharacter,
  floors: LevelFloors = ROOM_LEVEL_FLOORS,
): RoomFit {
  const reasons: RoomFitReason[] = [];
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

/** The fit of the active character to a row; `null` when the player has no character to compare. */
export function fitOfRow(row: RoomRow, character: CharacterView | null): RoomFit | null {
  if (character === null) {
    return null;
  }
  return fitOf({ ...row, mode: modeOfActivity(row.activity) }, character);
}

/** Whether a room takes a join now (FR-26): a free slot, any live stage in leveling, before `active` in PvP. */
export function acceptsJoin(row: RoomRow): boolean {
  if (row.stage === 'closed' || row.stage === 'expired' || row.members >= row.capacity) {
    return false;
  }
  return modeOfActivity(row.activity) === 'leveling' || row.stage !== 'active';
}
