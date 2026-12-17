import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { StatusDot } from './StatusDot.tsx';

const meta = {
  title: 'Components/StatusDot',
  component: StatusDot,
  args: { status: 'online', label: 'Agent online' },
  argTypes: { status: { control: 'inline-radio', options: ['online', 'attention', 'error', 'offline'] } },
} satisfies Meta<typeof StatusDot>;
export default meta;
type Story = StoryObj<typeof meta>;

// not-applicable: Hover — a status mark is not interactive
// not-applicable: Focus — a status mark is not interactive and never takes focus
// not-applicable: Disabled — a status mark is not interactive
// not-applicable: Loading — the mark shows a state that is already known
// not-applicable: Empty — a status always has a state and a text alternative
// not-applicable: LongText — the label is a text alternative, not drawn; the visible text beside it is the screen's

export const Default: Story = {
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('img', { name: 'Agent online' })).toBeVisible();
  },
};

/** Each state has its own colour and its own shape, so it reads without colour. */
export const States: Story = {
  render: () => (
    <ul
      style={{
        display: 'grid',
        gap: 'var(--space-3)',
        listStyle: 'none',
        margin: 0,
        padding: 0,
        color: 'var(--color-text)',
      }}
    >
      <li>
        <StatusDot status="online" label="Online" /> Agent online
      </li>
      <li>
        <StatusDot status="attention" label="Needs attention" /> Needs attention
      </li>
      <li>
        <StatusDot status="error" label="Error" /> Agent error
      </li>
      <li>
        <StatusDot status="offline" label="Offline" /> Agent offline
      </li>
    </ul>
  ),
};

export const PtBr: Story = {
  args: { status: 'attention', label: 'Agente precisa de atenção' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('img', { name: 'Agente precisa de atenção' })).toBeVisible();
  },
};
