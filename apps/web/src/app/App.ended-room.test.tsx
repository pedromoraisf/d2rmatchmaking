// A player whose newest room has ended is on the room list, told so (ERL-01 … ERL-04): the list, its filters, "Create a
// room" and quick match show with the list stream, whether or not the ended card was put away.
import { act, cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import type { SiteStreamHandlers, SiteStreamOptions, StreamOpener } from '../shared/stream.ts';
import { createApiClient } from '../shared/api-client.ts';
import { jsonResponse, routeFetch } from '../test/fake-api.ts';
import { renderInLanguage } from '../test/render.tsx';
import { App } from './App.tsx';

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

const CONFIG = {
  stagingEndpoints: false,
  minAgentVersion: '0.0.1',
  bnetSignIn: false,
  telemetryTier: 'production',
};
const PLAYER = { accountId: 'acc-1', displayName: 'PlayerOne', region: 'americas' as const };
const SORC = {
  id: 'c-sorc',
  name: 'Sorc',
  class: 'sorceress',
  level: 80,
  hardcore: false,
  ladder: 'ladder',
  era: 'lod',
  unlockedDifficulties: ['normal', 'nightmare', 'hell'],
  readAt: '2026-11-10T12:00:00.000Z',
};
const AGENT = {
  status: 'paired',
  agentId: 'ag-1',
  online: true,
  gameRunning: true,
  screen: 'CHARACTER_SELECT',
  lastSeenAt: '2026-11-10T12:00:00.000Z',
};
const room = (stage: string) => ({
  roomId: '00000000-0000-4000-8000-000000000001',
  mode: 'leveling',
  activity: 'baal',
  difficulty: 'hell',
  stage,
  run: 1,
  expectedGameName: 'mmbaalhell-1',
  password: '',
  you: 'acc-1',
  runs: [{ run: 1, gameName: 'mmbaalhell-1', openedAt: '2026-11-01T10:00:00.000Z' }],
  nextGameName: 'mmbaalhell-2',
  openedAt: '2026-11-01T10:00:00.000Z',
  expiresAt: null,
  serverNow: '2026-11-01T10:00:00.000Z',
  members: [
    { accountId: 'acc-1', characterId: 'c-sorc', joinOrder: 1, role: 'host', class: null, level: null },
  ],
});
const NOTICE =
  'You have no open room: your last room has ended. Join a room from the list, create one or use quick match.';

function setup(stage: string) {
  const opened: Array<{ handlers: SiteStreamHandlers; options: SiteStreamOptions }> = [];
  const openStream: StreamOpener = (handlers, options) => {
    opened.push({ handlers, options: options ?? { rooms: false } });
    return () => undefined;
  };
  const api = routeFetch({
    'GET /api/v1/config': () => jsonResponse(200, CONFIG),
    'GET /api/v1/me': () => jsonResponse(200, PLAYER),
    'GET /api/v1/agents/me': () => jsonResponse(200, AGENT),
    'GET /api/v1/me/characters': () => jsonResponse(200, { characters: [SORC] }),
    'GET /api/v1/me/room': () => jsonResponse(200, room(stage)),
    'GET /api/v1/queue/tickets/me': () => jsonResponse(200, { ticket: null }),
    'GET /api/v1/ready-checks/me': () => jsonResponse(204),
  });
  renderInLanguage(<App client={createApiClient(api.fetch)} openStream={openStream} />);
  return {
    opened,
    snapshot: async () => {
      await waitFor(() => expect(opened.at(-1)?.options.rooms).toBe(true));
      act(() => {
        opened.at(-1)?.handlers.onEvent({
          type: 'rooms.snapshot',
          data: { region: 'americas', seq: 1, rooms: [] },
        } as never);
      });
    },
  };
}

describe('the room list after an ended room (ERL-01 … ERL-04)', () => {
  it.each(['closed', 'expired'])('shows the list, its tools and the notice for a %s room', async (stage) => {
    const screenUnderTest = setup(stage);
    expect(await screen.findByRole('heading', { name: 'Open rooms' })).toBeTruthy();
    await screenUnderTest.snapshot();
    expect(screen.getByRole('region', { name: 'Filters' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Create a room' }).length).toBeGreaterThan(0);
    const quick = screen.getAllByRole('button', { name: 'Quick match' })[0];
    expect(quick).toHaveProperty('disabled', false);
    expect(screen.getByText(NOTICE).getAttribute('role')).toBe('status');
  });

  it('treats the player as free: "Create a room" opens its form', async () => {
    const user = userEvent.setup();
    const screenUnderTest = setup('closed');
    await screen.findByRole('heading', { name: 'Open rooms' });
    await screenUnderTest.snapshot();
    const create = screen.getAllByRole('button', { name: 'Create a room' })[0] as HTMLElement;
    await user.click(create);
    expect(await screen.findByRole('dialog', { name: 'Create a room' })).toBeTruthy();
    expect(screen.queryByText('You are already in a room')).toBeNull();
  });

  it('keeps the list and the notice after the ended room is put away', async () => {
    const user = userEvent.setup();
    setup('closed');
    await user.click(await screen.findByRole('button', { name: 'Back to open rooms' }));
    expect(screen.getByRole('heading', { name: 'Open rooms' })).toBeTruthy();
    expect(screen.getByText(NOTICE)).toBeTruthy();
  });

  it('shows the room screen, no list and no notice, for an open room', async () => {
    setup('awaiting_host');
    await screen.findByText('mmbaalhell-1');
    expect(screen.queryByRole('heading', { name: 'Open rooms' })).toBeNull();
    expect(screen.queryByText(NOTICE)).toBeNull();
  });
});
