import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { LONG_EN, LONG_PT } from '../internal/samples.ts';
import { Select } from './Select.tsx';

const options = (long?: string) => [
  <option key="n" value="normal">
    Normal
  </option>,
  <option key="m" value="nightmare">
    Nightmare
  </option>,
  <option key="h" value="hell">
    {long ?? 'Hell'}
  </option>,
];

const meta = {
  title: 'Components/Select',
  component: Select,
  args: { label: 'Difficulty', children: options() },
  decorators: [
    (Story) => (
      <div style={{ width: '18rem' }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof Select>;
export default meta;
type Story = StoryObj<typeof meta>;

// not-applicable: Loading — options are passed by the screen once known; a screen that fetches them disables the select

export const Default: Story = {
  play: async ({ canvasElement }) => {
    const select = within(canvasElement).getByRole('combobox', { name: 'Difficulty' });
    await userEvent.selectOptions(select, 'hell');
    await expect(select).toHaveValue('hell');
  },
};

/** The snapshot job hovers the element marked `data-story-hover`. */
export const Hover: Story = { args: { 'data-story-hover': true } as never };

export const Focus: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.tab();
    await expect(within(canvasElement).getByRole('combobox')).toHaveFocus();
  },
};

export const Disabled: Story = {
  args: { disabled: true },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('combobox')).toBeDisabled();
  },
};

export const Invalid: Story = {
  args: { error: 'Choose a difficulty' },
  play: async ({ canvasElement }) => {
    const select = within(canvasElement).getByRole('combobox');
    await expect(select).toBeInvalid();
    await expect(select).toHaveAccessibleDescription('Choose a difficulty');
  },
};

/** No option to choose from: the select is disabled and says so in its only option. */
export const Empty: Story = {
  args: { disabled: true, children: <option value="">No difficulty available</option> },
};

export const LongText: Story = { args: { label: LONG_EN, children: options(LONG_EN) } };

export const PtBr: Story = {
  args: {
    label: 'Dificuldade',
    children: [
      <option key="n" value="normal">
        Normal
      </option>,
      <option key="h" value="hell">
        {LONG_PT}
      </option>,
    ],
  },
};
