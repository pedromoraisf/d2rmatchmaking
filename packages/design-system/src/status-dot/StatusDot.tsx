import type { HTMLAttributes } from 'react';
import { cx } from '../internal/cx.ts';
import styles from './StatusDot.module.css';

export type Status = 'online' | 'attention' | 'error' | 'offline';

export interface StatusDotProps extends Omit<HTMLAttributes<HTMLSpanElement>, 'role' | 'aria-label'> {
  status: Status;
  /** The text alternative (already translated): a status is never conveyed by colour alone. */
  label: string;
}

/**
 * A status mark. The colour comes with a shape (online: disc, attention: diamond, error: square, offline: ring) and a
 * text alternative, so it still reads without colour.
 */
export function StatusDot({ status, label, className, ...rest }: StatusDotProps) {
  return (
    <span {...rest} role="img" aria-label={label} className={cx(styles['dot'], styles[status], className)} />
  );
}
