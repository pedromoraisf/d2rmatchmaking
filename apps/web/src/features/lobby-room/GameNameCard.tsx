// The game name of the run in a framed card, with "No password" and a copy button (RSC-03, RSC-11). Copy keeps F1's
// behaviour: a status when it worked, and when the browser refuses the name is selected and an alert says Ctrl+C.
import { useRef, useState } from 'react';
import { Button, Panel, type ButtonVariant } from '@d2rmm/design-system';
import { useTranslation } from 'react-i18next';
import styles from './GameNameCard.module.css';

const GHOST: ButtonVariant = 'ghost';

export interface GameNameCardProps {
  gameName: string;
  /** The card's heading; defaults to the room screen's "Game name for this run". */
  heading?: string;
}

export function GameNameCard({ gameName, heading }: GameNameCardProps) {
  const { t } = useTranslation();
  const [copy, setCopy] = useState<'idle' | 'copied' | 'failed'>('idle');
  const nameRef = useRef<HTMLElement | null>(null);

  async function copyName() {
    try {
      await navigator.clipboard.writeText(gameName);
      setCopy('copied');
    } catch {
      // No Clipboard API or no permission: the name is selected, so the player can press Ctrl+C.
      const name = nameRef.current;
      if (name !== null) {
        const range = document.createRange();
        range.selectNodeContents(name);
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
      }
      setCopy('failed');
    }
  }

  return (
    <Panel heading={heading ?? t('room.gameNameCard')} headingLevel={3} className={styles['card']}>
      <p className={styles['row']}>
        <code className={styles['name']} ref={nameRef}>
          {gameName}
        </code>
        <span className={styles['nopass']}>{t('room.noPassword')}</span>
      </p>
      <div className={styles['actions']}>
        <Button variant={GHOST} onClick={() => void copyName()}>
          {t('room.copy')}
        </Button>
        {copy === 'copied' ? <span role="status">{t('room.copied')}</span> : null}
        {copy === 'failed' ? <span role="alert">{t('room.copyFailed')}</span> : null}
      </div>
    </Panel>
  );
}
