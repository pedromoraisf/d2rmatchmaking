import type { ReactNode } from 'react';
import { cx } from '../internal/cx.ts';
import styles from './PageShell.module.css';

export interface PageShellProps {
  /** The page's header: a `Header`. */
  header: ReactNode;
  /** The text of the skip link (already translated), e.g. "Skip to content". */
  skipLabel: string;
  /** The page's content, placed in the `main` landmark. */
  children: ReactNode;
  /** The page's footer (the non-affiliation notice, links). */
  footer?: ReactNode;
  /** The id of the main landmark, the skip link's target. */
  mainId?: string;
  /** Drops the main landmark's padding, for a page whose first block runs edge to edge (the landing's hero). */
  flush?: boolean;
  className?: string;
}

/** The page shell: a skip link, the header, the `main` landmark and the footer. Nothing scrolls sideways on a phone. */
export function PageShell({
  header,
  skipLabel,
  children,
  footer,
  mainId = 'main-content',
  flush = false,
  className,
}: PageShellProps) {
  return (
    <div className={cx(styles['shell'], className)}>
      <a
        href={`#${mainId}`}
        className={styles['skip']}
        onClick={(event) => {
          // Focus the main landmark without touching the URL: a router or a test frame must not see a hash change.
          const main = document.getElementById(mainId);
          if (main === null) return;
          event.preventDefault();
          main.focus();
        }}
      >
        {skipLabel}
      </a>
      {header}
      <main id={mainId} tabIndex={-1} className={cx(styles['main'], flush ? styles['flush'] : undefined)}>
        {children}
      </main>
      {footer === undefined ? null : <footer className={styles['footer']}>{footer}</footer>}
    </div>
  );
}
