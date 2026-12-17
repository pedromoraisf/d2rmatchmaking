import type { ButtonHTMLAttributes } from 'react';
import { cx } from '../internal/cx.ts';
import styles from './Switch.module.css';

export interface SwitchProps extends Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  'type' | 'role' | 'aria-checked' | 'onChange'
> {
  checked: boolean;
  /** Called with the new state when the player toggles it by click, Space or Enter. */
  onCheckedChange?: (checked: boolean) => void;
}

/** An on/off switch. Its label is `children` (already translated); its state is announced as `aria-checked`. */
export function Switch({ checked, onCheckedChange, className, children, onClick, ...rest }: SwitchProps) {
  return (
    <button
      {...rest}
      type="button"
      role="switch"
      aria-checked={checked}
      className={cx(styles['switch'], checked && styles['on'], className)}
      onClick={(event) => {
        onClick?.(event);
        if (!event.defaultPrevented) onCheckedChange?.(!checked);
      }}
    >
      <span className={styles['track']} aria-hidden="true">
        <span className={styles['thumb']} />
      </span>
      <span className={styles['label']}>{children}</span>
    </button>
  );
}
