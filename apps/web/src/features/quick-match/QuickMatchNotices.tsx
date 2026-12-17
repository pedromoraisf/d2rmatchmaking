// The short notices a quick match leaves on the list (QMT-05, QMT-07): why a search ended without the player asking, and how a
// ready check ended without a room. Each is one line the player can dismiss; a new search or a new check replaces it.
import { Button } from '@d2rmm/design-system';
import type { QueueLeaveReason, ReadyCheckOutcome } from '@d2rmm/contracts';
import { useTranslation } from 'react-i18next';
import { endedNoticeKey } from './ended-notice.ts';
import { readyCheckNotice, readyCheckNoticeKey } from './ready-check-outcome.ts';
import styles from './QuickMatchNotices.module.css';

const GHOST = 'ghost' as const;

export interface QuickMatchNoticesProps {
  /** Why the last ticket left the queue, or null (a match, or nothing yet). */
  readonly queueEnded: QueueLeaveReason | null;
  /** The page asked for that leave itself (the player pressed "Leave queue"). */
  readonly leaveAsked: boolean;
  /** How the last ready check ended, with whether the player had accepted by then, or null. */
  readonly readyOutcome: { readonly outcome: ReadyCheckOutcome; readonly acceptedByYou: boolean } | null;
  /** The player pressed Decline on this site. */
  readonly declinedHere: boolean;
  readonly onDismissQueue: () => void;
  readonly onDismissReady: () => void;
}

export function QuickMatchNotices(props: QuickMatchNoticesProps) {
  const { queueEnded, leaveAsked, readyOutcome, declinedHere, onDismissQueue, onDismissReady } = props;
  const { t } = useTranslation();
  const queueKey = queueEnded === null ? null : endedNoticeKey(queueEnded, leaveAsked);
  const readyNotice = readyOutcome === null ? null : readyCheckNotice({ ...readyOutcome, declinedHere });
  if (queueKey === null && readyNotice === null) {
    return null;
  }
  return (
    <div className={styles['notices']}>
      {queueKey === null ? null : (
        <p role="status" className={styles['notice']}>
          <span>{t(queueKey)}</span>
          <Button variant={GHOST} onClick={onDismissQueue}>
            {t('quickMatch.dismiss')}
          </Button>
        </p>
      )}
      {readyNotice === null ? null : (
        <p role="status" className={styles['notice']}>
          <span>{t(readyCheckNoticeKey(readyNotice))}</span>
          <Button variant={GHOST} onClick={onDismissReady}>
            {t('quickMatch.dismiss')}
          </Button>
        </p>
      )}
    </div>
  );
}
