import type { RoomStage } from '../../../shared-kernel/index.ts';
import type { GameDifficulty } from './game-name.ts';
import type { LobbyRoom } from './lobby-room.ts';

/** The activities a list row names: the glossary's, in leveling and PvP (RLS-05). */
export const LISTED_ACTIVITIES = [
  'baal',
  'chaos',
  'cows',
  'tz',
  'heralds',
  'duel1v1',
  'duel2v2',
  'arena6',
] as const;
export type ListedActivity = (typeof LISTED_ACTIVITIES)[number];

const PVP_ACTIVITY_BY_CAPACITY: Readonly<Record<number, ListedActivity>> = {
  2: 'duel1v1',
  4: 'duel2v2',
  6: 'arena6',
};

/** Why a room that was listed is no longer (RLS-13). */
export type UnlistedReason = 'full' | 'closed' | 'expired';

/** The mode a listed activity belongs to. */
export function modeOfActivity(activity: ListedActivity): 'pvp' | 'leveling' {
  return activity === 'duel1v1' || activity === 'duel2v2' || activity === 'arena6' ? 'pvp' : 'leveling';
}

/**
 * The glossary activity of a room. A PvP room is stored with the activity `pvp` and the list derives its format from its
 * capacity (D-05); a leveling room's activity must be one of the glossary's. Null for anything else.
 */
export function activityOf(
  mode: 'pvp' | 'leveling',
  activity: string,
  capacity: number,
): ListedActivity | null {
  if (mode === 'pvp') {
    return Object.hasOwn(PVP_ACTIVITY_BY_CAPACITY, capacity)
      ? (PVP_ACTIVITY_BY_CAPACITY[capacity] ?? null)
      : null;
  }
  const found = LISTED_ACTIVITIES.find((candidate) => candidate === activity);
  return found !== undefined && modeOfActivity(found) === 'leveling' ? found : null;
}

/** What a join needs of a room: its mode, stage and the seats taken and held (FR-26). */
export interface JoinableFacts {
  readonly mode: 'pvp' | 'leveling';
  readonly stage: RoomStage;
  readonly members: number;
  readonly capacity: number;
}

/**
 * Whether the room accepts a join now: a free slot, in a leveling room at any live stage, in a PvP room only before it is
 * `active` (FR-26). A room that has ended accepts none.
 */
export function acceptsJoin(room: JoinableFacts): boolean {
  if (room.stage === 'closed' || room.stage === 'expired' || room.members >= room.capacity) {
    return false;
  }
  return room.mode === 'leveling' || room.stage !== 'active';
}

/** A listed room as the list shows it: facts and counts only, never a member or a name (RLS-10). */
export interface RoomListing {
  readonly id: string;
  readonly origin: 'platform';
  readonly region: 'americas' | 'europe' | 'asia';
  readonly gameName: string;
  readonly activity: ListedActivity;
  readonly difficulty: GameDifficulty;
  readonly ladder: 'ladder' | 'non-ladder';
  readonly core: 'softcore' | 'hardcore';
  readonly era: 'lod' | 'rotw' | 'classic';
  readonly stage: RoomStage;
  readonly members: number;
  readonly capacity: number;
}

/**
 * The row of a room, or null when it is not listed: it has no listing facts (RLS-01), it has ended, it has no free slot,
 * or its activity is not one the list names.
 */
export function listingOf(room: LobbyRoom): RoomListing | null {
  const facts = room.listing;
  if (facts === null || unlistedReason(room) !== null) {
    return null;
  }
  const activity = activityOf(room.mode, room.activity, facts.capacity);
  if (activity === null) {
    return null;
  }
  return {
    id: room.id,
    origin: 'platform',
    region: facts.region,
    gameName: room.gameName.value,
    activity,
    difficulty: room.difficulty,
    ladder: facts.ladder.endsWith('-ladder') ? 'ladder' : 'non-ladder',
    core: facts.ladder.startsWith('hc') ? 'hardcore' : 'softcore',
    era: facts.era,
    stage: room.stage,
    members: room.members.length,
    capacity: facts.capacity,
  };
}

/** Why the room is not listed although it has listing facts: it ended or it is full. Null while it is listed. */
export function unlistedReason(room: LobbyRoom): UnlistedReason | null {
  if (room.stage === 'closed' || room.stage === 'expired') {
    return room.stage;
  }
  const facts = room.listing;
  return facts !== null && room.members.length >= facts.capacity ? 'full' : null;
}
