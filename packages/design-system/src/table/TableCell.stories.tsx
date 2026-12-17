import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { LONG_EN, LONG_PT } from '../internal/samples.ts';
import { TableCell } from './TableCell.tsx';

const meta = {
  title: 'Components/TableCell',
  component: TableCell,
  args: { children: 'Hell' },
  decorators: [
    (Story) => (
      <table style={{ width: '24rem', color: 'var(--color-text)' }}>
        <tbody>
          <tr>
            <Story />
          </tr>
        </tbody>
      </table>
    ),
  ],
} satisfies Meta<typeof TableCell>;
export default meta;
type Story = StoryObj<typeof meta>;

// not-applicable: Hover — a cell has no hover state; the row carries it
// not-applicable: Focus — a cell is not interactive and never takes focus
// not-applicable: Disabled — a cell is not a control
// not-applicable: Loading — a busy list is the TableBox's state

export const Default: Story = {
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('cell', { name: 'Hell' })).toBeVisible();
  },
};

export const Header: Story = {
  args: { header: 'col', children: 'Players' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('columnheader', { name: 'Players' })).toHaveAttribute(
      'scope',
      'col',
    );
  },
};

export const Numeric: Story = { args: { numeric: true, children: '1,248' } };

export const Empty: Story = { args: { children: '' } };

export const LongText: Story = { args: { children: LONG_EN } };

export const PtBr: Story = { args: { children: LONG_PT } };
