// The accept-hotkey settings (AST-01). The tests of the old pairing and status views, and of the hotkey status lines, moved to
// the window's state tests (window/*.test.tsx) with the views they covered.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createAgentI18n, translatorFor } from '../shared/i18n.ts';
import { HotkeysView } from './HotkeysView.tsx';

const en = translatorFor(createAgentI18n('en'));

const DEFAULT_KEY = 'Ctrl+Shift+A';

afterEach(() => {
  cleanup();
});

describe('hotkey settings (AST-01)', () => {
  it('saves a hotkey through the callback and shows the saved line', async () => {
    const onChange = vi.fn(async () => undefined);
    render(<HotkeysView hotkey={DEFAULT_KEY} translate={en} onChange={onChange} />);
    const field = screen.getByLabelText('Accept a ready check');
    fireEvent.change(field, { target: { value: 'Alt+G' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onChange).toHaveBeenCalledWith('Alt+G');
    expect(await screen.findByText('Hotkey saved.')).toBeTruthy();
  });

  it('shows the reason the core refused a hotkey, and a generic line for an unknown failure', async () => {
    const reasons = new Map([
      ['no-modifier', 'Use Ctrl or Alt with the key.'],
      ['needs-ctrl-or-alt', 'Use Ctrl or Alt with the key; Shift alone is not enough.'],
      [
        'reserved',
        'That combination is already used by Windows or every program (such as Ctrl+C, Alt+F4 or the Windows key). Pick another.',
      ],
      ['confirming-key', 'Enter, Tab, Space, Escape and Backspace cannot be hotkeys.'],
      ['unsupported-key', 'Use a letter, a digit or F1 to F12 (for example Ctrl+Shift+F).'],
      ['boom', 'Could not save the hotkey. Try again.'],
    ]);
    for (const [reason, text] of reasons) {
      const onChange = vi.fn(async () => {
        throw reason;
      });
      const { unmount } = render(<HotkeysView hotkey={DEFAULT_KEY} translate={en} onChange={onChange} />);
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      expect((await screen.findByRole('alert')).textContent, reason).toBe(text);
      unmount();
    }
  });
});
