import { useId, type ReactNode, type SelectHTMLAttributes } from 'react';
import { cx } from '../internal/cx.ts';
import styles from './Select.module.css';

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  /** The visible label (already translated). */
  label: ReactNode;
  /** An error message (already translated); it marks the select invalid and is read with it. */
  error?: ReactNode;
}

/** A native `select` with the system's look. The options are `<option>` children passed by the app. */
export function Select({ label, error, id, className, children, ...rest }: SelectProps) {
  const generated = useId();
  const selectId = id ?? generated;
  const errorId = `${selectId}-error`;
  const invalid = error !== undefined && error !== null && error !== false;
  return (
    <div className={cx(styles['field'], className)}>
      <label htmlFor={selectId} className={styles['label']}>
        {label}
      </label>
      <span className={styles['control']}>
        <select
          {...rest}
          id={selectId}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? errorId : rest['aria-describedby']}
          className={styles['select']}
        >
          {children}
        </select>
      </span>
      {invalid ? (
        <span id={errorId} className={styles['error']}>
          {error}
        </span>
      ) : null}
    </div>
  );
}
