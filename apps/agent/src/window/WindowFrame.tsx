// The one layout of the lean window (AGW-01, artboard 08b): the mascot in the middle, one status line, one line of
// text, one link out and a footer with Settings, Terms and the version. It draws what it is given; no rule lives here.
import { Button, StatusDot, type ButtonVariant, type Status } from '@d2rmm/design-system';
import type { ReactNode } from 'react';
import type { Translate } from '../shared/labels.ts';
import primary from './assets/d2rmm-mascot-primary.svg';
import rage from './assets/d2rmm-mascot-rage.svg';
import wink from './assets/d2rmm-mascot-wink.svg';
import type { OpenSite, SiteTarget } from './siteTargets.ts';
import styles from './WindowFrame.module.css';

export type Mascot = 'primary' | 'wink' | 'rage';
const GHOST: ButtonVariant = 'ghost';
const SETTINGS: SiteTarget = 'settings';
const TERMS: SiteTarget = 'terms';
const MASCOTS: Record<Mascot, string> = { primary, wink, rage };

export interface WindowFrameProps {
  mascot: Mascot;
  // A dimmed mascot says the agent cannot do its job right now (needs attention).
  dimmed?: boolean;
  // The status line: the mark has its own text alternative, and the words are always shown (NFR-13).
  status: { dot: Status; text: string };
  // The mark's text alternative (already translated), apart from the visible words.
  statusLabel: string;
  // What sits under the mascot, above the link: the line of text and anything state-specific.
  children: ReactNode;
  // The diagnostics panel, only in the builds that have it (AGW-13): the mascot shrinks while it is shown.
  panel?: ReactNode;
  // A smaller mascot, for a state that has more to say (the pairing code).
  compact?: boolean;
  // The one link out, as a button the player presses.
  cta?: ReactNode;
  footer: ReactNode;
}

export function WindowFrame({
  mascot,
  dimmed = false,
  status,
  statusLabel,
  children,
  panel,
  compact = false,
  cta,
  footer,
}: WindowFrameProps) {
  return (
    <div className={styles['frame']}>
      <main className={styles['main']}>
        <img
          className={[
            styles['mascot'],
            dimmed ? styles['dimmed'] : '',
            panel === undefined && !compact ? '' : styles['compact'],
          ].join(' ')}
          src={MASCOTS[mascot]}
          alt=""
        />
        <p className={styles['status']} role="status">
          <StatusDot status={status.dot} label={statusLabel} />
          {status.text}
        </p>
        {children}
        {panel}
      </main>
      {cta === undefined ? null : <div className={styles['actions']}>{cta}</div>}
      {footer}
    </div>
  );
}

interface WindowFooterProps {
  version: string;
  translate: Translate;
  onOpen: OpenSite;
}

// Settings and Terms open the site (AGW-10); the version is the agent's own.
export function WindowFooter({ version, translate, onOpen }: WindowFooterProps) {
  const label = translate('window.footer.label');
  const settings = translate('window.footer.settings');
  const terms = translate('window.footer.terms');
  const versionText = translate('window.footer.version', { version });
  return (
    <footer className={styles['footer']}>
      <nav className={styles['footerLinks']} aria-label={label}>
        <Button variant={GHOST} onClick={() => onOpen(SETTINGS)}>
          {settings}
        </Button>
        <Button variant={GHOST} onClick={() => onOpen(TERMS)}>
          {terms}
        </Button>
      </nav>
      <span>{versionText}</span>
    </footer>
  );
}

export { styles as frameStyles };
