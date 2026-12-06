import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { LONG_EN, LONG_PT } from '../internal/samples.ts';
import { TableCell } from './TableCell.tsx';
import { TableRow } from './TableRow.tsx';

const meta = {
  title: 'Components/TableRow',
  component: TableRow,
  args: { children: <TableCell>mmpvph-1</TableCell> },
  decorators: [
    (Story) => (
      <table style={{ width: '32rem', color: 'var(--color-text)' }}>
        <tbody>
          <Story />
        </tbody>
      </table>
    ),
  ],
} satisfies Meta<typeof TableRow>;
export default meta;
type Story = StoryObj<typeof meta>;

// not-applicable: Focus — a row is not interactive and never takes focus; an action in a cell is a Button
// not-applicable: Disabled — a row is not a control
// not-applicable: Loading — a busy list is the TableBox's state

export const Default: Story = {
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('row')).toBeVisible();
  },
};

/** The snapshot job hovers the element marked `data-story-hover`. */
export const Hover: Story = { args: { 'data-story-hover': true } as never };

export const Current: Story = {
  args: { current: true },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('row')).toHaveAttribute('aria-current', 'true');
  },
};

export const Empty: Story = { args: { children: <TableCell>{''}</TableCell> } };

export const LongText: Story = { args: { children: <TableCell>{LONG_EN}</TableCell> } };

export const PtBr: Story = { args: { children: <TableCell>{LONG_PT}</TableCell> } };
