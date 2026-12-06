// Why a row's "Join" is off before any request (OPW-03): the room does not take a join, the account cannot enter one (OPR-03,
// OPR-04), or the active character does not fit (OPR-07, RLS-07). The first group that applies is shown; the API stays the
// authority and its refusal after a click is shown too (OPW-03).
import { modeOfActivity } from './room-fit.ts';
import type { RoomEntry } from './room-list-state.ts';
import type { CharacterView } from '@d2rmm/contracts';

const key = (name: string): string => `roomEntry.join.reasons.${name}`;

/** The translation keys of every reason "Join" is off, or an empty list when the row can be joined. */
export function joinBlockKeys(
  entry: RoomEntry,
  account: {
    readonly character: CharacterView | null;
    readonly agentOnline: boolean;
    readonly inRoom: boolean;
  },
): string[] {
  const { row, acceptsJoin, fit } = entry;
  if (!acceptsJoin) {
    if (row.members >= row.capacity) {
      return [key('full')];
    }
    return [
      key(modeOfActivity(row.activity) === 'pvp' && row.stage === 'active' ? 'started' : 'notJoinable'),
    ];
  }
  if (account.character === null) {
    return [key('noCharacter')];
  }
  if (account.inRoom) {
    return [key('inRoom')];
  }
  if (!account.agentOnline) {
    return [key('agentOffline')];
  }
  if (fit !== null && !fit.ok) {
    return fit.reasons.map((reason) => key(reason));
  }
  return [];
}
