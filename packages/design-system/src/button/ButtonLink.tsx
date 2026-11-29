import type { AnchorHTMLAttributes } from 'react';
import { cx } from '../internal/cx.ts';
import styles from './Button.module.css';
import type { ButtonVariant } from './Button.tsx';

export interface ButtonLinkProps extends AnchorHTMLAttributes<HTMLAnchorElement> {
  /** Where the link goes: a page, an address or an anchor in the page. */
  href: string;
  /** primary (gold call to action), accept (blood) or ghost (secondary): the look of the `Button` of the same name. */
  variant?: ButtonVariant;
}

/**
 * The link form of `Button`: a call to action that navigates (the sign-in address, a download, an anchor). It is an `a`, so
 * it has the role and the behaviour of a link, and it shares the button's look, states and focus ring. Its text is
 * `children`: the app passes the translated label. A link cannot be disabled or busy: use `Button` for an action.
 */
export function ButtonLink({ variant = 'primary', className, children, ...rest }: ButtonLinkProps) {
  return (
    <a {...rest} className={cx(styles['button'], styles[variant], className)}>
      <span className={styles['label']}>{children}</span>
    </a>
  );
}
