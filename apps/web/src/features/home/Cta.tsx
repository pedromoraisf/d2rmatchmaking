// A call to action that is a link (the sign-in address, an anchor): the design system's button look on an `a`. The
// system's `Button` renders a `button`, which cannot navigate; this takes its tokens and its states and nothing else.
import type { AnchorHTMLAttributes } from 'react';
import styles from './Cta.module.css';

export interface CtaProps extends AnchorHTMLAttributes<HTMLAnchorElement> {
  href: string;
  /** primary (gold) or ghost (outlined), as the system's button variants. */
  variant?: 'primary' | 'ghost';
}

export function Cta({ variant = 'primary', className, children, ...rest }: CtaProps) {
  return (
    <a {...rest} className={[styles['cta'], styles[variant], className].filter(Boolean).join(' ')}>
      {children}
    </a>
  );
}
