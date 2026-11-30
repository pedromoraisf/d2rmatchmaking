// The "searching" banner on the room list (QMT-04): what is searched, the time waited, the PvP band, the players in the same
// pool and "Leave queue". The player keeps filtering and joining rooms while it shows. The clock ticks every second, so the wait
// on screen never lags the stream by more than one tick. Leaving the queue reports through `onLeft`; the ticket's end by any
// other reason arrives from the stream, not from here (QMT-05).
import { useEffect, useId, useState } from 'react';
import { Button, Panel, Tag } from '@d2rmm/design-system';
import type { QueueTicketView } from '@d2rmm/contracts';
import { useTranslation } from 'react-i18next';
import type { ApiClient } from '../../shared/api-client.ts';
import { difficultyKey } from '../../shared/labels.ts';
import { tracedAction } from '../../shared/telemetry.ts';
import { activityKey, formatKey, rulesKey } from '../../shared/queue-labels.ts';
import styles from './SearchingBanner.module.css';
import { formatWait } from './format-wait.ts';

const GHOST = 'ghost' as const;

export function SearchingBanner({
  ticket,
  client,
  onLeaving,
  onLeft,
}: {
  readonly ticket: QueueTicketView;
  readonly client: ApiClient;
  /** Called when the player asks to leave, before the answer: the stream's `left` that follows is the player's own (QMT-05). */
  readonly onLeaving?: () => void;
  /** Called after the ticket has left the queue on the player's request. */
  readonly onLeft: () => void;
}) {
  const { t } = useTranslation();
  const titleId = useId();
  const [now, setNow] = useState(() => Date.now());
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const clock = setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => {
      clearInterval(clock);
    };
  }, []);

  async function leave() {
    setSending(true);
    setFailed(false);
    onLeaving?.();
    const left = await tracedAction('site.quick-match.leave', () => client.leaveQueue(ticket.id));
    setSending(false);
    setFailed(!left.ok);
    if (left.ok) {
      onLeft();
    }
  }

  const { options } = ticket;
  const waited = formatWait((now - Date.parse(ticket.joinedAt)) / 1000);
  return (
    <Panel aria-labelledby={titleId} className={styles['banner']}>
      <div className={styles['body']}>
        <div className={styles['what']}>
          <p id={titleId} className={styles['title']}>
            {t('queue.searching.heading')}
          </p>
          <div className={styles['tags']}>
            {options.mode === 'pvp' ? (
              <>
                <Tag>{t('quickMatch.pvp')}</Tag>
                <Tag>{t(formatKey(options.format))}</Tag>
                <Tag>{t(rulesKey(options.rules))}</Tag>
              </>
            ) : (
              <Tag>{t(activityKey(options.activity))}</Tag>
            )}
            <Tag>{t(difficultyKey(options.difficulty))}</Tag>
            {ticket.band === null ? null : (
              <Tag>{t('queue.searching.band', { low: ticket.band.low, high: ticket.band.high })}</Tag>
            )}
            <Tag>{t('queue.searching.pool', { players: ticket.poolSize })}</Tag>
          </div>
        </div>
        <p className={styles['clock']}>{t('queue.searching.waited', { time: waited })}</p>
        <Button variant={GHOST} loading={sending} onClick={() => void leave()}>
          {t('queue.searching.leave')}
        </Button>
      </div>
      {failed ? (
        <p role="alert" className={styles['note']}>
          {t('queue.searching.leaveFailed')}
        </p>
      ) : null}
    </Panel>
  );
}
