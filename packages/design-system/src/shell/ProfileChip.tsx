import type { AnchorHTMLAttributes, ReactNode } from 'react';
import { cx } from '../internal/cx.ts';
import styles from './ProfileChip.module.css';

export interface ProfileChipProps extends AnchorHTMLAttributes<HTMLAnchorElement> {
  /** The player's name (already formatted). */
  name: ReactNode;
  /** One or two letters in the avatar; the app takes them from the name. */
  initial: string;
}

/** The player's chip in the header: an avatar with an initial and the name, linking to the profile. */
export function ProfileChip({ name, initial, className, ...rest }: ProfileChipProps) {
  return (
    <a {...rest} className={cx(styles['chip'], className)}>
      <span className={styles['avatar']} aria-hidden="true">
        {initial}
      </span>
      <span className={styles['name']}>{name}</span>
    </a>
  );
}
