import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cx } from '../internal/cx.ts';
import styles from './Chip.module.css';

export interface ChipProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type' | 'aria-pressed'> {
  /** A filter chip is a toggle: `selected` sets `aria-pressed`. Leave it out for a chip that is a plain button. */
  selected?: boolean;
  /** A count shown after the label (already formatted by the app). */
  count?: ReactNode;
}

/** A filter chip. Its text is `children`: the app passes the translated label. */
export function Chip({ selected, count, className, children, ...rest }: ChipProps) {
  return (
    <button
      {...rest}
      type="button"
      aria-pressed={selected}
      className={cx(styles['chip'], selected === true && styles['selected'], className)}
    >
      <span className={styles['label']}>{children}</span>
      {count === undefined ? null : <span className={styles['count']}>{count}</span>}
    </button>
  );
}
