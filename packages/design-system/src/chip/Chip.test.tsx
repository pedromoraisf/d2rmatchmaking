import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Chip } from './Chip.tsx';

describe('Chip (DSY-05, DSY-06)', () => {
  it('exposes its pressed state to assistive technology', () => {
    const { rerender } = render(<Chip selected={false}>Hell</Chip>);
    expect(screen.getByRole('button', { name: 'Hell' }).getAttribute('aria-pressed')).toBe('false');
    rerender(<Chip selected>Hell</Chip>);
    expect(screen.getByRole('button', { name: 'Hell' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('has no pressed state when it is not a toggle', () => {
    render(<Chip>Hell</Chip>);
    expect(screen.getByRole('button').getAttribute('aria-pressed')).toBeNull();
  });

  it('toggles by click and by Space or Enter, and is skipped when disabled', async () => {
    const onClick = vi.fn();
    const user = userEvent.setup();
    const { rerender } = render(
      <Chip selected={false} onClick={onClick}>
        Hell
      </Chip>,
    );
    await user.tab();
    await user.keyboard(' ');
    await user.keyboard('{Enter}');
    await user.click(screen.getByRole('button'));
    expect(onClick).toHaveBeenCalledTimes(3);
    onClick.mockClear();
    rerender(
      <Chip disabled onClick={onClick}>
        Hell
      </Chip>,
    );
    await user.click(screen.getByRole('button'));
    expect(onClick).not.toHaveBeenCalled();
  });

  it('shows a count after the label, zero included', () => {
    render(<Chip count={0}>Open</Chip>);
    expect(screen.getByRole('button').textContent).toBe('Open0');
  });
});
