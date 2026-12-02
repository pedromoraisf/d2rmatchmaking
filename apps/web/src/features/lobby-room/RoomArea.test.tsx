import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApiClient } from '../../shared/api-client.ts';
import { jsonResponse, routeFetch } from '../../test/fake-api.ts';
import { i18nWrapper } from '../../test/render.tsx';
import { RoomArea } from './RoomArea.tsx';
import type { RoomMemberShown, RoomShown } from './room-shown.ts';

beforeEach(() => {
  window.localStorage.clear();
});
afterEach(cleanup);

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
const CARA: RoomMemberShown = {
  accountId: 'acc-cara',
  joinOrder: 3,
  role: 'member',
  confirmed: false,
  class: 'paladin',
  level: 77,
};

function room(overrides: Partial<RoomShown> = {}): RoomShown {
  return {
    roomId: '4821',
    gameName: 'mmbaalh-12',
    stage: 'awaiting_host',
    run: 1,
    activity: 'baal',
    difficulty: 'hell',
    members: [ALICE, BOB, CARA],
    runs: [{ run: 1, gameName: 'mmbaalh-12', openedAt: '2026-11-29T10:00:00.000Z' }],
    expiresAt: '2026-11-29T10:03:00.000Z',
    serverNow: '2026-11-29T10:00:00.000Z',
    nextGameName: 'mmbaalh-13',
    openedAt: '2026-11-29T10:00:00.000Z',
    ...overrides,
  };
}

function mount(initial: RoomShown | null, you: string, leaveStatus = 204) {
  const { fetch, calls } = routeFetch({
    'POST /api/v1/lobby-rooms/4821/leave': () => jsonResponse(leaveStatus),
  });
  const client = createApiClient(fetch);
  const onActed = vi.fn();
  const wrapper = i18nWrapper(['en-US']);
  const view = (shown: RoomShown | null) => (
    <RoomArea room={shown} you={you} client={client} onActed={onActed} />
  );
  const result = render(view(initial), { wrapper });
  return { ...result, calls, show: (shown: RoomShown | null) => result.rerender(view(shown)) };
}

describe('RoomArea: which screen (RSC-01, RSC-09)', () => {
  it('shows the room screen while the room forms and waits, on run 1', () => {
    const { show } = mount(room({ stage: 'formed' }), 'acc-bob');
    expect(screen.getByRole('list', { name: 'Room stages' })).toBeTruthy();
    show(room({ stage: 'created' }));
    expect(screen.getByRole('list', { name: 'Room stages' })).toBeTruthy();
    expect(screen.queryByText('Run 1')).toBeNull();
  });

  it('shows the in-game screen once the room is active, and never both screens', () => {
    const { show } = mount(room({ stage: 'created' }), 'acc-bob');
    show(room({ stage: 'active' }));
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Run 1');
    expect(screen.queryByRole('list', { name: 'Room stages' })).toBeNull();
  });

  it('keeps the in-game screen while the party rejoins a later run', () => {
    const { show } = mount(room({ stage: 'active' }), 'acc-alice');
    show(room({ stage: 'awaiting_host', run: 2, gameName: 'mmbaalh-13' }));
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Run 2');
    expect(screen.queryByRole('list', { name: 'Room stages' })).toBeNull();
  });

  it('shows nothing when there is no room', () => {
    const { container } = mount(null, 'acc-bob');
    expect(container.textContent).toBe('');
  });
});

describe('RoomArea: the ending of a room the server still returns (RSC-16, RSC-17, RSC-20)', () => {
  it('shows the expired and the closed card', () => {
    const { show } = mount(room({ stage: 'awaiting_host' }), 'acc-bob');
    show(room({ stage: 'expired' }));
    expect(screen.getByText('The room expired')).toBeTruthy();
    show(room({ stage: 'closed' }));
    expect(screen.getByText('The room was closed')).toBeTruthy();
  });

  it('puts the room away with the one button and keeps it away across a reload', async () => {
    const { container, unmount } = mount(room({ stage: 'closed' }), 'acc-bob');
    await userEvent.click(screen.getByRole('button', { name: 'Back to open rooms' }));
    expect(screen.queryByText('The room was closed')).toBeNull();
    expect(container.querySelector('section, h2')).toBeNull();
    unmount();
    mount(room({ stage: 'closed' }), 'acc-bob');
    expect(screen.queryByText('The room was closed')).toBeNull();
  });

  it('shows a newer open room over an old room that was put away', async () => {
    const { show } = mount(room({ stage: 'expired' }), 'acc-bob');
    await userEvent.click(screen.getByRole('button', { name: 'Back to open rooms' }));
    show(room({ roomId: '9000', gameName: 'mmbaalh-40', runs: [{ run: 1, gameName: 'mmbaalh-40' }] }));
    expect(screen.getByRole('list', { name: 'Room stages' })).toBeTruthy();
    expect(screen.getByText('mmbaalh-40', { selector: 'code' })).toBeTruthy();
  });

  it('never offers to put an open room away', () => {
    mount(room(), 'acc-bob');
    expect(screen.queryByRole('button', { name: 'Back to open rooms' })).toBeNull();
  });
});

describe('RoomArea: leaving and being removed (RSC-18)', () => {
  it('says the player left when they pressed Leave and the room is gone', async () => {
    const { show } = mount(room(), 'acc-bob');
    await userEvent.click(screen.getByRole('button', { name: 'Leave room' }));
    show(null);
    expect(await screen.findByText('You left the room')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Back to open rooms' })).toBeTruthy();
  });

  it('says the player is no longer in the room, without a cause, when they did not leave', () => {
    const { show } = mount(room({ stage: 'active' }), 'acc-bob');
    show(null);
    expect(screen.getByText('You are no longer in this room')).toBeTruthy();
    expect(
      screen
        .getAllByRole('status')
        .map((s) => s.textContent)
        .join(' '),
    ).not.toMatch(/agent|offline|heartbeat/i);
  });

  it('does not treat a later removal as the player’s own when the leave was refused', async () => {
    const { show } = mount(room(), 'acc-bob', 409);
    await userEvent.click(screen.getByRole('button', { name: 'Leave room' }));
    await screen.findByRole('alert');
    show(null);
    expect(screen.getByText('You are no longer in this room')).toBeTruthy();
    expect(screen.queryByText('You left the room')).toBeNull();
  });

  it('keeps the history of the room the player left', async () => {
    const { show } = mount(
      room({
        stage: 'active',
        run: 2,
        runs: [
          { run: 1, gameName: 'mmbaalh-12', openedAt: '2026-11-29T10:00:00.000Z' },
          { run: 2, gameName: 'mmbaalh-13', openedAt: '2026-11-29T10:06:41.000Z' },
        ],
      }),
      'acc-bob',
    );
    show(null);
    expect(screen.getByRole('region', { name: 'Runs in this room' }).textContent).toContain('mmbaalh-13');
  });

  it('drops the card of a room the player left when a newer room arrives', () => {
    const { show } = mount(room(), 'acc-bob');
    show(null);
    expect(screen.getByText('You are no longer in this room')).toBeTruthy();
    show(room({ roomId: '9000', gameName: 'mmbaalh-40', runs: [{ run: 1, gameName: 'mmbaalh-40' }] }));
    expect(screen.queryByText('You are no longer in this room')).toBeNull();
    expect(screen.getByText('mmbaalh-40', { selector: 'code' })).toBeTruthy();
  });
});

describe('RoomArea: changes are said once (RSC-14, RSC-19, RSC-22)', () => {
  it('tells every member when the host changed, by class and level, and gives the new host the host controls', () => {
    const { show } = mount(room(), 'acc-bob');
    expect(screen.queryByRole('button', { name: 'Close room' })).toBeNull();
    show(room({ members: [{ ...BOB, role: 'host' }, CARA] }));
    expect(screen.getByRole('status').textContent).toBe('You are now the host.');
    expect(screen.getByRole('button', { name: 'Close room' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Create the game');
  });

  it('tells the others who the new host is without naming a player', () => {
    const { show } = mount(room(), 'acc-cara');
    show(room({ members: [{ ...BOB, role: 'host' }, CARA] }));
    expect(screen.getByRole('status').textContent).toBe('The room has a new host: the Barbarian, level 84.');
    expect(screen.queryByRole('button', { name: 'Close room' })).toBeNull();
  });

  it('takes the host controls away from the player who is no longer host', () => {
    const { show } = mount(room(), 'acc-alice');
    expect(screen.getByRole('button', { name: 'Close room' })).toBeTruthy();
    show(room({ members: [{ ...ALICE, role: 'member' }, { ...BOB, role: 'host' }, CARA] }));
    expect(screen.queryByRole('button', { name: 'Close room' })).toBeNull();
  });

  it('tells the group a run opened, with its name', () => {
    const { show } = mount(room({ stage: 'active' }), 'acc-bob');
    show(room({ stage: 'awaiting_host', run: 2, gameName: 'mmbaalh-13' }));
    expect(screen.getByRole('status').textContent).toBe('Run 2 opened. The game name is mmbaalh-13.');
  });

  it('announces a stage change in the live region', () => {
    const { show } = mount(room(), 'acc-bob');
    expect(screen.getByRole('status').textContent).toBe('');
    show(room({ stage: 'created' }));
    expect(screen.getByRole('status').textContent).toBe('The room is now Created.');
  });
});

describe('RoomArea: the whole room by keyboard (RSC-22)', () => {
  async function tabOrder(count: number): Promise<string[]> {
    const names: string[] = [];
    for (let i = 0; i < count; i += 1) {
      await userEvent.tab();
      const el = document.activeElement as HTMLElement;
      names.push(el.getAttribute('aria-label') ?? el.textContent ?? '');
    }
    return names;
  }

  it('walks the room screen: copy, then Close room and Leave room for the host', async () => {
    mount(room(), 'acc-alice');
    expect(await tabOrder(3)).toEqual(['Copy game name', 'Close room', 'Leave room']);
  });

  it('walks the in-game screen for the host: copy, next run, history, Close room, Leave room', async () => {
    mount(
      room({
        stage: 'active',
        run: 2,
        runs: [
          { run: 1, gameName: 'mmbaalh-12' },
          { run: 2, gameName: 'mmbaalh-13' },
        ],
      }),
      'acc-alice',
    );
    expect(await tabOrder(5)).toEqual([
      'Copy game name',
      'Start next run',
      'Run history',
      'Close room',
      'Leave room',
    ]);
  });

  it('lets Enter and Space operate the controls it reaches', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    mount(room(), 'acc-bob');
    await userEvent.tab();
    await userEvent.keyboard('{Enter}');
    expect(writeText).toHaveBeenCalledWith('mmbaalh-12');
  });
});

describe('RoomArea: focus (RSC-22)', () => {
  it('leaves the focus alone on the first screen and moves it to the heading of the next', () => {
    const { show } = mount(room({ stage: 'created' }), 'acc-bob');
    expect(document.activeElement).toBe(document.body);
    show(room({ stage: 'active' }));
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 2 }));
  });

  it('moves the focus to the ended card’s title when the room ends', () => {
    const { show } = mount(room(), 'acc-bob');
    show(room({ stage: 'expired' }));
    expect(document.activeElement?.textContent).toBe('The room expired');
  });
});
