import type { HTMLAttributes, ReactNode } from 'react';
import { cx } from '../internal/cx.ts';
import styles from './Panel.module.css';

export interface PanelProps extends Omit<HTMLAttributes<HTMLElement>, 'title'> {
  /** The panel's heading (already translated). Without it the panel is a plain framed box. */
  heading?: ReactNode;
  /** The heading level, so the page's outline stays right. */
  headingLevel?: 2 | 3 | 4;
}

/** A framed panel: the surface that holds a room, a filter group or a form. */
export function Panel({ heading, headingLevel = 2, className, children, ...rest }: PanelProps) {
  const Heading = `h${headingLevel}` as const;
  return (
    <section {...rest} className={cx(styles['panel'], className)}>
      {heading === undefined ? null : <Heading className={styles['heading']}>{heading}</Heading>}
      {children}
    </section>
  );
}
