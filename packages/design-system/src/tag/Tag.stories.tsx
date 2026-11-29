import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { LONG_EN, LONG_PT } from '../internal/samples.ts';
import { Tag } from './Tag.tsx';

const meta = {
  title: 'Components/Tag',
  component: Tag,
  args: { children: 'Hell' },
  argTypes: { tone: { control: 'inline-radio', options: ['neutral', 'accent', 'ok', 'attention'] } },
} satisfies Meta<typeof Tag>;
export default meta;
type Story = StoryObj<typeof meta>;

// not-applicable: Hover — a tag is static text, it has no hover state
// not-applicable: Focus — a tag is not interactive and never takes focus
// not-applicable: Disabled — a tag is not interactive
// not-applicable: Loading — a tag shows a value that is already known
// not-applicable: Empty — a tag without text is not rendered by the screen

export const Default: Story = {
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText('Hell')).toBeVisible();
  },
};

export const Tones: Story = {
  render: (args) => (
    <div style={{ display: 'flex', gap: 'var(--space-3)', flexWrap: 'wrap' }}>
      <Tag {...args} tone="neutral">
        Hell
      </Tag>
      <Tag {...args} tone="accent">
        PvP
      </Tag>
      <Tag {...args} tone="ok">
        Open
      </Tag>
      <Tag {...args} tone="attention">
        Full
      </Tag>
    </div>
  ),
};

export const LongText: Story = {
  args: { children: LONG_EN },
  decorators: [
    (Story) => (
      <div style={{ width: '14rem' }}>
        <Story />
      </div>
    ),
  ],
};

export const PtBr: Story = {
  args: { children: LONG_PT, tone: 'accent' },
  decorators: [
    (Story) => (
      <div style={{ width: '14rem' }}>
        <Story />
      </div>
    ),
  ],
};
