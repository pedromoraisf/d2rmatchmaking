// The ready check (RDY-08, canvas artboard 04): a modal over the blurred screen with the countdown ring, the members by position
// and class mark, Accept and Decline. It exists only for quick match (QMT-06). Accept takes the focus when the check opens and
// Enter accepts; Escape does nothing, so a stray key never declines (RDY-08). Declining has no penalty; not answering gives a
// 5-minute wait.
import { useMemo, useState, type CSSProperties } from 'react';
import { Button, Dialog } from '@d2rmm/design-system';
import type { ReadyCheckView } from '@d2rmm/contracts';
import { Trans, useTranslation } from 'react-i18next';
import type { ApiClient } from '../../shared/api-client.ts';
import { classKey, classMark, difficultyKey } from '../../shared/labels.ts';
import styles from './ReadyCheckOverlay.module.css';
import { useClock } from './use-clock.ts';

/** The time members have to answer (RDY-01): the ring starts full at this many seconds. */
export const READY_CHECK_SECONDS = 60;

/** The keyboard shortcut the agent registers (RDY-07); it is fixed in F1 (the spec's decisions). */
export const AGENT_HOTKEY = 'Ctrl+Shift+A';

const ACCEPT = 'accept' as const;
const GHOST = 'ghost' as const;

/** Whole seconds left before the deadline, never negative. */
export function secondsUntil(deadline: string, now: number): number {
  return Math.max(0, Math.ceil((Date.parse(deadline) - now) / 1000));
}

/** Nothing: a ready check is answered, never dismissed (RDY-08). */
const keepOpen = () => undefined;

export function ReadyCheckOverlay({
  readyCheck,
  client,
  onDeclined,
}: {
  readonly readyCheck: ReadyCheckView;
  readonly client: ApiClient;
  /** Called when the player pressed Decline and the API took it, so the notice that follows can say "you declined". */
  readonly onDeclined?: () => void;
}) {
  const { t } = useTranslation();
  const clock = useClock(250);
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);

  // The countdown runs on the server's clock (RDY-11): the offset is read when this view arrives, so a browser clock that
  // is wrong by hours still counts the minute the server gave.
  const offset = useMemo(() => Date.parse(readyCheck.now) - Date.now(), [readyCheck]);
  const left = secondsUntil(readyCheck.deadline, clock + offset);
  const me = readyCheck.members.find((member) => member.you);
  const answered = me?.accepted === true;

  async function answer(kind: 'accept' | 'decline') {
    setSending(true);
    setFailed(false);
    const result =
      kind === 'accept'
        ? await client.acceptReadyCheck(readyCheck.id)
        : await client.declineReadyCheck(readyCheck.id);
    setSending(false);
    if (!result.ok) {
      setFailed(true);
    } else if (kind === 'decline') {
      onDeclined?.();
    }
  }

  const accept = () => answer('accept');
  const decline = () => answer('decline');

  // The ring's fill is the share of the minute left; the stylesheet reads it as the custom property `--p`.
  const ring = { '--p': Math.max(0, (left / READY_CHECK_SECONDS) * 100) } as CSSProperties;

  return (
    <Dialog
      open
      onClose={keepOpen}
      title={t('readyCheck.heading')}
      className={styles['overlay'] ?? ''}
      footer={
        <>
          <Button variant={ACCEPT} onClick={() => void accept()} disabled={sending || answered}>
            {t('readyCheck.accept')}
          </Button>
          <Button variant={GHOST} onClick={() => void decline()} disabled={sending || answered}>
            {t('readyCheck.decline')}
          </Button>
        </>
      }
    >
      <div className={styles['body']}>
        <p className={styles['sub']}>
          {t('readyCheck.subtitle', { difficulty: t(difficultyKey(readyCheck.difficulty)) })}
        </p>
        <div className={styles['ring']} style={ring}>
          <span className={styles['count']} aria-hidden="true">
            {left}
          </span>
          <span className="sr-only">{t('readyCheck.secondsLeft', { seconds: left })}</span>
        </div>
        <ul className={styles['members']} aria-label={t('readyCheck.membersLabel')}>
          {readyCheck.members.map((member) => {
            const cls = t(classKey(member.class));
            return (
              <li
                key={member.position}
                className={styles['member']}
                data-accepted={member.accepted ? 'true' : 'false'}
                aria-label={t('readyCheck.memberLabel', {
                  position: member.position,
                  characterClass: cls,
                  level: member.level,
                })}
              >
                <span className={styles['mark']} aria-hidden="true">
                  {classMark(member.class)}
                </span>
                <span className={styles['who']} aria-hidden="true">
                  <span>{cls}</span>
                  <span className={styles['state']}>
                    {t(member.accepted ? 'readyCheck.accepted' : 'readyCheck.waiting')}
                  </span>
                </span>
                {member.you ? <span className={styles['you']}>{t('readyCheck.you')}</span> : null}
              </li>
            );
          })}
        </ul>
        {failed ? (
          <p role="alert" className={styles['note']}>
            {t('readyCheck.answerFailed')}
          </p>
        ) : null}
        <p className={styles['note']}>
          <Trans
            i18nKey="readyCheck.hotkeyHint"
            values={{ hotkey: AGENT_HOTKEY }}
            components={{ kbd: <kbd className={styles['key']} /> }}
          />
        </p>
        <p className={styles['note']}>{t('readyCheck.penaltyNotice')}</p>
      </div>
    </Dialog>
  );
}
