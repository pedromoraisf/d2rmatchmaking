import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { LONG_PT } from '../internal/samples.ts';
import { PartyTile } from './PartyTile.tsx';

const meta = {
  title: 'Components/PartyTile',
  component: PartyTile,
  args: {
    code: 'SO',
    name: 'Sorceress',
    levelText: 'Level 88',
    unknownLabel: 'Character not shown',
    presence: 'in-game',
    presenceLabel: 'In game',
    hostLabel: 'Host',
    youLabel: 'You',
  },
  argTypes: {
    presence: { control: 'inline-radio', options: ['waiting', 'in-game', 'elsewhere', 'game-closed'] },
  },
  decorators: [
    (Story) => (
      <ul style={{ margin: 0, padding: 0, width: '22rem' }}>
        <Story />
      </ul>
    ),
  ],
} satisfies Meta<typeof PartyTile>;
export default meta;
type Story = StoryObj<typeof meta>;

// not-applicable: Hover — a tile is not interactive, it has no hover state
// not-applicable: Focus — a tile is not interactive and never takes focus
// not-applicable: Disabled — a tile is not interactive
// not-applicable: Loading — a member is shown once the room has it

export const Default: Story = {
  play: async ({ canvasElement }) => {
    const item = within(canvasElement).getByRole('listitem');
    await expect(item).toHaveTextContent('Sorceress');
    await expect(item).toHaveTextContent('In game');
  },
};

export const Waiting: Story = {
  args: { presence: 'waiting', presenceLabel: 'Waiting', hostLabel: undefined },
};

export const GameClosed: Story = {
  args: {
    presence: 'game-closed',
    presenceLabel: 'Game closed',
    youLabel: undefined,
    hostLabel: undefined,
  },
};

export const Elsewhere: Story = {
  args: {
    presence: 'elsewhere',
    presenceLabel: 'In another game',
    youLabel: undefined,
    hostLabel: undefined,
  },
};

/** The character is not known: the tile says so and shows no class or level. */
export const Empty: Story = {
  args: {
    code: undefined,
    name: undefined,
    levelText: undefined,
    presence: 'waiting',
    presenceLabel: 'Waiting',
    hostLabel: undefined,
    youLabel: undefined,
  },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText('Character not shown')).toBeVisible();
  },
};

export const LongText: Story = {
  args: { name: 'Necromancer of the Eastern Marsh and the Whole Lobby', levelText: 'Level 96' },
};

export const PtBr: Story = {
  args: {
    code: 'FE',
    name: LONG_PT,
    levelText: 'Nível 88',
    unknownLabel: 'Personagem não exibido',
    presence: 'elsewhere',
    presenceLabel: 'Em outro jogo',
    hostLabel: 'Anfitrião',
    youLabel: 'Você',
  },
};
