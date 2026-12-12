import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PartyTile } from './PartyTile.tsx';

const base = { unknownLabel: 'Character not shown', presenceLabel: 'In game' };

function tile(ui: React.ReactElement) {
  render(<ul>{ui}</ul>);
  return screen.getByRole('listitem');
}

describe('PartyTile (RSC-05, RSC-06)', () => {
  it('shows the class, the level and the marks that apply', () => {
    const item = tile(
      <PartyTile
        {...base}
        code="SO"
        name="Sorceress"
        levelText="Level 88"
        presence="in-game"
        hostLabel="Host"
        youLabel="You"
      />,
    );
    expect(item.textContent).toContain('Sorceress');
    expect(item.textContent).toContain('Level 88');
    expect(item.textContent).toContain('Host');
    expect(item.textContent).toContain('You');
  });

  it('shows no host or you mark when none is given', () => {
    const item = tile(
      <PartyTile
        {...base}
        code="PA"
        name="Paladin"
        levelText="Level 91"
        presence="waiting"
        presenceLabel="Waiting"
      />,
    );
    expect(item.textContent).not.toContain('Host');
    expect(item.textContent).not.toContain('You');
  });

  it('shows the unknown label and no class or level for an unknown character', () => {
    const item = tile(<PartyTile {...base} presence="waiting" presenceLabel="Waiting" />);
    expect(item.textContent).toContain('Character not shown');
    expect(item.textContent).not.toContain('Level');
  });

  it('tells the presence in words and records it, with no control to change it', () => {
    const item = tile(
      <PartyTile
        {...base}
        code="NE"
        name="Necromancer"
        levelText="Level 96"
        presence="elsewhere"
        presenceLabel="In another game"
      />,
    );
    expect(item.textContent).toContain('In another game');
    expect(item.getAttribute('data-presence')).toBe('elsewhere');
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('tells a closed game in words and records it', () => {
    const item = tile(<PartyTile {...base} presence="game-closed" presenceLabel="Game closed" />);
    expect(item.textContent).toContain('Game closed');
    expect(item.getAttribute('data-presence')).toBe('game-closed');
  });

  it('keeps the class code out of the accessibility tree: the class name says it', () => {
    const item = tile(
      <PartyTile {...base} code="SO" name="Sorceress" levelText="Level 88" presence="in-game" />,
    );
    expect(item.querySelector('[aria-hidden="true"]')?.textContent).toBe('SO');
  });
});
