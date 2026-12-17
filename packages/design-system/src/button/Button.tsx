import type { ButtonHTMLAttributes } from 'react';
import { cx } from '../internal/cx.ts';
import styles from './Button.module.css';

export type ButtonVariant = 'primary' | 'accept' | 'ghost';

export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type'> {
  /** primary (gold call to action), accept (blood, the ready-check Accept) or ghost (secondary). */
  variant?: ButtonVariant;
  /** Busy: the button keeps its place and focus, shows a spinner, announces `aria-busy` and ignores clicks. */
  loading?: boolean;
  type?: 'button' | 'submit' | 'reset';
}

/** The call-to-action button. Its text is `children`: the app passes the translated label. */
export function Button({
  variant = 'primary',
  loading = false,
  type = 'button',
  className,
  onClick,
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      {...rest}
      type={type}
      aria-busy={loading || undefined}
      aria-disabled={loading || undefined}
      className={cx(styles['button'], styles[variant], loading && styles['loading'], className)}
      onClick={(event) => {
        if (loading) {
          event.preventDefault();
          return;
        }
        onClick?.(event);
      }}
    >
      {loading ? <span className={styles['spinner']} aria-hidden="true" /> : null}
      <span className={styles['label']}>{children}</span>
    </button>
  );
}
