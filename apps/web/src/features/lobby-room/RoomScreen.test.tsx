import { act, cleanup, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApiClient } from '../../shared/api-client.ts';
import { jsonResponse, routeFetch } from '../../test/fake-api.ts';
import { renderInLanguage } from '../../test/render.tsx';
import { RoomScreen } from './RoomScreen.tsx';
import type { RoomMemberShown, RoomShown } from './room-shown.ts';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const SERVER_NOW = '2026-11-29T10:00:00.000Z';
const ALICE: RoomMemberShown = {
  accountId: 'acc-alice',
  joinOrder: 1,
  role: 'host',
  confirmed: false,
  class: 'sorceress',
  level: 91,
};
const BOB: RoomMemberShown = {
  accountId: 'acc-bob',
  joinOrder: 2,
  role: 'member',
  confirmed: false,
  class: 'barbarian',
  level: 84,
};

function room(overrides: Partial<RoomShown> = {}): RoomShown {
  return {
    roomId: '4821',
    gameName: 'mmbaalh-12',
    stage: 'awaiting_host',
    run: 1,
    activity: 'baal',
    difficulty: 'hell',
    members: [ALICE, BOB],
    runs: [{ run: 1, gameName: 'mmbaalh-12' }],
    expiresAt: '2026-11-29T10:03:00.000Z',
    serverNow: SERVER_NOW,
    nextGameName: null,
    openedAt: '2026-11-29T10:00:00.000Z',
    ...overrides,
  };
}

function clientWith(status = 204) {
  const routes: Record<string, () => Response> = {};
  for (const action of ['runs', 'leave', 'close']) {
    routes[`POST /api/v1/lobby-rooms/4821/${action}`] = () => jsonResponse(status);
  }
  const { fetch, calls } = routeFetch(routes);
  return { client: createApiClient(fetch), calls };
}

function show(shown: RoomShown, you: string, languages: readonly string[] = ['en-US'], status = 204) {
  const { client, calls } = clientWith(status);
  const onActed = vi.fn();
  const onLeaveRequested = vi.fn();
  renderInLanguage(
    <RoomScreen
      room={shown}
      you={you}
      client={client}
      onActed={onActed}
      onLeaveRequested={onLeaveRequested}
    />,
    languages,
  );
  return { calls, onActed, onLeaveRequested };
}

describe('RoomScreen: headline, stages and context (RSC-01, RSC-02)', () => {
  it('tells the host to create the game and the member to wait', () => {
    show(room(), 'acc-alice');
    expect(screen.getByRole('heading', { level: 2, name: 'Create the game' })).toBeTruthy();
    cleanup();
    show(room(), 'acc-bob');
    expect(screen.getByRole('heading', { level: 2, name: 'Waiting for the host' })).toBeTruthy();
  });

  it('says what each role does once the game is created', () => {
    show(room({ stage: 'created' }), 'acc-alice');
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Game created. Party joining.');
    cleanup();
    show(room({ stage: 'created' }), 'acc-bob');
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('You are in. Join the game.');
  });

  it('shows the room activity and difficulty', () => {
    show(room(), 'acc-bob');
    expect(screen.getByText('Baal · Hell')).toBeTruthy();
  });

  it('shows the four stages with the current one marked and named for assistive technology', () => {
    show(room({ stage: 'awaiting_host' }), 'acc-bob');
    const stages = within(screen.getByRole('list', { name: 'Room stages' })).getAllByRole('listitem');
    expect(stages.map((s) => s.querySelector('span:nth-child(2)')?.textContent)).toEqual([
      'Formed',
      'Awaiting host',
      'Created',
      'Active',
    ]);
    expect(stages.map((s) => s.getAttribute('aria-current'))).toEqual([null, 'step', null, null]);
    expect(stages[0]?.textContent).toContain('Reached');
    expect(stages[3]?.textContent).toContain('To come');
  });

  it('moves the current step with the stage', () => {
    show(room({ stage: 'created' }), 'acc-bob');
    const stages = within(screen.getByRole('list', { name: 'Room stages' })).getAllByRole('listitem');
    expect(stages.map((s) => s.getAttribute('aria-current'))).toEqual([null, null, 'step', null]);
  });
});

describe('RoomScreen: game name and steps (RSC-03, RSC-04)', () => {
  it('shows the game name with "No password" and copies it', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    show(room(), 'acc-bob');
    expect(screen.getByText('mmbaalh-12', { selector: 'code' })).toBeTruthy();
    expect(screen.getByText('No password')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Copy game name' }));
    expect(writeText).toHaveBeenCalledWith('mmbaalh-12');
    expect((await screen.findByRole('status')).textContent).toBe('Game name copied.');
  });

  it('selects the name and says to press Ctrl+C when the browser refuses the clipboard', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
      configurable: true,
    });
    show(room(), 'acc-bob');
    await userEvent.click(screen.getByRole('button', { name: 'Copy game name' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Ctrl+C');
    expect(window.getSelection()?.toString()).toBe('mmbaalh-12');
  });

  it('gives the host the create-the-game steps with the exact name and the 3-minute rule', () => {
    show(room(), 'acc-alice');
    const steps = within(screen.getByRole('list', { name: 'What to do' })).getAllByRole('listitem');
    expect(steps).toHaveLength(3);
    expect(steps[0]?.textContent).toContain('Create a public game named mmbaalh-12 with no password');
    expect(steps[1]?.textContent).toContain('Party panel and click the eye');
    expect(steps[2]?.textContent).toContain('3 minutes');
  });

  it('gives a member the join-the-game steps', () => {
    show(room(), 'acc-bob');
    const steps = within(screen.getByRole('list', { name: 'What to do' })).getAllByRole('listitem');
    expect(steps).toHaveLength(3);
    expect(steps[0]?.textContent).toContain('The host creates a public game named mmbaalh-12');
    expect(steps[1]?.textContent).toContain('click the eye');
    expect(steps[2]?.textContent).toContain('updates on its own');
  });
});

describe('RoomScreen: the party and presence (RSC-05, RSC-06)', () => {
  it('lists the members in join order with class, level, host and you marks', () => {
    show(room(), 'acc-bob');
    const tiles = within(screen.getByRole('list', { name: 'Party' })).getAllByRole('listitem');
    expect(tiles).toHaveLength(2);
    expect(tiles[0]?.textContent).toContain('Sorceress');
    expect(tiles[0]?.textContent).toContain('Level 91');
    expect(tiles[0]?.textContent).toContain('Host');
    expect(tiles[0]?.textContent).not.toContain('You');
    expect(tiles[1]?.textContent).toContain('Barbarian');
    expect(tiles[1]?.textContent).toContain('You');
  });

  it('counts the confirmed members against the members of the room', () => {
    show(room({ members: [{ ...ALICE, confirmed: true }, BOB] }), 'acc-bob');
    expect(screen.getByText('1 / 2 in game')).toBeTruthy();
  });

  it('shows waiting, in game and in another game, and no control to change any of them', () => {
    show(
      room({
        stage: 'created',
        members: [
          { ...ALICE, confirmed: true },
          { ...BOB, elsewhere: true },
        ],
      }),
      'acc-bob',
    );
    const tiles = within(screen.getByRole('list', { name: 'Party' })).getAllByRole('listitem');
    expect(tiles[0]?.getAttribute('data-presence')).toBe('in-game');
    expect(tiles[1]?.getAttribute('data-presence')).toBe('elsewhere');
    expect(within(tiles[1] as HTMLElement).queryByRole('button')).toBeNull();
    expect(screen.getByText("Presence is confirmed by each player's desktop agent.")).toBeTruthy();
  });

  it('shows "Character not shown" for an unknown character and no name', () => {
    show(room({ members: [ALICE, { ...BOB, class: null, level: null }] }), 'acc-alice');
    expect(screen.getByText('Character not shown')).toBeTruthy();
  });
});

describe('RoomScreen: a member in another game, in Portuguese (RSC-06, ARL-11)', () => {
  it('shows a member in another game as such, never as confirmed', () => {
    show(
      room({ stage: 'created', members: [{ ...ALICE, confirmed: true, elsewhere: true }, BOB] }),
      'acc-bob',
      ['pt-BR'],
    );
    const tiles = within(screen.getByRole('list', { name: 'Grupo' })).getAllByRole('listitem');
    expect(tiles[0]?.textContent).toContain('Em outro jogo');
    expect(tiles[0]?.textContent).not.toContain('No jogo');
  });
});

describe('RoomScreen: a member whose game is closed (GCM-02, GCM-07)', () => {
  it('shows "Game closed" instead of the confirmation, over "In another game", and leaves them out of the count', () => {
    show(
      room({
        stage: 'created',
        members: [{ ...ALICE, confirmed: true, elsewhere: true, gameClosed: true }, BOB],
      }),
      'acc-alice',
    );
    const tiles = within(screen.getByRole('list', { name: 'Party' })).getAllByRole('listitem');
    expect(tiles[0]?.getAttribute('data-presence')).toBe('game-closed');
    expect(tiles[0]?.textContent).toContain('Game closed');
    expect(tiles[0]?.textContent).not.toContain('In game');
    expect(tiles[0]?.textContent).not.toContain('In another game');
    expect(screen.getByText('0 / 2 in game')).toBeTruthy();
  });

  it('says it in Portuguese', () => {
    show(
      room({ stage: 'created', members: [{ ...ALICE, confirmed: true, gameClosed: true }, BOB] }),
      'acc-bob',
      ['pt-BR'],
    );
    const tiles = within(screen.getByRole('list', { name: 'Grupo' })).getAllByRole('listitem');
    expect(tiles[0]?.textContent).toContain('Jogo fechado');
    expect(tiles[0]?.textContent).not.toContain('No jogo');
  });
});

describe('RoomScreen: the time left (RSC-07)', () => {
  it('shows the time left from the server clock', () => {
    show(room(), 'acc-bob');
    expect(screen.getByText('Time left to create the game').parentElement?.textContent).toContain('3:00');
  });

  it('counts down with the page and stops at zero without drawing an ending', () => {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    show(room(), 'acc-bob');
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(screen.getByText('Time left to create the game').parentElement?.textContent).toContain('2:00');
    act(() => {
      vi.advanceTimersByTime(200_000);
    });
    expect(screen.getByText('Time left to create the game').parentElement?.textContent).toContain('0:00');
    expect(screen.queryByText(/expired/i)).toBeNull();
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Waiting for the host');
  });

  it('shows no countdown when the room has no expiry', () => {
    show(room({ stage: 'created', expiresAt: null }), 'acc-bob');
    expect(screen.queryByText('Time left to create the game')).toBeNull();
  });
});

describe('RoomScreen: leaving and closing (RSC-08)', () => {
  it('leaves without asking, traces the exit as the player’s own, and reads the room again', async () => {
    const { calls, onActed, onLeaveRequested } = show(room(), 'acc-bob');
    await userEvent.click(screen.getByRole('button', { name: 'Leave room' }));
    expect(onLeaveRequested).toHaveBeenCalledOnce();
    expect(calls.map((c) => `${c.init.method} ${c.url}`)).toContain('POST /api/v1/lobby-rooms/4821/leave');
    await vi.waitFor(() => expect(onActed).toHaveBeenCalledOnce());
  });

  it('offers Close room to the host only', () => {
    show(room(), 'acc-bob');
    expect(screen.queryByRole('button', { name: 'Close room' })).toBeNull();
    cleanup();
    show(room(), 'acc-alice');
    expect(screen.getByRole('button', { name: 'Close room' })).toBeTruthy();
  });

  it('asks before closing, keeps the room on cancel and returns the focus to the button', async () => {
    const { calls } = show(room(), 'acc-alice');
    const close = screen.getByRole('button', { name: 'Close room' });
    await userEvent.click(close);
    const dialog = screen.getByRole('dialog', { name: 'Close the room?' });
    expect(calls).toHaveLength(0);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Keep room open' }));
    expect(calls).toHaveLength(0);
    await vi.waitFor(() => expect(document.activeElement).toBe(close));
  });

  it('closes the room after the confirmation', async () => {
    const { calls, onActed } = show(room(), 'acc-alice');
    await userEvent.click(screen.getByRole('button', { name: 'Close room' }));
    await userEvent.click(
      within(screen.getByRole('dialog', { name: 'Close the room?' })).getByRole('button', {
        name: 'Close room',
      }),
    );
    expect(calls.map((c) => `${c.init.method} ${c.url}`)).toContain('POST /api/v1/lobby-rooms/4821/close');
    await vi.waitFor(() => expect(onActed).toHaveBeenCalledOnce());
  });

  it('says the action did not go through and stays as it was when the server refuses', async () => {
    const { onActed } = show(room(), 'acc-bob', ['en-US'], 409);
    await userEvent.click(screen.getByRole('button', { name: 'Leave room' }));
    expect((await screen.findByRole('alert')).textContent).toBe('The action did not go through. Try again.');
    expect(onActed).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Waiting for the host');
  });
});

describe('RoomScreen: keyboard (RSC-22)', () => {
  it('reaches the copy button, then Leave room, in that order, for a member', async () => {
    show(room(), 'acc-bob');
    await userEvent.tab();
    expect(document.activeElement?.textContent).toBe('Copy game name');
    await userEvent.tab();
    expect(document.activeElement?.textContent).toBe('Leave room');
  });

  it('reaches Close room before Leave room for the host', async () => {
    show(room(), 'acc-alice');
    await userEvent.tab();
    await userEvent.tab();
    expect(document.activeElement?.textContent).toBe('Close room');
    await userEvent.tab();
    expect(document.activeElement?.textContent).toBe('Leave room');
  });

  it('gives the heading to the container to focus', () => {
    show(room(), 'acc-bob');
    expect(screen.getByRole('heading', { level: 2 }).getAttribute('tabindex')).toBe('-1');
  });
});

describe('RoomScreen: pt-BR (RSC-24)', () => {
  it('shows the screen in Portuguese', () => {
    show(room(), 'acc-alice', ['pt-BR']);
    expect(screen.getByRole('heading', { level: 2, name: 'Crie o jogo' })).toBeTruthy();
    expect(screen.getByText('Sem senha')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sair da sala' })).toBeTruthy();
    expect(screen.getByRole('list', { name: 'Etapas da sala' })).toBeTruthy();
  });
});
