import type { CSSProperties, HTMLAttributes } from 'react';
import { cx } from '../internal/cx.ts';
import styles from './Progress.module.css';

export interface ProgressProps extends Omit<HTMLAttributes<HTMLDivElement>, 'role' | 'aria-label'> {
  /** What is progressing (already translated). */
  label: string;
  /** The current value; leave it out while the amount is unknown (indeterminate). */
  value?: number | undefined;
  max?: number;
  /** The value in words for assistive technology (already translated), e.g. "3 of 4 players". */
  valueText?: string | undefined;
}

/** A progress bar (the ready-check countdown, a run's progress). */
export function Progress({ label, value, max = 100, valueText, className, style, ...rest }: ProgressProps) {
  const known = value !== undefined;
  const percent = known ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  return (
    <div
      {...rest}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={known ? value : undefined}
      aria-valuetext={valueText}
      className={cx(styles['track'], !known && styles['indeterminate'], className)}
      style={{ ...style, '--progress': `${percent}%` } as CSSProperties}
    >
      <div className={styles['bar']} />
    </div>
  );
}
