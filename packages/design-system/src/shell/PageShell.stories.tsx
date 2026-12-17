import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { Panel } from '../panel/Panel.tsx';
import { LONG_EN, LONG_PT } from '../internal/samples.ts';
import { StatusDot } from '../status-dot/StatusDot.tsx';
import { Header } from './Header.tsx';
import { PageShell } from './PageShell.tsx';
import { ProfileChip } from './ProfileChip.tsx';

const header = (
  <Header
    brand={
      <a href="#home" style={{ color: 'inherit', textDecoration: 'none' }}>
        D2R Match Making
      </a>
    }
    navLabel="Main"
    nav={[{ key: 'rooms', label: 'Open rooms', href: '#rooms', current: true }]}
    agentStatus={
      <>
        <StatusDot status="online" label="Agent online" /> Agent online
      </>
    }
    profile={<ProfileChip name="Alice" initial="A" href="#profile" />}
  />
);

const meta = {
  title: 'Shell/PageShell',
  component: PageShell,
  parameters: { layout: 'fullscreen' },
  args: {
    header,
    skipLabel: 'Skip to content',
    children: <Panel heading="Open rooms">The list of open rooms goes here.</Panel>,
    footer: 'D2R Match Making is a community project, not affiliated with Blizzard Entertainment.',
  },
} satisfies Meta<typeof PageShell>;
export default meta;
type Story = StoryObj<typeof meta>;

// not-applicable: Hover — the shell is a layout; its links and buttons show their own hover
// not-applicable: Disabled — the shell is a layout, never disabled
// not-applicable: Loading — a loading screen is the content's state, inside main

export const Default: Story = {
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('main')).toBeVisible();
    await expect(within(canvasElement).getByRole('banner')).toBeVisible();
  },
};

/** The skip link is the first stop of Tab and takes the player to the main landmark. */
export const Focus: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.tab();
    const skip = within(canvasElement).getByRole('link', { name: 'Skip to content' });
    await expect(skip).toHaveFocus();
    await expect(skip).toBeVisible();
    await userEvent.keyboard('{Enter}');
    await expect(within(canvasElement).getByRole('main')).toHaveFocus();
  },
};

export const Empty: Story = { args: { children: null, footer: undefined } };

export const LongText: Story = { args: { children: <Panel heading={LONG_EN}>{LONG_EN}</Panel> } };

export const PtBr: Story = {
  args: {
    skipLabel: 'Pular para o conteúdo',
    children: <Panel heading="Salas abertas">{LONG_PT}</Panel>,
    footer: 'D2R Match Making é um projeto da comunidade, sem vínculo com a Blizzard Entertainment.',
  },
};

export const Phone: Story = {
  decorators: [
    (Story) => (
      <div style={{ width: '24.375rem' }}>
        <Story />
      </div>
    ),
  ],
};
