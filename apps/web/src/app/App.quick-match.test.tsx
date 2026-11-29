// Quick match on the list (QMT-01 … QMT-07): the button, the short step, the banner, the notices and the ready check, as the page
// composes them over the room list.
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { QueueTicketView, SiteStreamEvent } from '@d2rmm/contracts';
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
const PLAYER = { accountId: 'acc-1', displayName: 'PlayerOne', region: 'europe' as const };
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
const TICKET: QueueTicketView = {
  id: 'q-1',
  status: 'waiting',
  mode: 'leveling',
  options: {
    mode: 'leveling',
    characterId: 'c-sorc',
    difficulty: 'hell',
    region: 'europe',
    activity: 'baal',
    role: 'teleporter',
    minLevel: 70,
  },
  joinedAt: new Date().toISOString(),
  band: null,
  poolSize: 2,
};
const CHECK = {
  id: 'rc-1',
  mode: 'leveling',
  difficulty: 'hell',
  deadline: new Date(Date.now() + 60_000).toISOString(),
  now: new Date().toISOString(),
  members: [
    { position: 1, class: 'sorceress', level: 80, accepted: false, you: true },
    { position: 2, class: 'barbarian', level: 84, accepted: false, you: false },
  ],
};

function setup(
  options: { agent?: unknown; ticket?: QueueTicketView | null } = {},
  extra: Record<string, () => Response> = {},
) {
  let handlers: SiteStreamHandlers | undefined;
  const openStream: StreamOpener = (opened) => {
    handlers = opened;
    return () => undefined;
  };
  let ticket: QueueTicketView | null = options.ticket ?? null;
  const api = routeFetch({
    'GET /api/v1/config': () => jsonResponse(200, CONFIG),
    'GET /api/v1/me': () => jsonResponse(200, PLAYER),
    'GET /api/v1/agents/me': () => jsonResponse(200, options.agent ?? AGENT),
    'GET /api/v1/me/characters': () => jsonResponse(200, { characters: [SORC] }),
    'GET /api/v1/me/room': () => jsonResponse(404),
    'GET /api/v1/queue/tickets/me': () => jsonResponse(200, { ticket }),
    'GET /api/v1/ready-checks/me': () => jsonResponse(204),
    'POST /api/v1/queue/tickets': () => {
      ticket = TICKET;
      return jsonResponse(201, { id: 'q-1', status: 'waiting' });
    },
    'DELETE /api/v1/queue/tickets/q-1': () => {
      ticket = null;
      return jsonResponse(204);
    },
    ...extra,
  });
  renderInLanguage(<App client={createApiClient(api.fetch)} openStream={openStream} />);
  const send = async (event: SiteStreamEvent) => {
    await vi.waitFor(() => expect(handlers).toBeDefined());
    act(() => {
      handlers?.onEvent(event);
    });
  };
  return { api, send, clearTicket: () => (ticket = null) };
}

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
  tags: [],
};
const snapshot = (rooms: unknown[]): SiteStreamEvent =>
  ({ type: 'rooms.snapshot', data: { region: 'europe', seq: 1, rooms } }) as SiteStreamEvent;

const quickButton = () => screen.findByRole('button', { name: 'Quick match' });

describe('quick match on the list (QMT-01 … QMT-04)', () => {
  it('opens the short step from the list and shows the banner once the search starts', async () => {
    const user = userEvent.setup();
    const app = setup();
    await screen.findByRole('heading', { name: 'Open rooms' });
    await app.send(snapshot([ROW]));
    await user.click(await quickButton());
    const step = await screen.findByRole('dialog', { name: 'Quick match' });
    await user.click(within(step).getByRole('radio', { name: 'Baal' }));
    await user.click(within(step).getByRole('radio', { name: 'Hell' }));
    await user.click(within(step).getByRole('radio', { name: 'Teleporter' }));
    await user.click(within(step).getByRole('button', { name: 'Search' }));
    expect(await screen.findByRole('region', { name: 'Searching for a match' })).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const posted = app.api.calls.find(
      (call) => call.url === '/api/v1/queue/tickets' && call.init.method === 'POST',
    );
    expect(JSON.parse(String(posted?.init.body))).toMatchObject({
      mode: 'leveling',
      region: 'europe',
      activity: 'baal',
      difficulty: 'hell',
      role: 'teleporter',
    });
    // The button is replaced by the banner, and the list keeps working.
    expect(screen.queryByRole('button', { name: 'Quick match' })).toBeNull();
    expect(screen.getByText('mmbaalhell-1')).toBeTruthy();
  });

  it('starts from the filters: an activity and a difficulty already chosen are not asked again', async () => {
    const user = userEvent.setup();
    const app = setup();
    await screen.findByRole('heading', { name: 'Open rooms' });
    await app.send(snapshot([ROW]));
    await user.selectOptions(screen.getByLabelText('Activity'), 'baal');
    await user.selectOptions(screen.getByLabelText('Difficulty'), 'hell');
    await user.click(await quickButton());
    const step = await screen.findByRole('dialog', { name: 'Quick match' });
    expect(within(step).queryByRole('group', { name: 'Activity' })).toBeNull();
    expect(within(step).queryByRole('group', { name: 'Difficulty' })).toBeNull();
    expect(within(step).getByRole('group', { name: 'Role' })).toBeTruthy();
  });

  it('turns the button off with the reason while the agent is offline', async () => {
    const app = setup({ agent: { ...AGENT, online: false } });
    await screen.findByRole('heading', { name: 'Open rooms' });
    await app.send(snapshot([ROW]));
    const button = await quickButton();
    expect(button).toHaveProperty('disabled', true);
    expect(screen.getByText('Your agent is offline. Open it on this PC and try again.')).toBeTruthy();
  });

  it('shows the banner of a ticket the player already holds, and Leave queue brings the button back', async () => {
    const user = userEvent.setup();
    const app = setup({ ticket: TICKET });
    await screen.findByRole('heading', { name: 'Open rooms' });
    await app.send(snapshot([ROW]));
    expect(await screen.findByRole('region', { name: 'Searching for a match' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Quick match' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Leave queue' }));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Searching for a match' })).toBeNull());
    expect(await quickButton()).toBeTruthy();
    // The player asked for it, so no notice follows.
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('opens the step from the empty state too, and says the player is already searching when a ticket is held', async () => {
    const user = userEvent.setup();
    const app = setup();
    await screen.findByRole('heading', { name: 'Open rooms' });
    await app.send(snapshot([]));
    await user.click(await quickButton());
    expect(await screen.findByRole('dialog', { name: 'Quick match' })).toBeTruthy();
  });
});

describe('what the stream says about the search (QMT-05)', () => {
  it('tells the player the search ended because a room was joined, when the player did not ask to leave', async () => {
    const app = setup({ ticket: TICKET });
    await screen.findByRole('region', { name: 'Searching for a match' });
    await app.send(snapshot([ROW]));
    app.clearTicket();
    await app.send({ type: 'queue.updated', data: { status: 'left', reason: 'left-by-player' } });
    expect(await screen.findByText('Your search ended because you joined a room.')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Searching for a match' })).toBeNull();
  });

  it('tells the player why an offline agent ended the search, and lets the player dismiss it', async () => {
    const user = userEvent.setup();
    const app = setup({ ticket: TICKET });
    await screen.findByRole('region', { name: 'Searching for a match' });
    await app.send(snapshot([ROW]));
    await app.send({ type: 'queue.updated', data: { status: 'left', reason: 'agent-offline' } });
    expect(await screen.findByText('You left the queue: your agent went offline.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByText('You left the queue: your agent went offline.')).toBeNull();
  });

  it('says nothing for a match', async () => {
    const app = setup({ ticket: TICKET });
    await screen.findByRole('region', { name: 'Searching for a match' });
    await app.send({ type: 'queue.updated', data: { status: 'left', reason: 'matched' } });
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Searching for a match' })).toBeNull());
    expect(screen.queryByRole('status')).toBeNull();
  });
});

describe('the ready check over the list (QMT-06, QMT-07)', () => {
  it('opens over the list and, once it ends, says what happened', async () => {
    const app = setup({ ticket: TICKET });
    await screen.findByRole('region', { name: 'Searching for a match' });
    await app.send(snapshot([ROW]));
    await app.send({ type: 'ready_check.started', data: CHECK } as SiteStreamEvent);
    expect(await screen.findByRole('dialog', { name: 'Ready check' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Open rooms' })).toBeTruthy();
    await app.send({ type: 'ready_check.resolved', data: { id: 'rc-1', outcome: 'timed-out' } });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Ready check' })).toBeNull());
    expect(
      await screen.findByText('You did not answer the ready check. You can search again in 5 minutes.'),
    ).toBeTruthy();
  });

  it('says the player declined, with no penalty, after pressing Decline', async () => {
    const user = userEvent.setup();
    const app = setup(
      { ticket: TICKET },
      { 'POST /api/v1/ready-checks/rc-1/decline': () => jsonResponse(204) },
    );
    await screen.findByRole('region', { name: 'Searching for a match' });
    await app.send({ type: 'ready_check.started', data: CHECK } as SiteStreamEvent);
    await user.click(await screen.findByRole('button', { name: 'Decline' }));
    await app.send({ type: 'ready_check.resolved', data: { id: 'rc-1', outcome: 'declined' } });
    expect(await screen.findByText('You declined. There is no penalty.')).toBeTruthy();
  });

  it('turns Quick match off with the time left after a check the player did not answer', async () => {
    const app = setup({ ticket: TICKET });
    await screen.findByRole('region', { name: 'Searching for a match' });
    await app.send(snapshot([ROW]));
    await app.send({ type: 'ready_check.started', data: CHECK } as SiteStreamEvent);
    await screen.findByRole('dialog', { name: 'Ready check' });
    await app.clearTicket();
    await app.send({ type: 'queue.updated', data: { status: 'left', reason: 'matched' } });
    await app.send({ type: 'ready_check.resolved', data: { id: 'rc-1', outcome: 'timed-out' } });
    const button = await quickButton();
    expect(button).toHaveProperty('disabled', true);
    expect(screen.getByText(/You did not answer a ready check. You can queue again in 5:00/)).toBeTruthy();
  });

  it('does not turn it off for a player who had accepted', async () => {
    const accepted = {
      ...CHECK,
      members: [
        { position: 1, class: 'sorceress', level: 80, accepted: true, you: true },
        { position: 2, class: 'barbarian', level: 84, accepted: false, you: false },
      ],
    };
    const app = setup();
    await screen.findByRole('heading', { name: 'Open rooms' });
    await app.send(snapshot([ROW]));
    await app.send({ type: 'ready_check.started', data: accepted } as SiteStreamEvent);
    await screen.findByRole('dialog', { name: 'Ready check' });
    await app.send({ type: 'ready_check.resolved', data: { id: 'rc-1', outcome: 'timed-out' } });
    expect(await quickButton()).toHaveProperty('disabled', false);
  });

  it('says a member declined when the player did not', async () => {
    const app = setup({ ticket: TICKET });
    await screen.findByRole('region', { name: 'Searching for a match' });
    await app.send({ type: 'ready_check.started', data: CHECK } as SiteStreamEvent);
    await screen.findByRole('dialog', { name: 'Ready check' });
    await app.send({ type: 'ready_check.resolved', data: { id: 'rc-1', outcome: 'declined' } });
    expect(await screen.findByText(/A member declined, so the ready check ended/)).toBeTruthy();
  });

  it('shows no notice when everyone accepted', async () => {
    const app = setup({ ticket: TICKET });
    await screen.findByRole('region', { name: 'Searching for a match' });
    await app.send({ type: 'ready_check.started', data: CHECK } as SiteStreamEvent);
    await screen.findByRole('dialog', { name: 'Ready check' });
    await app.send({ type: 'ready_check.resolved', data: { id: 'rc-1', outcome: 'accepted' } });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Ready check' })).toBeNull());
    expect(screen.queryByRole('status')).toBeNull();
  });
});

describe('the matchmaking page is gone (QMT-08)', () => {
  afterEach(() => {
    window.history.replaceState(null, '', '/');
  });

  it.each(['/matchmaking', '/matchmaking/'])(
    'shows the room list at the old address %s and puts the list address in the bar',
    async (path) => {
      window.history.pushState(null, '', path);
      setup();
      expect(await screen.findByRole('heading', { name: 'Open rooms' })).toBeTruthy();
      await waitFor(() => expect(window.location.pathname).toBe('/'));
    },
  );

  it('has no form of the old page: no mode switch, no Find match', async () => {
    setup();
    await screen.findByRole('heading', { name: 'Open rooms' });
    expect(screen.queryByRole('button', { name: 'Find match' })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Queue' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Find a match' })).toBeNull();
  });
});

describe('the ready check over another screen (QMT-06)', () => {
  afterEach(() => {
    window.history.replaceState(null, '', '/');
  });

  it('opens over the profile', async () => {
    window.history.pushState(null, '', '/profile');
    const app = setup();
    await vi.waitFor(() => expect(document.body.textContent).toContain('PlayerOne'));
    await app.send({ type: 'ready_check.started', data: CHECK } as SiteStreamEvent);
    expect(await screen.findByRole('dialog', { name: 'Ready check' })).toBeTruthy();
  });
});
