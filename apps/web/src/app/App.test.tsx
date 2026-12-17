import { act, cleanup, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Member } from '@d2rmm/contracts';
import type { SiteStreamHandlers, StreamOpener } from '../shared/stream.ts';
import { createApiClient, type Fetcher } from '../shared/api-client.ts';
import { jsonResponse, routeFetch } from '../test/fake-api.ts';
import { renderInLanguage } from '../test/render.tsx';
import { AGENT_PRESENCE_REREAD_MS, App } from './App.tsx';

afterEach(cleanup);

/** The stage the room screen marks as current in its stepper, or null when no room screen is shown. */
function currentStage(): string | null {
  const step = document.querySelector('ol[aria-label="Room stages"] [aria-current="step"]');
  return step?.children[1]?.textContent ?? null;
}

const config = {
  stagingEndpoints: true,
  minAgentVersion: '0.0.1',
  bnetSignIn: false,
  telemetryTier: 'production',
};
const player = { accountId: 'acc-1', displayName: 'PlayerOne', region: 'americas' as const };
const pairedAgent = {
  status: 'paired',
  agentId: 'agent-1',
  online: false,
  gameRunning: false,
  screen: 'UNKNOWN',
  lastSeenAt: '2026-10-31T01:00:00Z',
};
const member: Member = { accountId: 'acc-1', characterId: null, joinOrder: 1, role: 'host' };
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
  members: [{ ...member, class: null, level: null }],
};

// Captures the handlers App hands to the stream, so a test plays the server's events.
function fakeStream() {
  const seen: { handlers?: SiteStreamHandlers; closed: number } = { closed: 0 };
  const openStream: StreamOpener = (handlers) => {
    seen.handlers = handlers;
    return () => {
      seen.closed += 1;
    };
  };
  return { openStream, seen };
}

async function playEvent(
  stream: ReturnType<typeof fakeStream>,
  event: Parameters<SiteStreamHandlers['onEvent']>[0],
) {
  await vi.waitFor(() => expect(stream.seen.handlers).toBeDefined());
  act(() => {
    stream.seen.handlers?.onEvent(event);
  });
}

// Opens the stream the way the browser does: the site reads the room again at once.
async function streamOpens(stream: ReturnType<typeof fakeStream>) {
  await vi.waitFor(() => expect(stream.seen.handlers).toBeDefined());
  act(() => {
    stream.seen.handlers?.onOpen();
  });
}

// Answers the room reads in call order: `answers[n]` answers read n + 1 at once. A read past the list is held until
// `release` answers the oldest held read. Every other URL goes through routeFetch.
function scriptedRoomReads(routes: Record<string, () => Response>, answers: Array<() => Response>) {
  const base = routeFetch(routes);
  const held: Array<(response: Response) => void> = [];
  let reads = 0;
  const fetch: Fetcher = (url, init) => {
    if (url !== '/api/v1/me/room') {
      return base.fetch(url, init);
    }
    reads += 1;
    const answer = answers[reads - 1];
    if (answer !== undefined) {
      return Promise.resolve(answer());
    }
    return new Promise<Response>((resolve) => {
      held.push(resolve);
    });
  };
  return {
    fetch,
    reads: () => reads,
    release: async (response: Response) => {
      const next = held.shift();
      if (next === undefined) {
        throw new Error('no held room read to release');
      }
      await act(async () => {
        next(response);
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
    },
  };
}

function signedInRoutes(): Record<string, () => Response> {
  return {
    'GET /api/v1/config': () => jsonResponse(200, config),
    'GET /api/v1/me': () => jsonResponse(200, player),
    'GET /api/v1/agents/me': () => jsonResponse(200, { status: 'none' }),
  };
}

function roomReply(stage: string): Response {
  return jsonResponse(200, { ...room, stage });
}

describe('App', () => {
  it('shows Loading… until the configuration answers', () => {
    const client = createApiClient(() => new Promise<Response>(() => undefined));
    renderInLanguage(<App client={client} />);
    expect(screen.getByText('Loading…')).toBeTruthy();
  });

  it('shows the error message when the configuration cannot be read', async () => {
    const { fetch } = routeFetch({ 'GET /api/v1/config': () => jsonResponse(500) });
    renderInLanguage(<App client={createApiClient(fetch)} />);
    expect((await screen.findByRole('alert')).textContent).toBe('Something went wrong. Try again.');
  });

  it('passes the signed-installer setting to every frame: loading, and the loaded site (AGR-09)', async () => {
    renderInLanguage(
      <App client={createApiClient(() => new Promise<Response>(() => undefined))} installerSigned />,
    );
    expect(screen.getByRole('link', { name: 'Download the agent' })).toBeTruthy();
    expect(screen.queryByText(/SmartScreen/)).toBeNull();
    cleanup();

    const { fetch } = routeFetch({
      'GET /api/v1/config': () => jsonResponse(200, config),
      'GET /api/v1/me': () => jsonResponse(401),
    });
    renderInLanguage(<App client={createApiClient(fetch)} installerSigned />);
    expect(await screen.findByText('Sign in with a test account')).toBeTruthy();
    expect(screen.queryByText(/SmartScreen/)).toBeNull();
    cleanup();

    renderInLanguage(<App client={createApiClient(fetch)} />);
    expect(await screen.findByText('Sign in with a test account')).toBeTruthy();
    expect(screen.getByText(/SmartScreen/)).toBeTruthy();
  });

  it('shows the signed-out site with the sign-in form when /v1/me answers 401', async () => {
    const { fetch } = routeFetch({
      'GET /api/v1/config': () => jsonResponse(200, config),
      'GET /api/v1/me': () => jsonResponse(401),
    });
    renderInLanguage(<App client={createApiClient(fetch)} />);
    expect(await screen.findByText('Sign in with a test account')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Download the agent' })).toBeTruthy();
    expect(screen.queryByText(/Signed in as/)).toBeNull();
  });

  it('signs a visitor in on the site and shows the name', async () => {
    let signedIn = false;
    const { fetch } = routeFetch({
      'GET /api/v1/config': () => jsonResponse(200, config),
      'GET /api/v1/me': () => (signedIn ? jsonResponse(200, player) : jsonResponse(401)),
      'GET /api/v1/agents/me': () => jsonResponse(200, { status: 'none' }),
      'GET /api/v1/me/room': () => jsonResponse(404),
      'POST /api/v1/auth/test-login': () => {
        signedIn = true;
        return jsonResponse(204);
      },
    });
    renderInLanguage(<App client={createApiClient(fetch)} openStream={fakeStream().openStream} />);
    await screen.findByText('Sign in with a test account');
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Player name'), 'PlayerOne');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Signed in as PlayerOne')).toBeTruthy();
  });

  it('hides the sign-in form when staging endpoints are off', async () => {
    const { fetch } = routeFetch({
      'GET /api/v1/config': () => jsonResponse(200, { ...config, stagingEndpoints: false }),
      'GET /api/v1/me': () => jsonResponse(401),
    });
    renderInLanguage(<App client={createApiClient(fetch)} />);
    await screen.findByRole('link', { name: 'Download the agent' });
    expect(screen.queryByText('Sign in with a test account')).toBeNull();
  });

  it('shows the pairing form to a signed-in player without an agent', async () => {
    const { fetch } = routeFetch({
      'GET /api/v1/config': () => jsonResponse(200, config),
      'GET /api/v1/me': () => jsonResponse(200, player),
      'GET /api/v1/agents/me': () => jsonResponse(200, { status: 'none' }),
    });
    renderInLanguage(<App client={createApiClient(fetch)} openStream={fakeStream().openStream} />);
    expect(await screen.findByText('Pairing code')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Pair agent' })).toBeTruthy();
  });

  it('shows "Agent paired" after the player submits an accepted code', async () => {
    const { fetch } = routeFetch({
      'GET /api/v1/config': () => jsonResponse(200, config),
      'GET /api/v1/me': () => jsonResponse(200, player),
      'GET /api/v1/agents/me': () => jsonResponse(200, { status: 'none' }),
      'POST /api/v1/agents/pair': () => jsonResponse(200),
    });
    renderInLanguage(<App client={createApiClient(fetch)} openStream={fakeStream().openStream} />);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Pairing code'), '123456');
    await user.click(screen.getByRole('button', { name: 'Pair agent' }));
    expect((await screen.findByRole('status')).textContent).toBe('Agent paired');
  });

  it('switches from "Agent offline" to "Agent online" and "Game open" on a presence event', async () => {
    const { fetch } = routeFetch({
      'GET /api/v1/config': () => jsonResponse(200, config),
      'GET /api/v1/me': () => jsonResponse(200, player),
      'GET /api/v1/agents/me': () => jsonResponse(200, pairedAgent),
      'GET /api/v1/me/room': () => jsonResponse(404),
    });
    const stream = fakeStream();
    renderInLanguage(<App client={createApiClient(fetch)} openStream={stream.openStream} />);
    expect(await screen.findByText('Agent offline')).toBeTruthy();
    expect(screen.getByText('Game closed')).toBeTruthy();

    await playEvent(stream, {
      type: 'agent.presence_changed',
      data: { agentId: 'agent-1', online: true, gameRunning: true, screen: 'AUTOMAP_OPEN' },
    });
    expect(screen.getByText('Agent online')).toBeTruthy();
    expect(screen.getByText('Game open')).toBeTruthy();
    expect(screen.getByText('Screen: Automap open')).toBeTruthy();
  });

  it('reads the agent again when the stream reconnects, so a lost offline event never stays (ARL-06)', async () => {
    let reply: unknown = { ...pairedAgent, online: true, gameRunning: true };
    const { fetch } = routeFetch({
      'GET /api/v1/config': () => jsonResponse(200, config),
      'GET /api/v1/me': () => jsonResponse(200, player),
      'GET /api/v1/agents/me': () => jsonResponse(200, reply),
      'GET /api/v1/me/room': () => jsonResponse(404),
    });
    const stream = fakeStream();
    renderInLanguage(<App client={createApiClient(fetch)} openStream={stream.openStream} />);
    expect(await screen.findByText('Agent online')).toBeTruthy();

    reply = { ...pairedAgent, online: false };
    await streamOpens(stream);

    expect(await screen.findByText('Agent offline')).toBeTruthy();
  });

  it('reads an online agent again on a timer, so an offline event the stream lost shows within the bound (ARL-06)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      let reply: unknown = { ...pairedAgent, online: true };
      const { fetch } = routeFetch({
        'GET /api/v1/config': () => jsonResponse(200, config),
        'GET /api/v1/me': () => jsonResponse(200, player),
        'GET /api/v1/agents/me': () => jsonResponse(200, reply),
        'GET /api/v1/me/room': () => jsonResponse(404),
      });
      const stream = fakeStream();
      renderInLanguage(<App client={createApiClient(fetch)} openStream={stream.openStream} />);
      expect(await screen.findByText('Agent online')).toBeTruthy();

      reply = { ...pairedAgent, online: false };
      await act(async () => {
        await vi.advanceTimersByTimeAsync(AGENT_PRESENCE_REREAD_MS + 100);
      });

      expect(await screen.findByText('Agent offline')).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  describe('reading an online agent again (SEG-05)', () => {
    const setVisibility = (state: 'visible' | 'hidden') => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
    };

    /** Renders the site with an agent shown online and counts the reads of `GET /v1/agents/me`. */
    async function onlineSite(): Promise<{ reads: () => number }> {
      let reads = 0;
      const { fetch } = routeFetch({
        'GET /api/v1/config': () => jsonResponse(200, config),
        'GET /api/v1/me': () => jsonResponse(200, player),
        'GET /api/v1/agents/me': () => {
          reads += 1;
          return jsonResponse(200, { ...pairedAgent, online: true });
        },
        'GET /api/v1/me/room': () => jsonResponse(404),
      });
      renderInLanguage(<App client={createApiClient(fetch)} openStream={fakeStream().openStream} />);
      expect(await screen.findByText('Agent online')).toBeTruthy();
      const afterLoad = reads;
      return { reads: () => reads - afterLoad };
    }

    afterEach(() => {
      setVisibility('visible');
      vi.useRealTimers();
    });

    it('is 12 times an hour, the rate the load journey reads at', () => {
      expect(3_600_000 / AGENT_PRESENCE_REREAD_MS).toBe(12);
    });

    it('reads at most twice in ten minutes while the page is in view', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const { reads } = await onlineSite();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(10 * 60_000);
      });

      expect(reads()).toBeGreaterThanOrEqual(1);
      expect(reads()).toBeLessThanOrEqual(2);
    });

    it('reads nothing while the page is hidden', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const { reads } = await onlineSite();
      setVisibility('hidden');

      await act(async () => {
        await vi.advanceTimersByTimeAsync(10 * 60_000);
      });

      expect(reads()).toBe(0);
    });

    it('reads once when the page comes back into view', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const { reads } = await onlineSite();
      setVisibility('hidden');
      await act(async () => {
        await vi.advanceTimersByTimeAsync(AGENT_PRESENCE_REREAD_MS + 100);
      });
      expect(reads()).toBe(0);

      setVisibility('visible');
      await act(async () => {
        document.dispatchEvent(new Event('visibilitychange'));
        await vi.advanceTimersByTimeAsync(100);
      });

      expect(reads()).toBe(1);
    });

    it('does not read when the page is only hidden again', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const { reads } = await onlineSite();
      setVisibility('hidden');
      await act(async () => {
        document.dispatchEvent(new Event('visibilitychange'));
        await vi.advanceTimersByTimeAsync(100);
      });
      expect(reads()).toBe(0);
    });
  });

  it('lists a character the agent registers without a reload, on the characters.updated event', async () => {
    let listed: unknown[] = [];
    const { fetch } = routeFetch({
      'GET /api/v1/config': () => jsonResponse(200, config),
      'GET /api/v1/me': () => jsonResponse(200, player),
      'GET /api/v1/agents/me': () => jsonResponse(200, { status: 'none' }),
      'GET /api/v1/me/characters': () => jsonResponse(200, { characters: listed }),
    });
    const stream = fakeStream();
    renderInLanguage(<App client={createApiClient(fetch)} openStream={stream.openStream} />);
    expect(
      await screen.findByText(
        'Open the character selection screen in the game with the agent running to add your characters.',
      ),
    ).toBeTruthy();

    listed = [
      {
        id: 'character-sorc',
        name: 'Sorc',
        class: 'sorceress',
        level: 85,
        hardcore: false,
        ladder: 'ladder',
        era: 'lod',
        unlockedDifficulties: ['normal', 'nightmare', 'hell'],
        readAt: '2026-11-10T12:00:00.000Z',
      },
    ];
    await playEvent(stream, { type: 'characters.updated', data: {} });

    expect(await screen.findByText('Sorc')).toBeTruthy();
  });

  it('shows the room the player was assigned, with its game name, "No password" and stage', async () => {
    const { fetch } = routeFetch({
      'GET /api/v1/config': () => jsonResponse(200, config),
      'GET /api/v1/me': () => jsonResponse(200, player),
      'GET /api/v1/agents/me': () => jsonResponse(200, { status: 'none' }),
      'GET /api/v1/me/room': () => jsonResponse(200, room),
    });
    renderInLanguage(<App client={createApiClient(fetch)} openStream={fakeStream().openStream} />);
    expect(await screen.findByText('mmbaalh-12')).toBeTruthy();
    expect(screen.getByText('No password')).toBeTruthy();
    expect(currentStage()).toBe('Awaiting host');
  });

  it('shows a room assigned on the stream as "Formed", then "Awaiting host" and "Created" as its stage changes', async () => {
    const { fetch } = routeFetch({
      'GET /api/v1/config': () => jsonResponse(200, config),
      'GET /api/v1/me': () => jsonResponse(200, player),
      'GET /api/v1/agents/me': () => jsonResponse(200, { status: 'none' }),
      'GET /api/v1/me/room': () => jsonResponse(404),
    });
    const stream = fakeStream();
    renderInLanguage(<App client={createApiClient(fetch)} openStream={stream.openStream} />);
    await screen.findByText('Pairing code');
    await playEvent(stream, {
      type: 'room.assigned',
      data: { roomId: '4821', run: 1, expectedGameName: 'mmbaalh-12', members: [member] },
    });
    expect(screen.getByText('mmbaalh-12')).toBeTruthy();
    expect(currentStage()).toBe('Formed');

    await playEvent(stream, {
      type: 'room.stage_changed',
      data: { roomId: '4821', stage: 'awaiting_host', members: [member] },
    });
    expect(currentStage()).toBe('Awaiting host');

    await playEvent(stream, {
      type: 'room.stage_changed',
      data: { roomId: '4821', stage: 'created', members: [member] },
    });
    expect(currentStage()).toBe('Created');
    expect(currentStage()).not.toBe('Awaiting host');
  });

  it("shows each member's class and level of a room assigned on the stream (LBR-12)", async () => {
    const marked = { ...room, members: [{ ...member, class: 'sorceress', level: 90 }] };
    let reads = 0;
    const { fetch } = routeFetch({
      'GET /api/v1/config': () => jsonResponse(200, config),
      'GET /api/v1/me': () => jsonResponse(200, player),
      'GET /api/v1/agents/me': () => jsonResponse(200, { status: 'none' }),
      // No room at boot; once the stream announced one, the read answers it with the members' class and level.
      'GET /api/v1/me/room': () => {
        reads += 1;
        return reads === 1 ? jsonResponse(404) : jsonResponse(200, marked);
      },
    });
    const stream = fakeStream();
    renderInLanguage(<App client={createApiClient(fetch)} openStream={stream.openStream} />);
    await screen.findByText('Pairing code');
    await playEvent(stream, {
      type: 'room.assigned',
      data: { roomId: '4821', run: 1, expectedGameName: 'mmbaalh-12', members: [member] },
    });
    expect(await screen.findByText('Level 90')).toBeTruthy();
    expect(screen.getByText('Sorceress')).toBeTruthy();
    expect(screen.queryByText('Character not shown')).toBeNull();
    expect(currentStage()).toBe('Formed');
  });

  describe('class and level of the members after a member change (LBR-12)', () => {
    // The room as boot reads it has no class or level; every later read has them.
    function roomReads() {
      let reads = 0;
      const marked = { ...room, members: [{ ...member, class: 'sorceress', level: 90 }] };
      const { fetch } = routeFetch({
        'GET /api/v1/config': () => jsonResponse(200, config),
        'GET /api/v1/me': () => jsonResponse(200, player),
        'GET /api/v1/agents/me': () => jsonResponse(200, { status: 'none' }),
        'GET /api/v1/me/room': () => {
          reads += 1;
          return jsonResponse(200, reads === 1 ? room : marked);
        },
      });
      return { fetch, reads: () => reads };
    }

    it.each(['left', 'host_changed'] as const)(
      'a "%s" change reads the room again and shows each member\'s class and level',
      async (change) => {
        const { fetch, reads } = roomReads();
        const stream = fakeStream();
        renderInLanguage(<App client={createApiClient(fetch)} openStream={stream.openStream} />);
        await screen.findByText('mmbaalh-12');
        expect(screen.getByText('Character not shown')).toBeTruthy();
        const before = reads();
        await playEvent(stream, {
          type: 'room.member_changed',
          data: { roomId: '4821', change, accountId: 'acc-2', members: [member] },
        });
        expect(await screen.findByText('Level 90')).toBeTruthy();
        expect(screen.getByText('Sorceress')).toBeTruthy();
        expect(reads()).toBe(before + 1);
      },
    );

    it('a "confirmed" change reads nothing and keeps what the room shows', async () => {
      const { fetch, reads } = roomReads();
      const stream = fakeStream();
      renderInLanguage(<App client={createApiClient(fetch)} openStream={stream.openStream} />);
      await screen.findByText('mmbaalh-12');
      const before = reads();
      await playEvent(stream, {
        type: 'room.member_changed',
        data: {
          roomId: '4821',
          change: 'confirmed',
          accountId: 'acc-1',
          members: [{ ...member, confirmed: true }],
        },
      });
      expect(screen.getAllByText('In game')).toHaveLength(1);
      expect(reads()).toBe(before);
      expect(screen.getByText('Character not shown')).toBeTruthy();
    });
  });

  it('follows the next run, a confirmation and a host that left on the stream (LBR-04, LBR-06, LBR-07)', async () => {
    const { fetch } = routeFetch({
      'GET /api/v1/config': () => jsonResponse(200, config),
      'GET /api/v1/me': () => jsonResponse(200, player),
      'GET /api/v1/agents/me': () => jsonResponse(200, { status: 'none' }),
      'GET /api/v1/me/room': () => jsonResponse(404),
    });
    const stream = fakeStream();
    renderInLanguage(<App client={createApiClient(fetch)} openStream={stream.openStream} />);
    await screen.findByText('Pairing code');
    const guest: Member = { accountId: 'acc-2', characterId: null, joinOrder: 2, role: 'member' };
    await playEvent(stream, {
      type: 'room.assigned',
      data: { roomId: '4821', run: 1, expectedGameName: 'mmbaalh-12', members: [member, guest] },
    });

    await playEvent(stream, {
      type: 'room.member_changed',
      data: {
        roomId: '4821',
        change: 'confirmed',
        accountId: 'acc-2',
        members: [member, { ...guest, confirmed: true }],
      },
    });
    expect(screen.getAllByText('In game')).toHaveLength(1);

    await playEvent(stream, {
      type: 'room.run_opened',
      data: {
        roomId: '4821',
        run: 2,
        expectedGameName: 'mmbaalh-13',
        members: [member, guest],
      },
    });
    expect(screen.getByText('mmbaalh-13', { selector: 'code' })).toBeTruthy();
    expect(screen.queryByText('mmbaalh-12', { selector: 'code' })).toBeNull();
    expect(screen.getAllByText('Waiting')).toHaveLength(2);

    await playEvent(stream, {
      type: 'room.member_changed',
      data: {
        roomId: '4821',
        change: 'host_changed',
        accountId: 'acc-2',
        members: [{ ...guest, role: 'host' }],
      },
    });
    expect(screen.getAllByRole('listitem').some((row) => row.textContent?.includes('Host'))).toBe(true);
    expect(screen.getAllByText('Host')).toHaveLength(1);
  });

  it('clears the room when the player leaves it, on this site or another (LBR-07)', async () => {
    const { fetch } = routeFetch({
      'GET /api/v1/config': () => jsonResponse(200, config),
      'GET /api/v1/me': () => jsonResponse(200, player),
      'GET /api/v1/agents/me': () => jsonResponse(200, { status: 'none' }),
      'GET /api/v1/me/room': () => jsonResponse(404),
    });
    const stream = fakeStream();
    renderInLanguage(<App client={createApiClient(fetch)} openStream={stream.openStream} />);
    await screen.findByText('Pairing code');
    await playEvent(stream, {
      type: 'room.assigned',
      data: { roomId: '4821', run: 1, expectedGameName: 'mmbaalh-12', members: [member] },
    });
    expect(screen.getByText('mmbaalh-12')).toBeTruthy();

    await playEvent(stream, {
      type: 'room.member_changed',
      data: { roomId: '4821', change: 'left', accountId: 'acc-1', members: [] },
    });

    expect(screen.queryByText('mmbaalh-12', { selector: 'code' })).toBeNull();
    expect(screen.getByText('You are no longer in this room')).toBeTruthy();
  });

  it('a newer room replaces the room on screen', async () => {
    const { fetch } = routeFetch({
      'GET /api/v1/config': () => jsonResponse(200, config),
      'GET /api/v1/me': () => jsonResponse(200, player),
      'GET /api/v1/agents/me': () => jsonResponse(200, { status: 'none' }),
      'GET /api/v1/me/room': () => jsonResponse(404),
    });
    const stream = fakeStream();
    renderInLanguage(<App client={createApiClient(fetch)} openStream={stream.openStream} />);
    await screen.findByText('Pairing code');
    await playEvent(stream, {
      type: 'room.assigned',
      data: { roomId: '4821', run: 1, expectedGameName: 'mmbaalh-12', members: [member] },
    });
    await playEvent(stream, {
      type: 'room.assigned',
      data: { roomId: '4822', run: 1, expectedGameName: 'mmbaalh-13', members: [member] },
    });
    expect(screen.getByText('mmbaalh-13')).toBeTruthy();
    expect(screen.queryByText('mmbaalh-12')).toBeNull();
  });

  it('re-reads the room on every stream open', async () => {
    const { fetch, calls } = routeFetch({
      'GET /api/v1/config': () => jsonResponse(200, config),
      'GET /api/v1/me': () => jsonResponse(200, player),
      'GET /api/v1/agents/me': () => jsonResponse(200, { status: 'none' }),
      'GET /api/v1/me/room': () => jsonResponse(200, room),
    });
    const stream = fakeStream();
    renderInLanguage(<App client={createApiClient(fetch)} openStream={stream.openStream} />);
    await screen.findByText('mmbaalh-12');
    const before = calls.filter((call) => call.url === '/api/v1/me/room').length;
    await vi.waitFor(() => expect(stream.seen.handlers).toBeDefined());
    act(() => {
      stream.seen.handlers?.onOpen();
    });
    await vi.waitFor(() =>
      expect(calls.filter((call) => call.url === '/api/v1/me/room').length).toBe(before + 1),
    );
  });

  it('reads its state again when a stream event does not parse, and says which one (SBG-09)', async () => {
    const { fetch, calls } = routeFetch({
      'GET /api/v1/config': () => jsonResponse(200, config),
      'GET /api/v1/me': () => jsonResponse(200, player),
      'GET /api/v1/agents/me': () => jsonResponse(200, { status: 'none' }),
      'GET /api/v1/me/room': () => jsonResponse(200, room),
    });
    const stream = fakeStream();
    renderInLanguage(<App client={createApiClient(fetch)} openStream={stream.openStream} />);
    await screen.findByText('mmbaalh-12');
    const before = calls.filter((call) => call.url === '/api/v1/me/room').length;
    await vi.waitFor(() => expect(stream.seen.handlers).toBeDefined());
    act(() => {
      stream.seen.handlers?.onInvalid?.('room.member_changed');
    });
    await vi.waitFor(() =>
      expect(calls.filter((call) => call.url === '/api/v1/me/room').length).toBe(before + 1),
    );
  });

  it('hides "Start test match" when staging endpoints are off', async () => {
    const { fetch } = routeFetch({
      'GET /api/v1/config': () => jsonResponse(200, { ...config, stagingEndpoints: false }),
      'GET /api/v1/me': () => jsonResponse(200, player),
      'GET /api/v1/agents/me': () => jsonResponse(200, { status: 'none' }),
      'GET /api/v1/me/room': () => jsonResponse(404),
    });
    renderInLanguage(<App client={createApiClient(fetch)} openStream={fakeStream().openStream} />);
    await screen.findByText('Pairing code');
    expect(screen.queryByRole('button', { name: 'Start test match' })).toBeNull();
  });

  it('starts a test match and shows the room the re-read returns', async () => {
    let assigned = false;
    const { fetch } = routeFetch({
      'GET /api/v1/config': () => jsonResponse(200, config),
      'GET /api/v1/me': () => jsonResponse(200, player),
      'GET /api/v1/agents/me': () => jsonResponse(200, { status: 'none' }),
      'GET /api/v1/me/room': () => (assigned ? jsonResponse(200, room) : jsonResponse(404)),
      'POST /api/v1/staging/match-formed': () => {
        assigned = true;
        return jsonResponse(202);
      },
    });
    renderInLanguage(<App client={createApiClient(fetch)} openStream={fakeStream().openStream} />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Start test match' }));
    expect(await screen.findByText('mmbaalh-12')).toBeTruthy();
    expect(currentStage()).toBe('Awaiting host');
  });

  it('ignores a read that answers after a stream event', async () => {
    const reads = scriptedRoomReads(signedInRoutes(), [() => roomReply('awaiting_host')]);
    const stream = fakeStream();
    renderInLanguage(<App client={createApiClient(reads.fetch)} openStream={stream.openStream} />);
    await screen.findByText('mmbaalh-12');
    await streamOpens(stream);
    await vi.waitFor(() => expect(reads.reads()).toBe(2));
    await playEvent(stream, {
      type: 'room.stage_changed',
      data: { roomId: '4821', stage: 'created', members: [member] },
    });
    expect(currentStage()).toBe('Created');

    await reads.release(jsonResponse(200, room));
    expect(currentStage()).toBe('Created');
    expect(currentStage()).not.toBe('Awaiting host');
  });

  it('reads again after ignoring a read', async () => {
    const reads = scriptedRoomReads(signedInRoutes(), [() => roomReply('awaiting_host')]);
    const stream = fakeStream();
    renderInLanguage(<App client={createApiClient(reads.fetch)} openStream={stream.openStream} />);
    await screen.findByText('mmbaalh-12');
    await streamOpens(stream);
    await vi.waitFor(() => expect(reads.reads()).toBe(2));
    await playEvent(stream, {
      type: 'room.stage_changed',
      data: { roomId: '4821', stage: 'created', members: [member] },
    });
    await reads.release(jsonResponse(200, room));

    await vi.waitFor(() => expect(reads.reads()).toBe(3));
    await reads.release(roomReply('created'));
    expect(currentStage()).toBe('Created');
    expect(currentStage()).not.toBe('Awaiting host');
  });

  it('reads again when a read fails after a stream event', async () => {
    const reads = scriptedRoomReads(signedInRoutes(), [() => roomReply('awaiting_host')]);
    const stream = fakeStream();
    renderInLanguage(<App client={createApiClient(reads.fetch)} openStream={stream.openStream} />);
    await screen.findByText('mmbaalh-12');
    await streamOpens(stream);
    await vi.waitFor(() => expect(reads.reads()).toBe(2));
    await playEvent(stream, {
      type: 'room.stage_changed',
      data: { roomId: '4821', stage: 'created', members: [member] },
    });

    await reads.release(jsonResponse(500));
    await vi.waitFor(() => expect(reads.reads()).toBe(3));
    await reads.release(roomReply('created'));
    expect(currentStage()).toBe('Created');
  });

  it('ignores a test match read that answers after a stream event', async () => {
    const reads = scriptedRoomReads(
      { ...signedInRoutes(), 'POST /api/v1/staging/match-formed': () => jsonResponse(202) },
      [() => jsonResponse(404)],
    );
    const stream = fakeStream();
    renderInLanguage(<App client={createApiClient(reads.fetch)} openStream={stream.openStream} />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Start test match' }));
    await vi.waitFor(() => expect(reads.reads()).toBe(2));
    await playEvent(stream, {
      type: 'room.assigned',
      data: { roomId: '4821', run: 1, expectedGameName: 'mmbaalh-12', members: [member] },
    });
    await playEvent(stream, {
      type: 'room.stage_changed',
      data: { roomId: '4821', stage: 'created', members: [member] },
    });
    expect(currentStage()).toBe('Created');

    await reads.release(roomReply('awaiting_host'));
    expect(currentStage()).toBe('Created');
    expect(currentStage()).not.toBe('Awaiting host');
  });

  it('a presence event during a read also makes the site read again', async () => {
    const reads = scriptedRoomReads(
      { ...signedInRoutes(), 'GET /api/v1/agents/me': () => jsonResponse(200, pairedAgent) },
      [() => roomReply('awaiting_host')],
    );
    const stream = fakeStream();
    renderInLanguage(<App client={createApiClient(reads.fetch)} openStream={stream.openStream} />);
    await screen.findByText('mmbaalh-12');
    await streamOpens(stream);
    await vi.waitFor(() => expect(reads.reads()).toBe(2));
    await playEvent(stream, {
      type: 'agent.presence_changed',
      data: { agentId: 'agent-1', online: true, gameRunning: true, screen: 'AUTOMAP_OPEN' },
    });

    await reads.release(roomReply('awaiting_host'));
    await vi.waitFor(() => expect(reads.reads()).toBe(3));
  });

  it('a repeated event during a read costs one more read', async () => {
    const reads = scriptedRoomReads(signedInRoutes(), [() => roomReply('awaiting_host')]);
    const stream = fakeStream();
    renderInLanguage(<App client={createApiClient(reads.fetch)} openStream={stream.openStream} />);
    await screen.findByText('mmbaalh-12');
    await streamOpens(stream);
    await vi.waitFor(() => expect(reads.reads()).toBe(2));
    await playEvent(stream, {
      type: 'room.stage_changed',
      data: { roomId: '4821', stage: 'created', members: [member] },
    });
    await playEvent(stream, {
      type: 'room.stage_changed',
      data: { roomId: '4821', stage: 'created', members: [member] },
    });
    expect(currentStage()).toBe('Created');

    await reads.release(roomReply('awaiting_host'));
    await vi.waitFor(() => expect(reads.reads()).toBe(3));
    await reads.release(roomReply('created'));
    expect(currentStage()).toBe('Created');
    expect(currentStage()).not.toBe('Awaiting host');
    expect(reads.reads()).toBe(3);
  });

  it('shows the answer of a read with no stream event during it and reads once', async () => {
    const reads = scriptedRoomReads(signedInRoutes(), [() => roomReply('awaiting_host')]);
    const stream = fakeStream();
    renderInLanguage(<App client={createApiClient(reads.fetch)} openStream={stream.openStream} />);
    await screen.findByText('mmbaalh-12');
    await streamOpens(stream);
    await vi.waitFor(() => expect(reads.reads()).toBe(2));

    await reads.release(roomReply('created'));
    expect(currentStage()).toBe('Created');
    expect(reads.reads()).toBe(2);
  });

  it('clears the room when a read answers no room and no stream event arrived', async () => {
    const reads = scriptedRoomReads(signedInRoutes(), [() => roomReply('awaiting_host')]);
    const stream = fakeStream();
    renderInLanguage(<App client={createApiClient(reads.fetch)} openStream={stream.openStream} />);
    await screen.findByText('mmbaalh-12');
    await streamOpens(stream);
    await vi.waitFor(() => expect(reads.reads()).toBe(2));

    await reads.release(jsonResponse(404));
    expect(screen.queryByText('mmbaalh-12', { selector: 'code' })).toBeNull();
    expect(screen.getByText('You are no longer in this room')).toBeTruthy();
    expect(currentStage()).toBeNull();
  });

  it('keeps the stage from the stream when the new read fails', async () => {
    const reads = scriptedRoomReads(signedInRoutes(), [() => roomReply('awaiting_host')]);
    const stream = fakeStream();
    renderInLanguage(<App client={createApiClient(reads.fetch)} openStream={stream.openStream} />);
    await screen.findByText('mmbaalh-12');
    await streamOpens(stream);
    await vi.waitFor(() => expect(reads.reads()).toBe(2));
    await playEvent(stream, {
      type: 'room.stage_changed',
      data: { roomId: '4821', stage: 'created', members: [member] },
    });

    await reads.release(roomReply('awaiting_host'));
    await vi.waitFor(() => expect(reads.reads()).toBe(3));
    await reads.release(jsonResponse(500));
    expect(currentStage()).toBe('Created');
    expect(currentStage()).not.toBe('Awaiting host');
  });

  it('offers the Battle.net sign-in when the API has the credentials', async () => {
    const { fetch } = routeFetch({
      'GET /api/v1/config': () => jsonResponse(200, { ...config, stagingEndpoints: false, bnetSignIn: true }),
      'GET /api/v1/me': () => jsonResponse(401),
    });
    renderInLanguage(<App client={createApiClient(fetch)} />);
    expect(await screen.findByRole('link', { name: 'Sign in with Battle.net' })).toBeTruthy();
  });

  it('shows the Battle.net failure from the address and removes the flag from it', async () => {
    window.history.replaceState(null, '', '/?signin=failed');
    try {
      const { fetch } = routeFetch({
        'GET /api/v1/config': () =>
          jsonResponse(200, { ...config, stagingEndpoints: false, bnetSignIn: true }),
        'GET /api/v1/me': () => jsonResponse(401),
      });
      renderInLanguage(<App client={createApiClient(fetch)} />);
      expect((await screen.findByRole('alert')).textContent).toBe(
        'Sign-in with Battle.net failed. Please try again.',
      );
      expect(window.location.search).toBe('');
    } finally {
      window.history.replaceState(null, '', '/');
    }
  });

  it('shows no failure message on an address without the flag', async () => {
    window.history.replaceState(null, '', '/');
    const { fetch } = routeFetch({
      'GET /api/v1/config': () => jsonResponse(200, { ...config, stagingEndpoints: false, bnetSignIn: true }),
      'GET /api/v1/me': () => jsonResponse(401),
    });
    renderInLanguage(<App client={createApiClient(fetch)} />);
    await screen.findByRole('link', { name: 'Sign in with Battle.net' });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('revokes the agent: the paired view goes and the pairing form returns', async () => {
    let revoked = false;
    const { fetch } = routeFetch({
      'GET /api/v1/config': () => jsonResponse(200, config),
      'GET /api/v1/me': () => jsonResponse(200, player),
      'GET /api/v1/agents/me': () => jsonResponse(200, revoked ? { status: 'none' } : pairedAgent),
      'GET /api/v1/me/room': () => jsonResponse(404),
      'DELETE /api/v1/agents/agent-1': () => {
        revoked = true;
        return jsonResponse(204);
      },
    });
    renderInLanguage(<App client={createApiClient(fetch)} openStream={fakeStream().openStream} />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Revoke agent' }));
    await user.click(screen.getByRole('button', { name: 'Revoke' }));

    expect(await screen.findByLabelText('Pairing code')).toBeTruthy();
    expect(screen.queryByText('Agent online')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Revoke agent' })).toBeNull();
  });

  it('signs out: the signed-out site returns with the sign-in form', async () => {
    let signedIn = true;
    const { fetch } = routeFetch({
      'GET /api/v1/config': () => jsonResponse(200, config),
      'GET /api/v1/me': () => (signedIn ? jsonResponse(200, player) : jsonResponse(401)),
      'GET /api/v1/agents/me': () => jsonResponse(200, { status: 'none' }),
      'POST /api/v1/auth/logout': () => {
        signedIn = false;
        return jsonResponse(204);
      },
    });
    renderInLanguage(<App client={createApiClient(fetch)} openStream={fakeStream().openStream} />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Sign out' }));

    expect(await screen.findByText('Sign in with a test account')).toBeTruthy();
    expect(screen.queryByText('Signed in as PlayerOne')).toBeNull();
    expect(screen.queryByLabelText('Pairing code')).toBeNull();
  });

  it('shows an open ready check the site reads on load, with the overlay focused on Accept (RDY-11)', async () => {
    const deadline = new Date(Date.now() + 60_000).toISOString();
    const { fetch } = routeFetch({
      'GET /api/v1/config': () => jsonResponse(200, config),
      'GET /api/v1/me': () => jsonResponse(200, player),
      'GET /api/v1/agents/me': () => jsonResponse(200, { status: 'none' }),
      'GET /api/v1/ready-checks/me': () =>
        jsonResponse(200, {
          id: 'rc-1',
          mode: 'pvp',
          difficulty: 'hell',
          deadline,
          now: new Date().toISOString(),
          members: [
            { position: 1, class: 'sorceress', level: 91, accepted: false, you: true },
            { position: 2, class: 'barbarian', level: 84, accepted: false, you: false },
          ],
        }),
    });
    renderInLanguage(<App client={createApiClient(fetch)} openStream={fakeStream().openStream} />);
    expect(await screen.findByRole('dialog', { name: 'Ready check' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Accept' })).toBeTruthy();
  });

  it('shows no overlay when the read answers 204 (no open check)', async () => {
    const { fetch } = routeFetch({
      'GET /api/v1/config': () => jsonResponse(200, config),
      'GET /api/v1/me': () => jsonResponse(200, player),
      'GET /api/v1/agents/me': () => jsonResponse(200, { status: 'none' }),
      'GET /api/v1/ready-checks/me': () => new Response(null, { status: 204 }),
    });
    renderInLanguage(<App client={createApiClient(fetch)} openStream={fakeStream().openStream} />);
    expect(await screen.findByText('Pairing code')).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Ready check' })).toBeNull();
  });
});

describe('App on a sleeping server (DLP-07)', () => {
  it('says the server is waking on a 502, retries, and loads once the API answers', async () => {
    let answers = 0;
    const { fetch } = routeFetch({
      'GET /api/v1/config': () => (answers++ < 2 ? jsonResponse(502) : jsonResponse(200, config)),
      'GET /api/v1/me': () => jsonResponse(401),
    });
    // The wait is held open until the test has seen the message, then released.
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    renderInLanguage(<App client={createApiClient(fetch)} sleep={() => held} />);
    expect((await screen.findByRole('status')).textContent).toContain('Waking the server');
    release();
    expect(await screen.findByRole('button', { name: /sign in/i })).toBeTruthy();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('shows the error once the 90 seconds are spent', async () => {
    const { fetch } = routeFetch({ 'GET /api/v1/config': () => jsonResponse(503) });
    renderInLanguage(<App client={createApiClient(fetch)} sleep={() => Promise.resolve()} />);
    expect((await screen.findByRole('alert')).textContent).toBe('Something went wrong. Try again.');
  });
});
