import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { LONG_EN, LONG_PT } from '../internal/samples.ts';
import { ProfileChip } from './ProfileChip.tsx';

const meta = {
  title: 'Shell/ProfileChip',
  component: ProfileChip,
  args: { name: 'Alice', initial: 'A', href: '#profile' },
  decorators: [
    (Story) => (
      <div style={{ width: '14rem' }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ProfileChip>;
export default meta;
type Story = StoryObj<typeof meta>;

// not-applicable: Disabled — the chip is a link to the profile; a link is never disabled
// not-applicable: Loading — the player's name is known once signed in
// not-applicable: Empty — a signed-out header shows the sign-in button instead of a chip

export const Default: Story = {
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('link', { name: 'Alice' })).toBeVisible();
  },
};

/** The snapshot job hovers the element marked `data-story-hover`. */
export const Hover: Story = { args: { 'data-story-hover': true } as never };

export const Focus: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.tab();
    await expect(within(canvasElement).getByRole('link')).toHaveFocus();
  },
};

/** A long name is cut with an ellipsis inside the chip; the full name stays in the title. */
export const LongText: Story = { args: { name: LONG_EN, title: LONG_EN } };

export const PtBr: Story = { args: { name: LONG_PT, initial: 'F', title: LONG_PT } };
