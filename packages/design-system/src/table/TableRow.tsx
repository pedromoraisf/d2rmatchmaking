import type { HTMLAttributes } from 'react';
import { cx } from '../internal/cx.ts';
import styles from './TableRow.module.css';

export interface TableRowProps extends HTMLAttributes<HTMLTableRowElement> {
  /** The row the player is on or has chosen. */
  current?: boolean;
}

/** A table row. It is not interactive itself: an action in a cell is a `Button`. */
export function TableRow({ current = false, className, children, ...rest }: TableRowProps) {
  return (
    <tr
      {...rest}
      aria-current={current || undefined}
      className={cx(styles['row'], current && styles['current'], className)}
    >
      {children}
    </tr>
  );
}
