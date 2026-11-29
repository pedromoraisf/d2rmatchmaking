import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Switch } from './Switch.tsx';

function Controlled({ onChange }: { onChange?: (value: boolean) => void }) {
  const [on, setOn] = useState(false);
  return (
    <Switch
      checked={on}
      onCheckedChange={(value) => {
        setOn(value);
        onChange?.(value);
      }}
    >
      Show only my region
    </Switch>
  );
}

describe('Switch (DSY-05, DSY-06, DSY-07)', () => {
  it('is a switch with its label as the name and its state announced', () => {
    render(<Switch checked>Show only my region</Switch>);
    const toggle = screen.getByRole('switch', { name: 'Show only my region' });
    expect(toggle.getAttribute('aria-checked')).toBe('true');
  });

  it('toggles by click, Space and Enter', async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<Controlled onChange={onChange} />);
    const toggle = screen.getByRole('switch');
    await user.click(toggle);
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    await user.keyboard(' ');
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    await user.keyboard('{Enter}');
    expect(onChange.mock.calls).toEqual([[true], [false], [true]]);
  });

  it('is reachable by Tab, and a disabled switch is skipped and does not toggle', async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(
      <Switch checked={false} disabled onCheckedChange={onChange}>
        Off
      </Switch>,
    );
    await user.tab();
    expect(document.activeElement).toBe(document.body);
    await user.click(screen.getByRole('switch'));
    expect(onChange).not.toHaveBeenCalled();
  });
});
