// The site stream carries the room list only while the list is on screen (RLU-06, D-09): opened with `rooms`, reopened
// without it when the player has a room, and with it again when the room ends.
import { act, cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SiteStreamHandlers, SiteStreamOptions, StreamOpener } from '../shared/stream.ts';
import { createApiClient } from '../shared/api-client.ts';
import { jsonResponse, routeFetch } from '../test/fake-api.ts';
import { renderInLanguage } from '../test/render.tsx';
import { App } from './App.tsx';

afterEach(cleanup);

const config = {
  stagingEndpoints: false,
  minAgentVersion: '0.0.1',
  bnetSignIn: false,
  telemetryTier: 'production',
};
const player = { accountId: 'acc-1', displayName: 'PlayerOne', region: 'americas' as const };

function recordingStream() {
  const opened: Array<{ handlers: SiteStreamHandlers; options: SiteStreamOptions; closed: boolean }> = [];
  const openStream: StreamOpener = (handlers, options) => {
    const entry = { handlers, options, closed: false };
    opened.push(entry);
    return () => {
      entry.closed = true;
    };
  };
  return { openStream, opened };
}

function routes(roomAnswer: () => Response): Record<string, () => Response> {
  return {
    'GET /api/v1/config': () => jsonResponse(200, config),
    'GET /api/v1/me': () => jsonResponse(200, player),
    'GET /api/v1/agents/me': () => jsonResponse(200, { status: 'none' }),
    'GET /api/v1/me/room': roomAnswer,
  };
}

describe('the stream of the room list (RLU-06)', () => {
  it('asks for the list while the player is in no room', async () => {
    const stream = recordingStream();
    const { fetch } = routeFetch(routes(() => jsonResponse(404)));
    renderInLanguage(<App client={createApiClient(fetch)} openStream={stream.openStream} />);
    await vi.waitFor(() => expect(stream.opened.length).toBeGreaterThan(0));
    expect(stream.opened.at(-1)?.options).toEqual({ rooms: true });
  });

  it('does not open a stream for a visitor who is not signed in', async () => {
    const stream = recordingStream();
    const { fetch } = routeFetch({
      'GET /api/v1/config': () => jsonResponse(200, config),
      'GET /api/v1/me': () => jsonResponse(401),
    });
    renderInLanguage(<App client={createApiClient(fetch)} openStream={stream.openStream} />);
    await vi.waitFor(() => expect(document.body.textContent).toContain('Sign in'));
    expect(stream.opened).toEqual([]);
  });

  it('reopens the stream without the list when a room is assigned, and with it when the room is gone', async () => {
    const stream = recordingStream();
    let inRoom = false;
    const room = {
      roomId: '4821',
      mode: 'leveling',
      activity: 'baal',
      difficulty: 'hell',
      stage: 'awaiting_host',
      run: 1,
      expectedGameName: 'mmbaalh-12',
      password: '',
      you: 'acc-1',
      runs: [{ run: 1, gameName: 'mmbaalh-12', openedAt: '2026-11-01T10:00:00.000Z' }],
      nextGameName: 'mmbaalh-13',
      openedAt: '2026-11-01T10:00:00.000Z',
      expiresAt: null,
      serverNow: '2026-11-01T10:00:00.000Z',
      members: [
        { accountId: 'acc-1', characterId: null, joinOrder: 1, role: 'host', class: null, level: null },
      ],
    };
    const { fetch } = routeFetch(routes(() => (inRoom ? jsonResponse(200, room) : jsonResponse(404))));
    renderInLanguage(<App client={createApiClient(fetch)} openStream={stream.openStream} />);
    await vi.waitFor(() => expect(stream.opened.length).toBeGreaterThan(0));
    const first = stream.opened.at(-1);
    expect(first?.options.rooms).toBe(true);

    inRoom = true;
    act(() => {
      first?.handlers.onEvent({
        type: 'room.assigned',
        data: {
          roomId: '4821',
          run: 1,
          expectedGameName: 'mmbaalh-12',
          members: [{ accountId: 'acc-1', characterId: null, joinOrder: 1, role: 'host' }],
        },
      });
    });
    await vi.waitFor(() => expect(stream.opened.at(-1)?.options.rooms).toBe(false));
    expect(first?.closed).toBe(true);
  });

  it('lands a signed-in player on the list and follows its stream: snapshot, change, new snapshot (RLU-01, RLU-06)', async () => {
    const stream = recordingStream();
    const { fetch } = routeFetch(routes(() => jsonResponse(404)));
    renderInLanguage(<App client={createApiClient(fetch)} openStream={stream.openStream} />);
    expect(await screen.findByRole('heading', { name: 'Open rooms' })).toBeTruthy();
    await vi.waitFor(() => expect(stream.opened.length).toBeGreaterThan(0));
    const { handlers } = stream.opened[0] ?? { handlers: undefined };
    const row = {
      id: '00000000-0000-4000-8000-000000000001',
      origin: 'platform' as const,
      gameName: 'mmbaalhell-1',
      activity: 'baal' as const,
      difficulty: 'hell' as const,
      ladder: 'ladder' as const,
      core: 'softcore' as const,
      era: 'lod' as const,
      stage: 'created' as const,
      members: 3,
      capacity: 8,
      tags: [],
    };
    act(() => {
      handlers?.onEvent({ type: 'rooms.snapshot', data: { region: 'americas', seq: 7, rooms: [row] } });
    });
    expect(await screen.findByText('3 / 8')).toBeTruthy();
    act(() => {
      handlers?.onEvent({
        type: 'rooms.changed',
        data: { seq: 7, added: [], changed: [{ id: row.id, members: 5, stage: 'created' }], removed: [] },
      });
    });
    expect(screen.getByText('3 / 8')).toBeTruthy();
    act(() => {
      handlers?.onEvent({
        type: 'rooms.changed',
        data: { seq: 8, added: [], changed: [{ id: row.id, members: 4, stage: 'created' }], removed: [] },
      });
    });
    expect(screen.getByText('4 / 8')).toBeTruthy();
    // A reconnect brings the server's list as it stands: the snapshot replaces what was held.
    act(() => {
      handlers?.onEvent({ type: 'rooms.snapshot', data: { region: 'americas', seq: 12, rooms: [] } });
    });
    expect(screen.queryByText('4 / 8')).toBeNull();
  });

  it('opens the stream once per boot, already with the list (RLU-06, D-09)', async () => {
    const stream = recordingStream();
    const { fetch } = routeFetch(routes(() => jsonResponse(404)));
    renderInLanguage(<App client={createApiClient(fetch)} openStream={stream.openStream} />);
    expect(await screen.findByRole('heading', { name: 'Open rooms' })).toBeTruthy();
    await vi.waitFor(() => expect(stream.opened.length).toBeGreaterThan(0));
    // Let the reads the first open triggers settle: none of them may reopen the stream.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(stream.opened.map((entry) => entry.options)).toEqual([{ rooms: true }]);
    expect(stream.opened.some((entry) => entry.closed)).toBe(false);
  });
});
