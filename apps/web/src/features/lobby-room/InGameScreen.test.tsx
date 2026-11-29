import { act, cleanup, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApiClient } from '../../shared/api-client.ts';
import { jsonResponse, routeFetch } from '../../test/fake-api.ts';
import { renderInLanguage } from '../../test/render.tsx';
import { InGameScreen } from './InGameScreen.tsx';
import type { RoomMemberShown, RoomShown } from './room-shown.ts';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const ALICE: RoomMemberShown = {
  accountId: 'acc-alice',
  joinOrder: 1,
  role: 'host',
  confirmed: true,
  class: 'sorceress',
  level: 91,
};
const BOB: RoomMemberShown = {
  accountId: 'acc-bob',
  joinOrder: 2,
  role: 'member',
  confirmed: true,
  class: 'barbarian',
  level: 84,
};

function room(overrides: Partial<RoomShown> = {}): RoomShown {
  return {
    roomId: '4821',
    gameName: 'mmbaalh-13',
    stage: 'active',
    run: 2,
    activity: 'baal',
    difficulty: 'hell',
    members: [ALICE, BOB],
    runs: [
      { run: 1, gameName: 'mmbaalh-12', openedAt: '2026-11-29T10:00:00.000Z' },
      { run: 2, gameName: 'mmbaalh-13', openedAt: '2026-11-29T10:06:41.000Z' },
    ],
    expiresAt: null,
    serverNow: '2026-11-29T10:10:53.000Z',
    nextGameName: 'mmbaalh-14',
    openedAt: '2026-11-29T10:00:00.000Z',
    ...overrides,
  };
}

function show(shown: RoomShown, you: string, languages: readonly string[] = ['en-US'], status = 204) {
  const routes: Record<string, () => Response> = {};
  for (const action of ['runs', 'leave', 'close']) {
    routes[`POST /api/v1/lobby-rooms/4821/${action}`] = () => jsonResponse(status);
  }
  const { fetch, calls } = routeFetch(routes);
  const onActed = vi.fn();
  renderInLanguage(
    <InGameScreen room={shown} you={you} client={createApiClient(fetch)} onActed={onActed} />,
    languages,
  );
  return { calls, onActed };
}

describe('InGameScreen: the run and its clock (RSC-10)', () => {
  it('shows the run number and the time since the run opened, on the server clock', () => {
    show(room(), 'acc-bob');
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Run 2');
    expect(screen.getByText('Time since this run opened').parentElement?.textContent).toContain('4:12');
  });

  it('keeps counting with the page and shows the same figure for the same server time', () => {
    vi.useFakeTimers();
    show(room(), 'acc-bob');
    act(() => {
      vi.advanceTimersByTime(8_000);
    });
    expect(screen.getByText('Time since this run opened').parentElement?.textContent).toContain('4:20');
  });

  it('shows no clock when the run’s opening time is not known', () => {
    show(
      room({
        runs: [
          { run: 1, gameName: 'mmbaalh-12' },
          { run: 2, gameName: 'mmbaalh-13' },
        ],
      }),
      'acc-bob',
    );
    expect(screen.queryByText('Time since this run opened')).toBeNull();
  });

  it('shows the room’s activity and difficulty', () => {
    show(room(), 'acc-bob');
    expect(screen.getByText('Baal · Hell')).toBeTruthy();
  });
});

describe('InGameScreen: game name and the agent’s line (RSC-11)', () => {
  it('shows the current game name with No password and a copy button', () => {
    show(room(), 'acc-bob');
    expect(screen.getByText('mmbaalh-13', { selector: 'code' })).toBeTruthy();
    expect(screen.getByText('No password')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Copy game name' })).toBeTruthy();
  });

  it('says the viewer’s own agent confirmed them, with no time', () => {
    show(room(), 'acc-bob');
    expect(screen.getByText('Confirmed by your agent')).toBeTruthy();
  });

  it('says the agent is waiting when the viewer is not confirmed for this run, and names no seconds', () => {
    show(room({ stage: 'awaiting_host', members: [ALICE, { ...BOB, confirmed: false }] }), 'acc-bob');
    expect(screen.getByText('Waiting for your agent to see the new game')).toBeTruthy();
    expect(screen.queryByText(/seconds? ago/i)).toBeNull();
  });
});

describe('InGameScreen: the party (RSC-12)', () => {
  it('shows the tiles with presence and says a free slot opens on the list when someone leaves', () => {
    show(room({ members: [ALICE, { ...BOB, confirmed: false }] }), 'acc-alice');
    const tiles = within(screen.getByRole('list', { name: 'Party' })).getAllByRole('listitem');
    expect(tiles.map((tile) => tile.getAttribute('data-presence'))).toEqual(['in-game', 'waiting']);
    expect(screen.getByText('A free slot opens in the room list when someone leaves.')).toBeTruthy();
    expect(screen.getByText('1 / 2 in game')).toBeTruthy();
  });
});

describe('InGameScreen: the next run, ahead (RSC-13)', () => {
  it('shows the host the reserved name and an enabled Start next run', () => {
    show(room(), 'acc-alice');
    expect(screen.getByText('mmbaalh-14', { selector: 'code' })).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Start next run' }) as HTMLButtonElement).disabled).toBe(
      false,
    );
  });

  it('shows a member the same name and that the host starts it, with no button', () => {
    show(room(), 'acc-bob');
    expect(screen.getByText('mmbaalh-14', { selector: 'code' })).toBeTruthy();
    expect(screen.getByText('The host starts the next run.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Start next run' })).toBeNull();
  });

  it('never makes a name up: with none reserved the card says so and the button is disabled', () => {
    show(room({ nextGameName: null }), 'acc-alice');
    expect(screen.getByText('The next game name is not ready yet.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Start next run' }) as HTMLButtonElement).disabled).toBe(true);
    cleanup();
    const withoutField = room();
    delete withoutField.nextGameName;
    show(withoutField, 'acc-alice');
    expect((screen.getByRole('button', { name: 'Start next run' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('keeps the button disabled until the room is active, because the server refuses a run before', () => {
    show(room({ stage: 'created' }), 'acc-alice');
    expect((screen.getByRole('button', { name: 'Start next run' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('starts the next run through the traced action and reads the room again', async () => {
    const { calls, onActed } = show(room(), 'acc-alice');
    await userEvent.click(screen.getByRole('button', { name: 'Start next run' }));
    expect(calls.map((c) => `${c.init.method} ${c.url}`)).toContain('POST /api/v1/lobby-rooms/4821/runs');
    await vi.waitFor(() => expect(onActed).toHaveBeenCalledOnce());
  });

  it('says the action did not go through when the server refuses it', async () => {
    const { onActed } = show(room(), 'acc-alice', ['en-US'], 409);
    await userEvent.click(screen.getByRole('button', { name: 'Start next run' }));
    expect((await screen.findByRole('alert')).textContent).toBe('The action did not go through. Try again.');
    expect(onActed).not.toHaveBeenCalled();
  });
});

describe('InGameScreen: run history (RSC-15)', () => {
  it('lists the runs oldest first with the duration of a finished run and "Now" with the time of the current one', () => {
    show(room(), 'acc-bob');
    const rows = within(screen.getByRole('region', { name: 'Run history' }))
      .getAllByRole('row')
      .slice(1);
    expect(rows).toHaveLength(2);
    expect(rows[0]?.textContent).toContain('Run 1');
    expect(rows[0]?.textContent).toContain('mmbaalh-12');
    expect(rows[0]?.textContent).toContain('6:41');
    expect(rows[1]?.textContent).toContain('mmbaalh-13');
    expect(rows[1]?.textContent).toContain('Now · 4:12');
    expect(rows[1]?.getAttribute('aria-current')).toBe('true');
  });

  it('shows how long the room has been open', () => {
    show(room(), 'acc-bob');
    expect(screen.getByText('Room open for 10:53')).toBeTruthy();
  });

  it('leaves out the room age and the durations it cannot know', () => {
    show(
      room({
        openedAt: undefined,
        runs: [
          { run: 1, gameName: 'mmbaalh-12' },
          { run: 2, gameName: 'mmbaalh-13' },
        ],
      }),
      'acc-bob',
    );
    expect(screen.queryByText(/Room open for/)).toBeNull();
    const rows = within(screen.getByRole('region', { name: 'Run history' }))
      .getAllByRole('row')
      .slice(1);
    expect(rows[0]?.textContent).toBe('Run 1mmbaalh-12');
    expect(rows[1]?.textContent).toBe('Run 2mmbaalh-13Now');
  });
});

describe('InGameScreen: leaving, closing and the language (RSC-08, RSC-24)', () => {
  it('offers Leave room to everyone and Close room to the host only', () => {
    show(room(), 'acc-bob');
    expect(screen.getByRole('button', { name: 'Leave room' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Close room' })).toBeNull();
    cleanup();
    show(room(), 'acc-alice');
    expect(screen.getByRole('button', { name: 'Close room' })).toBeTruthy();
  });

  it('is in Portuguese for a Portuguese browser', () => {
    show(room(), 'acc-alice', ['pt-BR']);
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Corrida 2');
    expect(screen.getByRole('button', { name: 'Iniciar próxima corrida' })).toBeTruthy();
    expect(screen.getByText('Confirmado pelo seu agente')).toBeTruthy();
    expect(screen.getByText('Sala aberta há 10:53')).toBeTruthy();
  });

  it('reaches the copy button, the next run and Leave room by keyboard, in that order', async () => {
    show(room(), 'acc-bob');
    await userEvent.tab();
    expect(document.activeElement?.textContent).toBe('Copy game name');
    await userEvent.tab();
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Run history');
    await userEvent.tab();
    expect(document.activeElement?.textContent).toBe('Leave room');
  });
});
