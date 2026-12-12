import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PartyPips } from './PartyPips.tsx';

describe('PartyPips (DSY-05)', () => {
  it('says the count in words and draws one pip per slot', () => {
    render(<PartyPips filled={3} total={4} label="3 of 4 players" />);
    const pips = screen.getByRole('img', { name: '3 of 4 players' });
    expect(pips.children).toHaveLength(4);
  });

  it('never fills more pips than there are slots', () => {
    render(<PartyPips filled={9} total={2} label="full" />);
    expect(screen.getByRole('img').children).toHaveLength(2);
  });

  it('draws nothing for an empty room of zero slots', () => {
    render(<PartyPips filled={0} total={0} label="no slots" />);
    expect(screen.getByRole('img').children).toHaveLength(0);
  });
});
