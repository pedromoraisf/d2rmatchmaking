import type { HTMLAttributes } from 'react';
import { cx } from '../internal/cx.ts';
import styles from './PartyPips.module.css';

export interface PartyPipsProps extends Omit<HTMLAttributes<HTMLSpanElement>, 'role' | 'aria-label'> {
  /** Slots taken. */
  filled: number;
  /** Slots in the room. */
  total: number;
  /** The count in words (already translated), e.g. "3 of 4 players": the pips themselves are decoration. */
  label: string;
}

/** One pip per slot of a room, the taken ones filled. */
export function PartyPips({ filled, total, label, className, ...rest }: PartyPipsProps) {
  const taken = Math.min(Math.max(filled, 0), total);
  return (
    <span {...rest} role="img" aria-label={label} className={cx(styles['pips'], className)}>
      {Array.from({ length: Math.max(total, 0) }, (_, index) => (
        <span
          key={index}
          aria-hidden="true"
          className={cx(styles['pip'], index < taken && styles['filled'])}
        />
      ))}
    </span>
  );
}
