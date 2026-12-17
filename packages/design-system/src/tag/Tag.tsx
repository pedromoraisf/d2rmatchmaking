import type { HTMLAttributes } from 'react';
import { cx } from '../internal/cx.ts';
import styles from './Tag.module.css';

export type TagTone = 'neutral' | 'accent' | 'ok' | 'attention';

export interface TagProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: TagTone;
}

/** A small static label (an activity, a difficulty, a rule). Its text is `children`; it is not interactive. */
export function Tag({ tone = 'neutral', className, children, ...rest }: TagProps) {
  return (
    <span {...rest} className={cx(styles['tag'], styles[tone], className)}>
      {children}
    </span>
  );
}
