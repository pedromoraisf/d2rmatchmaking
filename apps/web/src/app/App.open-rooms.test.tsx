// Creating and joining from the list (OPW-01, OPW-03): the page passes the client, the agent and the room state to the list, and a
// room that was created or joined takes the player to the room screen.
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SiteStreamHandlers, StreamOpener } from '../shared/stream.ts';
import { createApiClient } from '../shared/api-client.ts';
import { jsonResponse, routeFetch } from '../test/fake-api.ts';
import { renderInLanguage } from '../test/render.tsx';
import { App } from './App.tsx';

afterEach(cleanup);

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
const ROW = {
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
  tags: ['teleporter' as const],
};
const ROOM = {
  roomId: ROW.id,
  mode: 'leveling',
  activity: 'baal',
  difficulty: 'hell',
  stage: 'awaiting_host',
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
    { accountId: 'acc-1', characterId: 'c-sorc', joinOrder: 2, role: 'member', class: null, level: null },
  ],
};

function setup(extra: Record<string, () => Response> = {}) {
  let handlers: SiteStreamHandlers | undefined;
  const openStream: StreamOpener = (opened) => {
    handlers = opened;
    return () => undefined;
  };
  let inRoom = false;
  const api = routeFetch({
    'GET /api/v1/config': () => jsonResponse(200, CONFIG),
    'GET /api/v1/me': () => jsonResponse(200, PLAYER),
    'GET /api/v1/agents/me': () => jsonResponse(200, AGENT),
    'GET /api/v1/me/characters': () => jsonResponse(200, { characters: [SORC] }),
    'GET /api/v1/me/room': () => (inRoom ? jsonResponse(200, ROOM) : jsonResponse(404)),
    'GET /api/v1/queue/tickets/me': () => jsonResponse(200, { ticket: null }),
    'GET /api/v1/ready-checks/me': () => jsonResponse(204),
    ...extra,
  });
  renderInLanguage(<App client={createApiClient(api.fetch)} openStream={openStream} />);
  return {
    api,
    enter: () => {
      inRoom = true;
    },
    snapshot: async (rooms: unknown[]) => {
      await vi.waitFor(() => expect(handlers).toBeDefined());
      act(() => {
        handlers?.onEvent({
          type: 'rooms.snapshot',
          data: { region: 'americas', seq: 1, rooms },
        } as never);
      });
    },
  };
}

describe('the list creates and joins rooms (OPW-01, OPW-03)', () => {
  it('joins a room from its row and shows the room screen', async () => {
    const user = userEvent.setup();
    const screenUnderTest = setup({
      'POST /api/v1/rooms/00000000-0000-4000-8000-000000000001/join': () => jsonResponse(200, ROOM),
    });
    await screen.findByRole('heading', { name: 'Open rooms' });
    await screenUnderTest.snapshot([ROW]);
    expect(await screen.findByText('Teleporter')).toBeTruthy();
    const join = await screen.findByRole('button', { name: 'Join mmbaalhell-1' });
    await waitFor(() => expect(join).toHaveProperty('disabled', false));
    screenUnderTest.enter();
    await user.click(join);
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Open rooms' })).toBeNull());
    const posted = screenUnderTest.api.calls.find((call) => call.init.method === 'POST');
    expect(JSON.parse(String(posted?.init.body))).toStrictEqual({ characterId: 'c-sorc' });
  });

  it('creates a room from the head button and shows the room screen', async () => {
    const user = userEvent.setup();
    const screenUnderTest = setup({ 'POST /api/v1/rooms': () => jsonResponse(201, ROOM) });
    await screen.findByRole('heading', { name: 'Open rooms' });
    await screenUnderTest.snapshot([ROW]);
    await user.click(await screen.findByRole('button', { name: 'Create a room' }));
    const form = await screen.findByRole('dialog', { name: 'Create a room' });
    await user.click(within(form).getByRole('radio', { name: 'Baal' }));
    await user.click(within(form).getByRole('radio', { name: 'Hell' }));
    const create = within(form).getByRole('button', { name: 'Create' });
    await waitFor(() => expect(create).toHaveProperty('disabled', false));
    screenUnderTest.enter();
    await user.click(create);
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Open rooms' })).toBeNull());
  });

  it('opens the form from the empty state', async () => {
    const user = userEvent.setup();
    const screenUnderTest = setup();
    await screen.findByRole('heading', { name: 'Open rooms' });
    await screenUnderTest.snapshot([]);
    const calls = await screen.findAllByRole('button', { name: 'Create a room' });
    await user.click(calls[calls.length - 1] as HTMLElement);
    expect(await screen.findByRole('dialog', { name: 'Create a room' })).toBeTruthy();
  });
});
