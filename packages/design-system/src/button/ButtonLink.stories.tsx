import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { LONG_EN, LONG_PT } from '../internal/samples.ts';
import { ButtonLink } from './ButtonLink.tsx';

const meta = {
  title: 'Components/ButtonLink',
  component: ButtonLink,
  args: { children: 'Sign in', href: '#sign-in' },
  argTypes: { variant: { control: 'inline-radio', options: ['primary', 'accept', 'ghost'] } },
} satisfies Meta<typeof ButtonLink>;
export default meta;
type Story = StoryObj<typeof meta>;

// not-applicable: Disabled — a link goes somewhere or it is not shown; an action that cannot run is a disabled Button
// not-applicable: Loading — a link navigates at once and has no busy state; an action that waits is a Button with `loading`
// not-applicable: Empty — a link always has a label

export const Default: Story = {
  play: async ({ canvasElement }) => {
    const link = within(canvasElement).getByRole('link', { name: 'Sign in' });
    await expect(link).toHaveAttribute('href', '#sign-in');
  },
};

export const Variants: Story = {
  render: (args) => (
    <div style={{ display: 'flex', gap: 'var(--space-4)', flexWrap: 'wrap' }}>
      <ButtonLink {...args} variant="primary">
        Download
      </ButtonLink>
      <ButtonLink {...args} variant="accept">
        Accept
      </ButtonLink>
      <ButtonLink {...args} variant="ghost">
        See how it works
      </ButtonLink>
    </div>
  ),
};

/** The snapshot job hovers the element marked `data-story-hover`. */
export const Hover: Story = { args: { 'data-story-hover': true } as never };

export const Focus: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.tab();
    await expect(within(canvasElement).getByRole('link')).toHaveFocus();
  },
};

export const LongText: Story = {
  args: { children: LONG_EN },
  decorators: [
    (Story) => (
      <div style={{ width: '18rem' }}>
        <Story />
      </div>
    ),
  ],
};

export const PtBr: Story = {
  args: { children: LONG_PT, variant: 'ghost' },
  decorators: [
    (Story) => (
      <div style={{ width: '18rem' }}>
        <Story />
      </div>
    ),
  ],
};
