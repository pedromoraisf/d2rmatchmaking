// The list of open rooms as the stream builds it (RLU-06, RLU-03, RLU-04). Pure: the screen owns the state and this computes
// the next one. The list comes from the stream only, so a read cannot undo an event.
import type { CharacterView, RoomRow, SiteStreamEvent } from '@d2rmm/contracts';
import { acceptsJoin, fitOfRow } from './room-fit.ts';

export interface RoomListState {
  /** `null` until the first snapshot: the screen has nothing to show yet. */
  readonly seq: number | null;
  readonly rooms: readonly RoomRow[];
}

export const EMPTY_ROOM_LIST: RoomListState = { seq: null, rooms: [] };

/** A reconnect takes a new snapshot, so the list is dropped when the stream closes (RLU-06). */
export function resetRoomList(): RoomListState {
  return EMPTY_ROOM_LIST;
}

/**
 * Applies one stream event. A snapshot replaces the list; a `rooms.changed` applies only when its `seq` is higher than the
 * one held (RLS-14); an `added` row replaces the row with its id (an upsert); a `changed` or `removed` id not held is ignored.
 */
export function applyRoomListEvent(state: RoomListState, event: SiteStreamEvent): RoomListState {
  if (event.type === 'rooms.snapshot') {
    return { seq: event.data.seq, rooms: event.data.rooms };
  }
  if (event.type !== 'rooms.changed' || state.seq === null || event.data.seq <= state.seq) {
    return state;
  }
  const { added, changed, removed } = event.data;
  const gone = new Set(removed.map((removal) => removal.id));
  const changes = new Map(changed.map((change) => [change.id, change]));
  const upserts = new Map(added.map((row) => [row.id, row]));
  const kept = state.rooms
    .filter((row) => !gone.has(row.id))
    .map((row) => {
      const upsert = upserts.get(row.id);
      if (upsert !== undefined) {
        upserts.delete(row.id);
        return upsert;
      }
      const change = changes.get(row.id);
      return change === undefined ? row : { ...row, members: change.members, stage: change.stage };
    });
  const appended = [...upserts.values()].filter((row) => !gone.has(row.id));
  return { seq: event.data.seq, rooms: [...kept, ...appended] };
}

export interface RoomFilters {
  readonly origin: RoomRow['origin'] | 'all';
  readonly activity: RoomRow['activity'] | 'all';
  readonly difficulty: RoomRow['difficulty'] | 'all';
  /** `ladder` and `core` together: the four pools the player picks from. */
  readonly ladder: RoomRow['ladder'] | 'all';
  readonly core: RoomRow['core'] | 'all';
  readonly freeSlot: boolean;
  readonly joinable: boolean;
}

export const NO_FILTERS: RoomFilters = {
  origin: 'all',
  activity: 'all',
  difficulty: 'all',
  ladder: 'all',
  core: 'all',
  freeSlot: false,
  joinable: false,
};

/** A room as the screen shows it: the row, whether it takes a join now and the fit of the active character. */
export interface RoomEntry {
  readonly row: RoomRow;
  readonly acceptsJoin: boolean;
  /** `null` when the player has no active character to compare. */
  readonly fit: ReturnType<typeof fitOfRow>;
}

export function entriesOf(rooms: readonly RoomRow[], character: CharacterView | null): RoomEntry[] {
  return rooms.map((row) => ({ row, acceptsJoin: acceptsJoin(row), fit: fitOfRow(row, character) }));
}

/** The entries that match every filter (RLU-03). "Only rooms my character can join" needs a character that fits. */
export function filterEntries(entries: readonly RoomEntry[], filters: RoomFilters): RoomEntry[] {
  return entries.filter(({ row, acceptsJoin: joins, fit }) => {
    const matches =
      (filters.origin === 'all' || row.origin === filters.origin) &&
      (filters.activity === 'all' || row.activity === filters.activity) &&
      (filters.difficulty === 'all' || row.difficulty === filters.difficulty) &&
      (filters.ladder === 'all' || row.ladder === filters.ladder) &&
      (filters.core === 'all' || row.core === filters.core);
    if (!matches) return false;
    if (filters.freeSlot && !joins) return false;
    return !filters.joinable || (joins && fit !== null && fit.ok);
  });
}
