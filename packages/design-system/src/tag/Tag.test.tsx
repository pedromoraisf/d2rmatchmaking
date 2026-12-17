import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Tag } from './Tag.tsx';

describe('Tag (DSY-05)', () => {
  it('shows its text and is not interactive', () => {
    render(<Tag tone="accent">Hell</Tag>);
    expect(screen.getByText('Hell')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
  });
});
