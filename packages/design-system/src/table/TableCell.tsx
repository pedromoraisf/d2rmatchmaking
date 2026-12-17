import type { TdHTMLAttributes } from 'react';
import { cx } from '../internal/cx.ts';
import styles from './TableCell.module.css';

export interface TableCellProps extends Omit<TdHTMLAttributes<HTMLTableCellElement>, 'scope'> {
  /** A header cell (`th`): `col` in the head row, `row` for a row's name. */
  header?: 'col' | 'row';
  /** Numbers and counts: condensed type, right-aligned. */
  numeric?: boolean;
}

export function TableCell({ header, numeric = false, className, children, ...rest }: TableCellProps) {
  const classes = cx(
    styles['cell'],
    header !== undefined && styles['header'],
    numeric && styles['numeric'],
    className,
  );
  return header === undefined ? (
    <td {...rest} className={classes}>
      {children}
    </td>
  ) : (
    <th {...rest} scope={header} className={classes}>
      {children}
    </th>
  );
}
