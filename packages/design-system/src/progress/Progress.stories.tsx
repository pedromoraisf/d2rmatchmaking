import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { Progress } from './Progress.tsx';

const meta = {
  title: 'Components/Progress',
  component: Progress,
  args: { label: 'Ready check', value: 20, max: 30, valueText: '20 of 30 seconds' },
  decorators: [
    (Story) => (
      <div style={{ width: '20rem' }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof Progress>;
export default meta;
type Story = StoryObj<typeof meta>;

// not-applicable: Hover — a progress bar is not interactive
// not-applicable: Focus — a progress bar is not interactive and never takes focus
// not-applicable: Disabled — a progress bar is not interactive
// not-applicable: LongText — the label is a text alternative, not drawn

export const Default: Story = {
  play: async ({ canvasElement }) => {
    const bar = within(canvasElement).getByRole('progressbar', { name: 'Ready check' });
    await expect(bar).toHaveAttribute('aria-valuenow', '20');
  },
};

/** The amount is unknown: no value, a sweeping bar (still under reduced motion). */
export const Loading: Story = {
  args: { value: undefined, valueText: undefined, label: 'Looking for a room' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('progressbar')).not.toHaveAttribute('aria-valuenow');
  },
};

export const Empty: Story = { args: { value: 0, valueText: '0 of 30 seconds' } };

export const PtBr: Story = { args: { label: 'Verificação de prontidão', valueText: '20 de 30 segundos' } };
