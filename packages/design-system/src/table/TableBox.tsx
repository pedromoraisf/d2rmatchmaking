import type { ReactNode } from 'react';
import { cx } from '../internal/cx.ts';
import { TableCell } from './TableCell.tsx';
import { TableRow } from './TableRow.tsx';
import styles from './TableBox.module.css';

export interface TableBoxProps {
  /** Names the scroll area (already translated), e.g. "Open rooms". */
  label: string;
  /** The header row: a `TableRow` of `TableCell header`s. */
  head: ReactNode;
  /** The body rows. */
  children?: ReactNode;
  /** Shown in one row when there are no body rows (already translated). */
  empty?: ReactNode;
  /** How many columns the table has, so the empty row spans them. */
  columns: number;
  /** Rows are being fetched: announced as busy. */
  busy?: boolean;
  className?: string;
}

/**
 * A table that scrolls inside its own box, so a phone's page never scrolls sideways (DSY-09). The box is a labelled
 * region the keyboard can reach and scroll.
 */
export function TableBox({ label, head, children, empty, columns, busy = false, className }: TableBoxProps) {
  const hasRows = children !== undefined && children !== null && children !== false;
  return (
    <div
      role="region"
      aria-label={label}
      aria-busy={busy || undefined}
      tabIndex={0}
      className={cx(styles['box'], className)}
    >
      <table className={styles['table']}>
        <thead>{head}</thead>
        <tbody>
          {hasRows ? (
            children
          ) : (
            <TableRow>
              <TableCell colSpan={columns}>{empty}</TableCell>
            </TableRow>
          )}
        </tbody>
      </table>
    </div>
  );
}
