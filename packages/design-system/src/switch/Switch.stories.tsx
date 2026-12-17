import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { LONG_EN, LONG_PT } from '../internal/samples.ts';
import { Switch } from './Switch.tsx';

const meta = {
  title: 'Components/Switch',
  component: Switch,
  args: { checked: false, children: 'Show only my region', onCheckedChange: fn() },
  decorators: [
    (Story) => (
      <div style={{ width: '22rem' }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof Switch>;
export default meta;
type Story = StoryObj<typeof meta>;

// not-applicable: Loading — a switch takes effect at once; a setting that saves slowly shows that beside it
// not-applicable: Empty — a switch always has a label

export const Default: Story = {
  play: async ({ canvasElement, args }) => {
    const toggle = within(canvasElement).getByRole('switch', { name: 'Show only my region' });
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await userEvent.click(toggle);
    await expect(args.onCheckedChange).toHaveBeenCalledWith(true);
  },
};

export const On: Story = {
  args: { checked: true },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('switch')).toHaveAttribute('aria-checked', 'true');
  },
};

/** The snapshot job hovers the element marked `data-story-hover`. */
export const Hover: Story = { args: { 'data-story-hover': true } as never };

export const Focus: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.tab();
    await expect(within(canvasElement).getByRole('switch')).toHaveFocus();
  },
};

export const Disabled: Story = {
  args: { disabled: true, checked: true },
  play: async ({ canvasElement, args }) => {
    await userEvent.click(within(canvasElement).getByRole('switch'));
    await expect(args.onCheckedChange).not.toHaveBeenCalled();
  },
};

export const LongText: Story = { args: { children: LONG_EN } };

export const PtBr: Story = { args: { children: LONG_PT, checked: true } };
