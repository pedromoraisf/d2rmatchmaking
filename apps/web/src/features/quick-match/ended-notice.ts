// Why the search ended, for the one short notice the list shows (QMT-05). The stream answers `left-by-player` both when the
// player pressed "Leave queue" and when joining or creating a room removed the ticket (INV-04), so the site tells them apart by
// what it knows: it asked for the leave itself, or it did not.
import type { QueueLeaveReason } from '@d2rmm/contracts';

/** The translation key of the notice, or null when the ending is not news to the player (their own leave, a match). */
export function endedNoticeKey(reason: QueueLeaveReason, askedHere: boolean): string | null {
  switch (reason) {
    case 'matched':
      return null;
    case 'left-by-player':
      return askedHere ? null : 'quickMatch.ended.joined-room';
    case 'agent-offline':
    case 'agent-revoked':
    case 'site-closed':
      return `queue.left.${reason}`;
  }
}
