import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Panel } from './Panel.tsx';

describe('Panel (DSY-05)', () => {
  it('names itself by its heading at the requested level', () => {
    render(
      <Panel heading="Filters" headingLevel={3}>
        content
      </Panel>,
    );
    expect(screen.getByRole('heading', { level: 3, name: 'Filters' })).toBeTruthy();
    expect(screen.getByText('content')).toBeTruthy();
  });

  it('is a plain framed box without a heading', () => {
    render(<Panel>content</Panel>);
    expect(screen.queryByRole('heading')).toBeNull();
  });
});
