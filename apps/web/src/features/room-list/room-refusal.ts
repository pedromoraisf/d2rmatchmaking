// What the player reads when a create or a join is refused (OPR-03, OPR-04, OPR-07, OPR-08): one message per code of the API's
// refusal, and, for `not-fit`, the reasons of the fit the list already words (RLS-07). Pure, so the table can be pinned to the
// contract's list of codes.
import type { RoomRefusal } from '@d2rmm/contracts';

/** The translation key of a refusal's own message. */
export const refusalKey = (error: RoomRefusal['error']): string => `roomEntry.refusals.${error}`;

/**
 * The keys to show for a refusal: the fit reasons when there are any (`not-fit` names every reason that applies), else the
 * code's own message.
 */
export function refusalKeys(refusal: RoomRefusal): string[] {
  const reasons = refusal.reasons;
  if (refusal.error === 'not-fit' && reasons !== undefined && reasons.length > 0) {
    return reasons.map((reason) => `roomList.reasons.${reason}`);
  }
  return [refusalKey(refusal.error)];
}
