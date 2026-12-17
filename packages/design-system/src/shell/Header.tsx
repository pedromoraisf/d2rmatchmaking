import type { ReactNode } from 'react';
import { cx } from '../internal/cx.ts';
import styles from './Header.module.css';

export interface HeaderNavItem {
  key: string;
  /** The entry's text (already translated). */
  label: ReactNode;
  href: string;
  /** The page the player is on: marked with `aria-current="page"`. */
  current?: boolean;
}

export interface HeaderProps {
  /** The brand: the app passes the logo and the site name as a link home. */
  brand: ReactNode;
  /** Names the navigation landmark (already translated). */
  navLabel: string;
  /** The entries. The Open rooms entry is the app's to pass; Ranking joins it in F5. */
  nav: readonly HeaderNavItem[];
  /** The agent's status (a `StatusDot` with its text), or the sign-in control when signed out. */
  agentStatus?: ReactNode;
  /** The player's `ProfileChip`, or the sign-in button when signed out. */
  profile?: ReactNode;
  className?: string;
}

/** The page header: the brand, the navigation, the agent's status and the player's chip. It wraps on a phone. */
export function Header({ brand, navLabel, nav, agentStatus, profile, className }: HeaderProps) {
  return (
    <header className={cx(styles['header'], className)}>
      <div className={styles['brand']}>{brand}</div>
      <nav aria-label={navLabel} className={styles['nav']}>
        <ul className={styles['list']}>
          {nav.map((item) => (
            <li key={item.key}>
              <a
                href={item.href}
                aria-current={item.current === true ? 'page' : undefined}
                className={cx(styles['link'], item.current === true && styles['current'])}
              >
                {item.label}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <div className={styles['account']}>
        {agentStatus === undefined ? null : <div className={styles['status']}>{agentStatus}</div>}
        {profile === undefined ? null : <div className={styles['profile']}>{profile}</div>}
      </div>
    </header>
  );
}
