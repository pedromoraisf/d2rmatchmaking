import { describe, expect, it } from 'vitest';
import { stageShown } from './room-ui.ts';

const tile = (host: boolean, presence: string) => ({ host, presence });

describe('stageShown (room-screens)', () => {
  it('reads the stage from the stepper of the room screen', () => {
    expect(stageShown({ step: 'Awaiting host', tiles: [tile(true, 'waiting')] })).toBe('Awaiting host');
    expect(stageShown({ step: 'Created', tiles: [] })).toBe('Created');
  });

  it('shows no stage when neither screen is up', () => {
    expect(stageShown({ step: null, tiles: [] })).toBeNull();
  });

  it('reads Active from the in-game screen when every member is in game', () => {
    expect(stageShown({ step: null, tiles: [tile(true, 'in-game'), tile(false, 'in-game')] })).toBe('Active');
  });

  it('reads Created when the host is in game and someone is not', () => {
    expect(stageShown({ step: null, tiles: [tile(true, 'in-game'), tile(false, 'waiting')] })).toBe(
      'Created',
    );
    expect(
      stageShown({
        step: null,
        tiles: [tile(false, 'in-game'), tile(true, 'in-game'), tile(false, 'elsewhere')],
      }),
    ).toBe('Created');
  });

  it('reads Awaiting host when the host is not in game, whatever the others show', () => {
    expect(stageShown({ step: null, tiles: [tile(true, 'waiting'), tile(false, 'waiting')] })).toBe(
      'Awaiting host',
    );
    expect(stageShown({ step: null, tiles: [tile(true, 'elsewhere'), tile(false, 'in-game')] })).toBe(
      'Awaiting host',
    );
  });
});
