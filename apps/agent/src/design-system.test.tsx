// DSY-17: the agent window can import the design system and render a component that uses React hooks, with the one React
// of the workspace (no "invalid hook call" from a second copy).
import { Dialog, Switch } from '@d2rmm/design-system';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';

afterEach(cleanup);

const SWITCH_LABEL = 'Send diagnostics';
const DIALOG_TITLE = 'Capture terms';

function Harness() {
  const [on, setOn] = useState(false);
  return (
    <>
      <Switch checked={on} onCheckedChange={setOn}>
        {SWITCH_LABEL}
      </Switch>
      <Dialog open={on} title={DIALOG_TITLE} onClose={() => setOn(false)}>
        {DIALOG_TITLE}
      </Dialog>
    </>
  );
}

describe('the design system in the agent window (DSY-17)', () => {
  it('renders a stateful switch and a dialog (hooks work, one React)', () => {
    render(<Harness />);
    const toggle = screen.getByRole('switch', { name: SWITCH_LABEL });
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(toggle);
    expect(screen.getByRole('switch', { name: SWITCH_LABEL }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('dialog', { name: DIALOG_TITLE })).toBeTruthy();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
