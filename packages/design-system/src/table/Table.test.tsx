import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { TableBox } from './TableBox.tsx';
import { TableCell } from './TableCell.tsx';
import { TableRow } from './TableRow.tsx';

const head = (
  <TableRow>
    <TableCell header="col">Room</TableCell>
    <TableCell header="col" numeric>
      Players
    </TableCell>
  </TableRow>
);

describe('TableBox, TableRow, TableCell (DSY-05, DSY-06, DSY-09)', () => {
  it('is a labelled scroll area the keyboard can reach', async () => {
    const user = userEvent.setup();
    render(
      <TableBox label="Open rooms" head={head} columns={2}>
        <TableRow>
          <TableCell header="row">mmpvph-1</TableCell>
          <TableCell numeric>3</TableCell>
        </TableRow>
      </TableBox>,
    );
    const region = screen.getByRole('region', { name: 'Open rooms' });
    await user.tab();
    expect(document.activeElement).toBe(region);
  });

  it('gives column and row headers their scope', () => {
    render(
      <TableBox label="Open rooms" head={head} columns={2}>
        <TableRow>
          <TableCell header="row">mmpvph-1</TableCell>
          <TableCell>3</TableCell>
        </TableRow>
      </TableBox>,
    );
    expect(screen.getByRole('columnheader', { name: 'Room' }).getAttribute('scope')).toBe('col');
    expect(screen.getByRole('rowheader', { name: 'mmpvph-1' }).getAttribute('scope')).toBe('row');
  });

  it('shows the empty text in one row spanning every column when there are no rows', () => {
    render(<TableBox label="Open rooms" head={head} columns={2} empty="No rooms yet" />);
    const cell = screen.getByRole('cell', { name: 'No rooms yet' });
    expect(cell.getAttribute('colspan')).toBe('2');
  });

  it('announces busy and marks the current row', () => {
    render(
      <TableBox label="Open rooms" head={head} columns={2} busy>
        <TableRow current>
          <TableCell>x</TableCell>
        </TableRow>
      </TableBox>,
    );
    expect(screen.getByRole('region').getAttribute('aria-busy')).toBe('true');
    expect(screen.getAllByRole('row')[1]?.getAttribute('aria-current')).toBe('true');
  });
});
