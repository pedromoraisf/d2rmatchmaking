import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { Button } from '../button/Button.tsx';
import { LONG_EN, LONG_PT } from '../internal/samples.ts';
import { Dialog } from './Dialog.tsx';

const footer = (accept = 'Accept', decline = 'Decline', loading = false) => (
  <>
    <Button variant="ghost">{decline}</Button>
    <Button variant="accept" loading={loading}>
      {accept}
    </Button>
  </>
);

const meta = {
  title: 'Components/Dialog',
  component: Dialog,
  parameters: { layout: 'fullscreen' },
  args: {
    open: true,
    title: 'Ready check',
    children: 'A Hell PvP room is ready.',
    footer: footer(),
    onClose: fn(),
  },
} satisfies Meta<typeof Dialog>;
export default meta;
type Story = StoryObj<typeof meta>;

// not-applicable: Hover — a dialog has no hover state; its buttons show their own
// not-applicable: Disabled — a dialog is not a control; its buttons have their own disabled state

export const Default: Story = {
  play: async ({ canvasElement }) => {
    const dialog = await within(canvasElement.ownerDocument.body).findByRole('dialog', {
      name: 'Ready check',
    });
    await expect(dialog).toBeVisible();
  },
};

/** Focus lands on the first control as the dialog opens. */
export const Focus: Story = {
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await waitFor(() => expect(body.getByRole('button', { name: 'Decline' })).toHaveFocus());
  },
};

/** Open it from a control, press Escape, and focus goes back to that control. */
export const EscapeReturnsFocus: Story = {
  args: { open: false },
  render: (args) => {
    const [open, setOpen] = useState(false);
    return (
      <div style={{ padding: 'var(--space-6)' }}>
        <Button onClick={() => setOpen(true)}>Open the ready check</Button>
        <Dialog {...args} open={open} onClose={() => setOpen(false)} />
      </div>
    );
  },
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const opener = body.getByRole('button', { name: 'Open the ready check' });
    await userEvent.click(opener);
    await expect(await body.findByRole('dialog')).toBeVisible();
    await userEvent.tab();
    await userEvent.tab();
    await expect(body.getByRole('button', { name: 'Decline' })).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(opener).toHaveFocus());
  },
};

export const Loading: Story = { args: { footer: footer('Accepting', 'Decline', true) } };

export const Empty: Story = { args: { children: undefined, footer: undefined, title: 'Settings saved' } };

export const LongText: Story = { args: { title: LONG_EN, children: LONG_EN, footer: footer(LONG_EN) } };

export const PtBr: Story = {
  args: { title: 'Verificação de prontidão', children: LONG_PT, footer: footer('Aceitar', 'Recusar') },
};
