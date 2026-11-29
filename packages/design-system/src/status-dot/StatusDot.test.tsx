import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StatusDot, type Status } from './StatusDot.tsx';

describe('StatusDot (DSY-05)', () => {
  it.each<Status>(['online', 'attention', 'error', 'offline'])(
    'names its %s status in text, not by colour alone',
    (status) => {
      render(<StatusDot status={status} label={`Agent ${status}`} />);
      expect(screen.getByRole('img', { name: `Agent ${status}` })).toBeTruthy();
    },
  );
});
