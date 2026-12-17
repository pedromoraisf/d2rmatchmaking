// What the room list's filters say to a quick match (QMT-01): the activity filter gives the mode and the leveling activity, the
// difficulty filter gives the difficulty, and an open ("all") filter is left for the short step to ask (★2).
import type { RoomActivity } from '@d2rmm/contracts';
import type { QuickMatchActivity, QuickMatchFilters } from './quick-match-request.ts';
import type { QueueDifficulty } from '../../shared/entry-reason.ts';

/** The list's filters as the screen holds them: the two a quick match reads. */
export interface ListFilters {
  readonly activity: RoomActivity | 'all';
  readonly difficulty: QueueDifficulty | 'all';
}

/** Every PvP activity of the list is the PvP quick match: its format is one of the short step's questions. */
function quickActivityOf(activity: RoomActivity | 'all'): QuickMatchActivity | null {
  switch (activity) {
    case 'all':
      return null;
    case 'duel1v1':
    case 'duel2v2':
    case 'arena6':
      return 'pvp';
    default:
      return activity;
  }
}

export function quickMatchFilters(filters: ListFilters): QuickMatchFilters {
  return {
    activity: quickActivityOf(filters.activity),
    difficulty: filters.difficulty === 'all' ? null : filters.difficulty,
  };
}
