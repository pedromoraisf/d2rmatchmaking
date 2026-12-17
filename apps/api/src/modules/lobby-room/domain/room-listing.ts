import type { RoomStage } from '../../../shared-kernel/index.ts';
import type { GameDifficulty } from './game-name.ts';
import type { FitRoom } from './room-fit.ts';
import type { RoomTag } from './room-tags.ts';

/** Where a room is and who it is for: the facts the room list needs (RLS-01). Absent on a room opened before they were kept. */
export interface RoomListingFacts {
  readonly region: 'americas' | 'europe' | 'asia';
  readonly ladder: 'sc-ladder' | 'sc-nonladder' | 'hc-ladder' | 'hc-nonladder';
  readonly era: 'lod' | 'rotw' | 'classic';
  /** How many members the room holds: 2, 4 or 6 in PvP by format, 8 in leveling. */
  readonly capacity: number;
}

/** What a room says about itself to the list: the fields of `LobbyRoom` the row is built from. */
export interface ListableRoom {
  readonly id: string;
  readonly mode: 'pvp' | 'leveling';
  readonly activity: string;
  readonly difficulty: GameDifficulty;
  readonly stage: RoomStage;
  readonly gameName: { readonly value: string };
  readonly members: readonly unknown[];
  readonly listing: RoomListingFacts | null;
  readonly tags: readonly RoomTag[];
}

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

/** How many members a room opened from the list holds: 8 in leveling, 2, 4 or 6 in PvP by format (OPR-01). */
export function capacityOf(activity: ListedActivity): number {
  switch (activity) {
    case 'duel1v1':
      return 2;
    case 'duel2v2':
      return 4;
    case 'arena6':
      return 6;
    case 'baal':
    case 'chaos':
    case 'cows':
    case 'tz':
    case 'heralds':
      return 8;
  }
}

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
  /** The host's predefined tags (OPR-02); empty for a match's room. */
  readonly tags: RoomTag[];
}

/** What a stored room says about itself: enough to build its row without loading its members. */
export interface ListableRecord {
  readonly id: string;
  readonly mode: 'pvp' | 'leveling';
  readonly activity: string;
  readonly difficulty: GameDifficulty;
  readonly stage: RoomStage;
  readonly gameName: string;
  /** The members still in the room. */
  readonly members: number;
  readonly facts: RoomListingFacts | null;
  readonly tags: readonly RoomTag[];
}

/**
 * The row of a stored room, or null when it is not listed: it has no listing facts (RLS-01), it has ended, it has no
 * free slot, or its activity is not one the list names.
 */
export function listingOfRecord(record: ListableRecord): RoomListing | null {
  const facts = record.facts;
  if (facts === null || unlistedReasonOf(record) !== null) {
    return null;
  }
  const activity = activityOf(record.mode, record.activity, facts.capacity);
  if (activity === null) {
    return null;
  }
  return {
    id: record.id,
    origin: 'platform',
    region: facts.region,
    gameName: record.gameName,
    activity,
    difficulty: record.difficulty,
    ladder: facts.ladder.endsWith('-ladder') ? 'ladder' : 'non-ladder',
    core: facts.ladder.startsWith('hc') ? 'hardcore' : 'softcore',
    era: facts.era,
    stage: record.stage,
    members: record.members,
    capacity: facts.capacity,
    tags: [...record.tags],
  };
}

function recordOf(room: ListableRoom): ListableRecord {
  return {
    id: room.id,
    mode: room.mode,
    activity: room.activity,
    difficulty: room.difficulty,
    stage: room.stage,
    gameName: room.gameName.value,
    members: room.members.length,
    facts: room.listing,
    tags: room.tags,
  };
}

/** The row of a room, or null when it is not listed (see `listingOfRecord`). */
export function listingOf(room: ListableRoom): RoomListing | null {
  return listingOfRecord(recordOf(room));
}

function unlistedReasonOf(record: ListableRecord): UnlistedReason | null {
  if (record.stage === 'closed' || record.stage === 'expired') {
    return record.stage;
  }
  return record.facts !== null && record.members >= record.facts.capacity ? 'full' : null;
}

/** Why the room is not listed although it has listing facts: it ended or it is full. Null while it is listed. */
export function unlistedReason(room: ListableRoom): UnlistedReason | null {
  return unlistedReasonOf(recordOf(room));
}

/** The row as the wire carries it: the listing without its region, which the answer and the stream name once (RLS-10). */
export type RoomRowFacts = Omit<RoomListing, 'region'>;

/** A listing as a row: facts and counts only. Copies field by field so nothing added to the listing reaches the wire. */
export function rowOf(listing: RoomListing): RoomRowFacts {
  return {
    id: listing.id,
    origin: listing.origin,
    gameName: listing.gameName,
    activity: listing.activity,
    difficulty: listing.difficulty,
    ladder: listing.ladder,
    core: listing.core,
    era: listing.era,
    stage: listing.stage,
    members: listing.members,
    capacity: listing.capacity,
    tags: [...listing.tags],
  };
}

/** What a request may filter by (RLS-05); a field left out filters nothing. */
export interface RoomFilters {
  readonly origin?: 'platform' | 'spotted';
  readonly activity?: ListedActivity;
  readonly difficulty?: GameDifficulty;
  readonly ladder?: 'ladder' | 'non-ladder';
  readonly core?: 'softcore' | 'hardcore';
}

/** Whether the row matches every filter given (RLS-05). In F3 every row is `platform`, so `spotted` matches none (RLS-09). */
export function matchesFilters(listing: RoomListing, filters: RoomFilters): boolean {
  return (
    (filters.origin === undefined || listing.origin === filters.origin) &&
    (filters.activity === undefined || listing.activity === filters.activity) &&
    (filters.difficulty === undefined || listing.difficulty === filters.difficulty) &&
    (filters.ladder === undefined || listing.ladder === filters.ladder) &&
    (filters.core === undefined || listing.core === filters.core)
  );
}

/** Whether a listed room takes a join now (RLS-06), from its row. */
export function listingAcceptsJoin(listing: RoomListing): boolean {
  return acceptsJoin({
    mode: modeOfActivity(listing.activity),
    stage: listing.stage,
    members: listing.members,
    capacity: listing.capacity,
  });
}

/** What a room asks of a character, for `fitOf`: its mode and difficulty and the ladder, core and era of its facts. */
export function fitRoomOf(room: {
  readonly mode: 'pvp' | 'leveling';
  readonly difficulty: GameDifficulty;
  readonly listing: RoomListingFacts;
}): FitRoom {
  return {
    mode: room.mode,
    difficulty: room.difficulty,
    ladder: room.listing.ladder.endsWith('-ladder') ? 'ladder' : 'non-ladder',
    core: room.listing.ladder.startsWith('hc') ? 'hardcore' : 'softcore',
    era: room.listing.era,
  };
}
