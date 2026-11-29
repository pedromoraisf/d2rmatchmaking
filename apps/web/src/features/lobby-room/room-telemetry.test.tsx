import { cleanup, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ApiResult } from '../../shared/api-client.ts';
import { createApiClient } from '../../shared/api-client.ts';
import { jsonResponse, routeFetch } from '../../test/fake-api.ts';
import { renderInLanguage } from '../../test/render.tsx';
import { InGameScreen } from './InGameScreen.tsx';
import { RoomScreen } from './RoomScreen.tsx';
import type { RoomShown } from './room-shown.ts';

// The traced actions the screens run (AGENTS.md rule 10, RSC-08, RSC-26): the names are the F1 names, the copy button and
// the screen change add no span, and rendering a screen makes no request.
const traced = vi.hoisted(() => [] as string[]);

vi.mock('../../shared/telemetry.ts', () => ({
  tracedAction: async <T,>(name: string, run: () => Promise<ApiResult<T>>) => {
    traced.push(name);
    return run();
  },
}));

afterEach(() => {
  cleanup();
  traced.length = 0;
});

const base: RoomShown = {
  roomId: '4821',
  gameName: 'mmbaalh-12',
  stage: 'active',
  run: 1,
  activity: 'baal',
  difficulty: 'hell',
  members: [
    { accountId: 'acc-alice', joinOrder: 1, role: 'host', confirmed: true, class: 'sorceress', level: 91 },
    { accountId: 'acc-bob', joinOrder: 2, role: 'member', confirmed: true, class: 'barbarian', level: 84 },
  ],
  runs: [{ run: 1, gameName: 'mmbaalh-12' }],
  expiresAt: null,
  serverNow: '2026-11-29T10:00:00.000Z',
  nextGameName: 'mmbaalh-13',
  openedAt: '2026-11-29T10:00:00.000Z',
};

function clientWith() {
  const { fetch, calls } = routeFetch({
    'POST /api/v1/lobby-rooms/4821/runs': () => jsonResponse(204),
    'POST /api/v1/lobby-rooms/4821/leave': () => jsonResponse(204),
    'POST /api/v1/lobby-rooms/4821/close': () => jsonResponse(204),
  });
  return { client: createApiClient(fetch), calls };
}

type Client = ReturnType<typeof createApiClient>;
const roomScreen = (room: RoomShown, you: string, client: Client) => (
  <RoomScreen room={room} you={you} client={client} onActed={vi.fn()} />
);
const inGameScreen = (room: RoomShown, you: string, client: Client) => (
  <InGameScreen room={room} you={you} client={client} onActed={vi.fn()} />
);

describe('room screens: telemetry and requests', () => {
  it('opens each screen with no request and no span', () => {
    const { client, calls } = clientWith();
    renderInLanguage(roomScreen({ ...base, stage: 'awaiting_host' }, 'acc-alice', client));
    cleanup();
    renderInLanguage(inGameScreen(base, 'acc-alice', client));
    expect(calls).toHaveLength(0);
    expect(traced).toEqual([]);
  });

  it('traces Leave room, Close room and Start next run under their F1 names, and nothing else', async () => {
    const { client, calls } = clientWith();
    renderInLanguage(inGameScreen(base, 'acc-alice', client));
    await userEvent.click(screen.getByRole('button', { name: 'Start next run' }));
    await userEvent.click(screen.getByRole('button', { name: 'Close room' }));
    await userEvent.click(
      within(screen.getByRole('dialog', { name: 'Close the room?' })).getByRole('button', {
        name: 'Close room',
      }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Leave room' }));
    await vi.waitFor(() => expect(traced).toHaveLength(3));
    expect(traced).toEqual(['web.action.next-run', 'web.action.close-room', 'web.action.leave-room']);
    expect(calls.map((call) => `${call.init.method} ${call.url}`)).toEqual([
      'POST /api/v1/lobby-rooms/4821/runs',
      'POST /api/v1/lobby-rooms/4821/close',
      'POST /api/v1/lobby-rooms/4821/leave',
    ]);
  });

  it('copying the game name adds no span and no request', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
      configurable: true,
    });
    const { client, calls } = clientWith();
    renderInLanguage(roomScreen({ ...base, stage: 'created' }, 'acc-bob', client));
    await userEvent.click(screen.getByRole('button', { name: 'Copy game name' }));
    expect(traced).toEqual([]);
    expect(calls).toHaveLength(0);
  });
});
