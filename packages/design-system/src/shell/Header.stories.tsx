import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { Button } from '../button/Button.tsx';
import { LONG_PT } from '../internal/samples.ts';
import { StatusDot } from '../status-dot/StatusDot.tsx';
import { Header } from './Header.tsx';
import { ProfileChip } from './ProfileChip.tsx';

const brand = (
  <a href="#home" style={{ color: 'inherit', textDecoration: 'none' }}>
    D2R Match Making
  </a>
);
const status = (label: string, state: 'online' | 'offline' | 'attention') => (
  <>
    <StatusDot status={state} label={label} /> {label}
  </>
);

const meta = {
  title: 'Shell/Header',
  component: Header,
  parameters: { layout: 'fullscreen' },
  args: {
    brand,
    navLabel: 'Main',
    nav: [{ key: 'rooms', label: 'Open rooms', href: '#rooms', current: true }],
    agentStatus: status('Agent online', 'online'),
    profile: <ProfileChip name="Alice" initial="A" href="#profile" />,
  },
} satisfies Meta<typeof Header>;
export default meta;
type Story = StoryObj<typeof meta>;

// not-applicable: Disabled — the header holds links and slots; it is never disabled
// not-applicable: Loading — the agent status slot shows its own state; the header does not wait

export const Default: Story = {
  play: async ({ canvasElement }) => {
    const nav = within(canvasElement).getByRole('navigation', { name: 'Main' });
    await expect(within(nav).getByRole('link', { name: 'Open rooms' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  },
};

/** The snapshot job hovers the element marked `data-story-hover`. */
export const Hover: Story = {
  args: { nav: [{ key: 'rooms', label: <span data-story-hover>Open rooms</span>, href: '#rooms' }] },
};

export const Focus: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.tab();
    await expect(within(canvasElement).getByRole('link', { name: 'D2R Match Making' })).toHaveFocus();
    await userEvent.tab();
    await expect(within(canvasElement).getByRole('link', { name: 'Open rooms' })).toHaveFocus();
  },
};

/** Signed out: the sign-in button takes the place of the agent status and the chip. */
export const Empty: Story = {
  args: { agentStatus: undefined, profile: <Button>Sign in</Button> },
};

export const AgentNeedsAttention: Story = {
  args: { agentStatus: status('Agent needs attention', 'attention') },
};

export const LongText: Story = {
  args: { profile: <ProfileChip name="Dark_Sorceress_Of_The_Eastern_Marsh" initial="D" href="#profile" /> },
};

export const PtBr: Story = {
  args: {
    navLabel: 'Principal',
    nav: [{ key: 'rooms', label: 'Salas abertas', href: '#rooms', current: true }],
    agentStatus: status('Agente online · jogo fechado', 'online'),
    profile: <ProfileChip name={LONG_PT.slice(0, 28)} initial="F" href="#profile" />,
  },
};

/** At 390 px the header wraps: the account row moves under the brand and the entries. */
export const Phone: Story = {
  decorators: [
    (Story) => (
      <div
        style={{
          boxSizing: 'border-box',
          width: '24.375rem',
          border: 'var(--border-width) dashed var(--color-border)',
        }}
      >
        <Story />
      </div>
    ),
  ],
};
