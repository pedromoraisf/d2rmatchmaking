// The empty state of the list (RLU-05): the two calls are entry points that `open-rooms` and `quick-match` connect. Until they
// merge both are disabled and the reason is shown next to them, as text, so it is read without focusing a disabled button.
import { Button } from '@d2rmm/design-system';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import styles from './EmptyState.module.css';

const GHOST = 'ghost' as const;

export interface EmptyStateProps {
  /** Called by "Create a room" once `open-rooms` connects it; `undefined` keeps the button disabled with its reason. */
  onCreate?: () => void;
  /** Called by "Quick match" once `quick-match` connects it; `undefined` keeps the button disabled with its reason. */
  onQuickMatch?: (() => void) | undefined;
  /** Why "Quick match" is off while the feature is connected (already translated); without it the reason is "not available yet". */
  quickMatchReason?: string | undefined;
}

export function EmptyState({ onCreate, onQuickMatch, quickMatchReason }: EmptyStateProps) {
  const { t } = useTranslation();
  const reasonId = useId();
  const waiting = onCreate === undefined || onQuickMatch === undefined;
  return (
    <div className={styles['empty']}>
      <p className={styles['title']}>{t('roomList.empty.title')}</p>
      <p className={styles['body']}>{t('roomList.empty.body')}</p>
      <div className={styles['calls']}>
        <Button
          disabled={onCreate === undefined}
          aria-describedby={onCreate === undefined ? reasonId : undefined}
          onClick={onCreate}
        >
          {t('roomList.empty.create')}
        </Button>
        <Button
          variant={GHOST}
          disabled={onQuickMatch === undefined}
          aria-describedby={onQuickMatch === undefined ? reasonId : undefined}
          onClick={onQuickMatch}
        >
          {t('roomList.empty.quick')}
        </Button>
      </div>
      {waiting ? (
        <p id={reasonId} className={styles['reason']}>
          {quickMatchReason ?? t(onCreate === undefined ? 'roomList.empty.soon' : 'roomList.empty.soonQuick')}
        </p>
      ) : null}
    </div>
  );
}
