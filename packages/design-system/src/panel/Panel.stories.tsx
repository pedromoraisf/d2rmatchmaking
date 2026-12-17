import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { LONG_EN, LONG_PT } from '../internal/samples.ts';
import { Panel } from './Panel.tsx';

const meta = {
  title: 'Components/Panel',
  component: Panel,
  args: { heading: 'Filters', children: 'Activity, difficulty and rules.' },
  decorators: [
    (Story) => (
      <div style={{ width: '22rem' }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof Panel>;
export default meta;
type Story = StoryObj<typeof meta>;

// not-applicable: Hover — a panel is a container, it has no hover state of its own
// not-applicable: Focus — a panel is not interactive; the controls inside it show their own focus
// not-applicable: Disabled — a panel is not interactive
// not-applicable: Loading — a panel shows what it holds; a busy list is the table's state

export const Default: Story = {
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('heading', { name: 'Filters' })).toBeVisible();
  },
};

export const Empty: Story = { args: { heading: undefined, children: undefined } };

export const LongText: Story = { args: { heading: LONG_EN, children: LONG_EN } };

export const PtBr: Story = { args: { heading: LONG_PT, children: LONG_PT } };
