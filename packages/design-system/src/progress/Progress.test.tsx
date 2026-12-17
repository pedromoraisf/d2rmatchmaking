import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Progress } from './Progress.tsx';

describe('Progress (DSY-05)', () => {
  it('exposes its value, range and text', () => {
    render(<Progress label="Ready check" value={20} max={30} valueText="20 of 30 seconds" />);
    const bar = screen.getByRole('progressbar', { name: 'Ready check' });
    expect(bar.getAttribute('aria-valuenow')).toBe('20');
    expect(bar.getAttribute('aria-valuemax')).toBe('30');
    expect(bar.getAttribute('aria-valuetext')).toBe('20 of 30 seconds');
    expect(bar.style.getPropertyValue('--progress')).toBe('66.66666666666666%');
  });

  it('is indeterminate without a value', () => {
    render(<Progress label="Looking for a room" />);
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBeNull();
  });

  it('keeps its bar inside the track for a value out of range', () => {
    const { rerender } = render(<Progress label="x" value={150} />);
    expect(screen.getByRole('progressbar').style.getPropertyValue('--progress')).toBe('100%');
    rerender(<Progress label="x" value={-5} />);
    expect(screen.getByRole('progressbar').style.getPropertyValue('--progress')).toBe('0%');
  });
});
