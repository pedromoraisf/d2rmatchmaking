// The notice a ready check leaves when it ends without a room (QMT-07, FR-13, RDY-04, RDY-05). The stream's `ready_check.resolved`
// carries the outcome only, so the site adds what it knows: whether the player had accepted when the check ended and whether the
// player pressed Decline here. An accepted check shows no notice: the room screen is the answer.
import type { ReadyCheckOutcome } from '@d2rmm/contracts';

export type ReadyCheckNotice =
  'declined-by-you' | 'declined-by-other' | 'timed-out-accepted' | 'timed-out-you';

export function readyCheckNotice(input: {
  readonly outcome: ReadyCheckOutcome;
  /** The player had accepted in the last view of the check. */
  readonly acceptedByYou: boolean;
  /** The player pressed Decline on this site. */
  readonly declinedHere: boolean;
}): ReadyCheckNotice | null {
  switch (input.outcome) {
    case 'accepted':
      return null;
    case 'declined':
      return input.declinedHere ? 'declined-by-you' : 'declined-by-other';
    case 'timed-out':
      return input.acceptedByYou ? 'timed-out-accepted' : 'timed-out-you';
  }
}

/** The translation key of a notice. */
export const readyCheckNoticeKey = (notice: ReadyCheckNotice): string => `quickMatch.outcome.${notice}`;
