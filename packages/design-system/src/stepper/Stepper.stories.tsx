import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { Stepper, type StepperStep } from './Stepper.tsx';

const en = { reached: 'Reached', current: 'Current step', upcoming: 'To come' };
const pt = { reached: 'Concluída', current: 'Etapa atual', upcoming: 'A seguir' };

const stepsEn: StepperStep[] = [
  { id: 'formed', label: 'Formed', state: 'reached' },
  { id: 'awaiting', label: 'Awaiting host', state: 'current' },
  { id: 'created', label: 'Created', state: 'upcoming' },
  { id: 'active', label: 'Active', state: 'upcoming' },
];

const stepsPt: StepperStep[] = [
  { id: 'formed', label: 'Formada', state: 'reached' },
  { id: 'awaiting', label: 'Aguardando o anfitrião da sala', state: 'reached' },
  { id: 'created', label: 'Partida criada pelo anfitrião', state: 'current' },
  { id: 'active', label: 'Ativa', state: 'upcoming' },
];

const meta = {
  title: 'Components/Stepper',
  component: Stepper,
  args: { label: 'Room stages', steps: stepsEn, stateLabels: en },
} satisfies Meta<typeof Stepper>;
export default meta;
type Story = StoryObj<typeof meta>;

// not-applicable: Hover — a step is not interactive, it has no hover state
// not-applicable: Focus — a step is not interactive and never takes focus
// not-applicable: Disabled — a step is not interactive
// not-applicable: Loading — the stage is always known when the stepper is drawn
// not-applicable: Empty — a process without steps is not drawn by the screen

export const Default: Story = {
  play: async ({ canvasElement }) => {
    const current = within(canvasElement)
      .getAllByRole('listitem')
      .find((item) => item.getAttribute('aria-current') === 'step');
    await expect(current).toBeVisible();
    await expect(current).toHaveTextContent('Awaiting host');
  },
};

export const LongText: Story = {
  args: {
    steps: stepsEn.map((step) => ({
      ...step,
      label: `${step.label} while the whole party gathers in the lobby`,
    })),
  },
  decorators: [
    (Story) => (
      <div style={{ width: '20rem' }}>
        <Story />
      </div>
    ),
  ],
};

export const PtBr: Story = {
  args: { label: 'Etapas da sala', steps: stepsPt, stateLabels: pt },
  decorators: [
    (Story) => (
      <div style={{ width: '20rem' }}>
        <Story />
      </div>
    ),
  ],
};
