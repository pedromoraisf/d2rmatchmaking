import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { PartyPips } from './PartyPips.tsx';

const meta = {
  title: 'Components/PartyPips',
  component: PartyPips,
  args: { filled: 3, total: 4, label: '3 of 4 players' },
} satisfies Meta<typeof PartyPips>;
export default meta;
type Story = StoryObj<typeof meta>;

// not-applicable: Hover — the pips are not interactive
// not-applicable: Focus — the pips are not interactive and never take focus
// not-applicable: Disabled — the pips are not interactive
// not-applicable: Loading — the count is already known when a room is drawn
// not-applicable: LongText — the label is a text alternative, not drawn

export const Default: Story = {
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('img', { name: '3 of 4 players' })).toBeVisible();
  },
};

/** No player yet. */
export const Empty: Story = { args: { filled: 0, label: '0 of 4 players' } };

export const Full: Story = { args: { filled: 4, label: '4 of 4 players' } };

export const PtBr: Story = { args: { total: 8, filled: 5, label: '5 de 8 jogadores' } };
