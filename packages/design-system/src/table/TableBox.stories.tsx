import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { LONG_EN, LONG_PT } from '../internal/samples.ts';
import { TableBox } from './TableBox.tsx';
import { TableCell } from './TableCell.tsx';
import { TableRow } from './TableRow.tsx';

const head = (a: string, b: string, c: string) => (
  <TableRow>
    <TableCell header="col">{a}</TableCell>
    <TableCell header="col">{b}</TableCell>
    <TableCell header="col" numeric>
      {c}
    </TableCell>
  </TableRow>
);
const rows = (names: string[]) =>
  names.map((name, index) => (
    <TableRow key={name}>
      <TableCell header="row">{name}</TableCell>
      <TableCell>Hell</TableCell>
      <TableCell numeric>{index + 1}</TableCell>
    </TableRow>
  ));

const meta = {
  title: 'Components/TableBox',
  component: TableBox,
  // Padded, not centered: a centered canvas shrink-wraps its content, and a table must be given the width of the screen.
  parameters: { layout: 'padded' },
  args: {
    label: 'Open rooms',
    columns: 3,
    head: head('Room', 'Difficulty', 'Players'),
    children: rows(['mmpvph-1', 'mmpvph-2']),
  },
  decorators: [
    (Story) => (
      <div style={{ width: 'min(40rem, 100%)' }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof TableBox>;
export default meta;
type Story = StoryObj<typeof meta>;

// not-applicable: Disabled — a table is not a control; a row's action is a Button and has its own disabled state

export const Default: Story = {
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('region', { name: 'Open rooms' })).toBeVisible();
  },
};

/** The snapshot job hovers the element marked `data-story-hover`. */
export const Hover: Story = {
  args: {
    children: [
      <TableRow key="h" data-story-hover>
        <TableCell header="row">mmpvph-1</TableCell>
        <TableCell>Hell</TableCell>
        <TableCell numeric>1</TableCell>
      </TableRow>,
    ],
  },
};

/** The scroll area is reachable by Tab, so the keyboard can scroll a table wider than a phone. */
export const Focus: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.tab();
    await expect(within(canvasElement).getByRole('region')).toHaveFocus();
  },
};

export const Loading: Story = {
  args: { busy: true },
  play: async ({ canvasElement }) => {
    const region = within(canvasElement).getByRole('region');
    await expect(region).toHaveAttribute('aria-busy', 'true');
    // Busy must not shift the layout: the box is as tall busy as it is idle.
    const busy = region.getBoundingClientRect().height;
    region.removeAttribute('aria-busy');
    await expect(region.getBoundingClientRect().height).toBe(busy);
    region.setAttribute('aria-busy', 'true');
  },
};

export const Empty: Story = { args: { children: undefined, empty: 'No open rooms yet.' } };

export const LongText: Story = { args: { children: rows([LONG_EN]) } };

export const PtBr: Story = {
  args: {
    label: 'Salas abertas',
    head: head('Sala', 'Dificuldade', 'Jogadores'),
    children: rows([LONG_PT, 'mmlvlh-3']),
  },
};

/** At phone width the page does not scroll; the table scrolls inside its own box. */
export const Phone: Story = {
  decorators: [
    (Story) => (
      <div style={{ width: 'min(22rem, 100%)' }}>
        <Story />
      </div>
    ),
  ],
  globals: { viewport: { value: 'mobile1', isRotated: false } },
};
