// Steps of stream-budget (SBG-02, SBG-06): the stream carries what each side reads. Black box: the raw streams of
// the API, the simulated agents, and the room's own view for the room id and the game name.
import { get, type IncomingMessage } from 'node:http';
import { constants, gunzipSync } from 'node:zlib';
import { expect } from '@playwright/test';
import { Given, Then, When } from '../fixtures.ts';
import type { EventStream, StreamEvent } from '../support/sse.ts';
import { SESSION_COOKIE, type World } from '../support/world.ts';
import { formRoom, roomViewOf } from './lobby-rooms.steps.ts';
import { ONLINE, SORC_OF_ALICE, joinAs, readyPlayer } from './queues.steps.ts';

const STREAM_WAIT_MS = 15_000;
const PLAYERS = ['Alice', 'Bob'] as const;

interface RoomMember {
  accountId?: string;
  joinOrder?: number;
  role?: string;
  confirmed?: boolean;
  characterId?: string;
  team?: string;
}
interface RoomData {
  roomId?: string;
  stage?: string;
  members?: RoomMember[];
}

const dataOf = (event: StreamEvent): RoomData => event.data as RoomData;
const isStage =
  (stage: string) =>
  (event: StreamEvent): boolean =>
    event.type === 'room.stage_changed' && dataOf(event).stage === stage;
const isMembers = (event: StreamEvent): boolean => event.type === 'room.member_changed';

/** What each player's site received for the step under test, by player. */
const received = new WeakMap<World, Map<string, StreamEvent>>();
const receivedOf = (world: World): Map<string, StreamEvent> => {
  const found = received.get(world) ?? new Map<string, StreamEvent>();
  received.set(world, found);
  return found;
};

async function everySite(world: World, matches: (event: StreamEvent) => boolean): Promise<void> {
  for (const name of PLAYERS) {
    const stream = await world.siteStreamOf(name);
    receivedOf(world).set(name, await stream.waitFor(matches, STREAM_WAIT_MS));
  }
}

async function observeRoomName(world: World, name: string): Promise<void> {
  const room = await roomViewOf(world, name);
  await world.observe(world.currentAgentOf(name), room.roomId, {
    type: 'GAME_NAME_SEEN',
    value: room.expectedGameName,
    run: room.run,
  });
  expect(world.last?.status, `the observation of ${name}'s agent`).toBe(202);
}

// --- SBG-02: the site's stage change lists no one, except where it changes a mark ---------------------------

Given('a room of two players whose sites and agents are watching', async ({ world }) => {
  await formRoom(world);
  for (const name of PLAYERS) {
    const agent = world.currentAgentOf(name);
    expect((await agent.heartbeat(ONLINE)).status, `${name}'s agent is online`).toBe(204);
    await world.siteStreamOf(name);
    await world.agentStreamOf(agent);
  }
});

When("the host's agent fetches the room assignment", async ({ world }) => {
  expect((await world.currentAgentOf('Alice').assignment()).status, "the host's fetch").toBe(200);
});

When("the host's agent has the assignment and sees the room's game name", async ({ world }) => {
  expect((await world.currentAgentOf('Alice').assignment()).status, "the host's fetch").toBe(200);
  await observeRoomName(world, 'Alice');
});

When("the other player's agent sees the room's game name", async ({ world }) => {
  await observeRoomName(world, 'Bob');
});

Then("each player's site is told the room and its new stage", async ({ world }) => {
  const room = (await roomViewOf(world, 'Alice')).roomId;
  await everySite(world, isStage('awaiting_host'));
  for (const name of PLAYERS) {
    expect(dataOf(receivedOf(world).get(name) as StreamEvent).roomId, `the room told to ${name}`).toBe(room);
  }
});

Then('that message carries an empty member list', ({ world }) => {
  for (const name of PLAYERS) {
    const members = dataOf(receivedOf(world).get(name) as StreamEvent).members;
    expect(members, `the member list told to ${name}`).toEqual([]);
  }
});

Then('the agents are told nothing about the stage', async ({ world }) => {
  // The site's copy has arrived: the agent's copy, if there were one, travels with it.
  await new Promise((resolve) => setTimeout(resolve, 1_000));
  for (const name of PLAYERS) {
    const stream = await world.agentStreamOf(world.currentAgentOf(name));
    expect(
      stream.events.filter((event) => event.type === 'room.stage_changed'),
      `the stage changes told to ${name}'s agent`,
    ).toEqual([]);
  }
});

Then("each player's site is told the room is created with both players listed", async ({ world }) => {
  await everySite(world, isStage('created'));
  for (const name of PLAYERS) {
    expect(
      dataOf(receivedOf(world).get(name) as StreamEvent).members?.length,
      `the players listed to ${name}`,
    ).toBe(2);
  }
});

Then('the host is confirmed in that list and the other player is not', ({ world }) => {
  for (const name of PLAYERS) {
    const members = dataOf(receivedOf(world).get(name) as StreamEvent).members ?? [];
    expect(
      members.filter((member) => member.confirmed === true).map((member) => member.role),
      `who is confirmed for ${name}`,
    ).toEqual(['host']);
  }
});

const bothConfirmed = (event: StreamEvent): boolean =>
  isMembers(event) &&
  (dataOf(event).members ?? []).length === 2 &&
  (dataOf(event).members ?? []).every((member) => member.confirmed === true);

Then("each player's site is told the room's members with both marks confirmed", async ({ world }) => {
  await everySite(world, bothConfirmed);
});

Then("each player's site is then told the room is active with an empty member list", async ({ world }) => {
  for (const name of PLAYERS) {
    const stream = await world.siteStreamOf(name);
    const active = await stream.waitFor(isStage('active'), STREAM_WAIT_MS);
    expect(dataOf(active).members, `the member list of the stage change told to ${name}`).toEqual([]);
    expect(
      stream.events.indexOf(active),
      `the stage change comes after the confirmation for ${name}`,
    ).toBeGreaterThan(stream.events.findIndex(bothConfirmed));
  }
});

// --- SBG-06: a reconnect loop and a list loop are slowed down, a normal player never meets the limit ----------------------

const STREAM_OPENS_PER_MINUTE = 10;
const LIST_READS_PER_MINUTE = 60;
const LIMITED = 429;

/** What the player of the limit scenarios last asked, and the streams it holds. */
interface Asked {
  readonly player: string;
  answer?: { readonly status: number; readonly retryAfter: string | null };
  readonly held: EventStream[];
}
const asked = new WeakMap<World, Asked>();
const askedOf = (world: World): Asked => {
  const found = asked.get(world);
  if (found === undefined) throw new Error('a signed-in player first');
  return found;
};

async function ask(
  world: World,
  name: string,
  path: string,
): Promise<{ status: number; retryAfter: string | null }> {
  const session = await world.sessionOf(name);
  const response = await fetch(`${world.site.api}${path}`, {
    headers: {
      Cookie: `${SESSION_COOKIE}=${session}`,
      Accept: path.startsWith('/v1/stream') ? 'text/event-stream' : '*/*',
    },
  });
  await response.body?.cancel().catch(() => undefined);
  return { status: response.status, retryAfter: response.headers.get('retry-after') };
}

Given(
  'a signed-in player who opened the stream {int} times in a minute',
  async ({ world }, times: number) => {
    expect(times, 'the limit of a minute').toBe(STREAM_OPENS_PER_MINUTE);
    const session = await world.sessionOf('Ana');
    const state: Asked = { player: 'Ana', held: [] };
    asked.set(world, state);
    for (let open = 0; open < times; open += 1) {
      const stream = await world.openSiteStream(session);
      expect(stream.status, `the stream ${open + 1} of the minute`).toBe(200);
      state.held.push(stream);
    }
  },
);

When('the player opens the stream again in that minute', async ({ world }) => {
  const state = askedOf(world);
  state.answer = await ask(world, state.player, '/v1/stream');
});

Then('the answer is 429 with a retry-after', ({ world }) => {
  const answer = askedOf(world).answer;
  expect(answer?.status, 'the status').toBe(LIMITED);
  expect(Number(answer?.retryAfter), 'the retry-after, in seconds').toBeGreaterThanOrEqual(1);
});

Then('the streams the player already holds stay open', async ({ world }) => {
  const held = askedOf(world).held;
  // The hub closes the oldest streams as the newer ones open (five at most are held), and the client sees an end a moment later.
  await expect
    .poll(() => held.filter((stream) => !stream.closed && !stream.ended).length, {
      message: 'the streams still open: the last five',
      timeout: STREAM_WAIT_MS,
    })
    .toBe(5);
  expect(
    held.slice(-5).every((stream) => !stream.closed && !stream.ended),
    'the five newest',
  ).toBe(true);
});

Given('a signed-in player whose stream dropped', async ({ world }) => {
  const session = await world.sessionOf('Ana');
  asked.set(world, { player: 'Ana', held: [] });
  const stream = await world.openSiteStream(session);
  expect(stream.status, 'the first stream').toBe(200);
  stream.close();
});

When('the player opens the stream once more', async ({ world }) => {
  const state = askedOf(world);
  state.answer = await ask(world, state.player, '/v1/stream');
});

Then('the stream opens', ({ world }) => {
  expect(askedOf(world).answer?.status).toBe(200);
});

Given(
  'a signed-in player who read the room list {int} times in a minute',
  async ({ world }, times: number) => {
    expect(times, 'the limit of a minute').toBe(LIST_READS_PER_MINUTE);
    asked.set(world, { player: 'Ana', held: [] });
    for (let read = 0; read < times; read += 1) {
      expect((await ask(world, 'Ana', '/v1/rooms')).status, `the read ${read + 1} of the minute`).toBe(200);
    }
  },
);

When('the player reads the room list again in that minute', async ({ world }) => {
  const state = askedOf(world);
  state.answer = await ask(world, state.player, '/v1/rooms');
});

Then('another signed-in player reads the room list without trouble', async ({ world }) => {
  expect((await ask(world, 'Bea', '/v1/rooms')).status).toBe(200);
});

Then('each listed member has an account, a join order, a role and a mark', async ({ world }) => {
  await everySite(world, bothConfirmed);
  for (const name of PLAYERS) {
    const members = dataOf(receivedOf(world).get(name) as StreamEvent).members ?? [];
    expect(members.length, `the players listed to ${name}`).toBe(2);
    for (const member of members) {
      expect(typeof member.accountId, 'account').toBe('string');
      expect(typeof member.joinOrder, 'join order').toBe('number');
      expect(typeof member.role, 'role').toBe('string');
      expect(typeof member.confirmed, 'mark').toBe('boolean');
    }
  }
});

Then('no listed member has a character id or a team', ({ world }) => {
  for (const name of PLAYERS) {
    for (const member of dataOf(receivedOf(world).get(name) as StreamEvent).members ?? []) {
      expect(Object.keys(member), `the fields told to ${name}`).not.toContain('characterId');
      expect(Object.keys(member), `the fields told to ${name}`).not.toContain('team');
    }
  }
});

// --- SBG-04: the stream is compressed for a client that asks, and every event is still read at once ------------------------

/** One raw read of the site stream: the head of the answer and every byte that arrived, with when each arrived. */
interface RawStream {
  readonly response: IncomingMessage;
  readonly arrivals: { readonly at: number; readonly bytes: Buffer }[];
}
interface Streams {
  readonly compressed: RawStream;
  readonly plain: RawStream;
  /** The moments the ten heartbeats were accepted, in order. */
  sent: number[];
}
const streams = new WeakMap<World, Streams>();
const streamsOf = (world: World): Streams => {
  const found = streams.get(world);
  if (found === undefined) throw new Error('two streams first');
  return found;
};

async function openRaw(world: World, session: string, acceptEncoding: string | null): Promise<RawStream> {
  const headers: Record<string, string> = {
    Cookie: `${SESSION_COOKIE}=${session}`,
    Accept: 'text/event-stream',
  };
  if (acceptEncoding !== null) headers['Accept-Encoding'] = acceptEncoding;
  const response = await new Promise<IncomingMessage>((resolve, reject) => {
    const request = get(`${world.site.api}/v1/stream`, { headers }, resolve);
    request.on('error', reject);
  });
  const arrivals: { at: number; bytes: Buffer }[] = [];
  response.on('data', (bytes: Buffer) => arrivals.push({ at: Date.now(), bytes }));
  return { response, arrivals };
}

const wireOf = (stream: RawStream): Buffer => Buffer.concat(stream.arrivals.map((arrival) => arrival.bytes));
const textOf = (stream: RawStream): string => wireOf(stream).toString('utf8');
const inflatedOf = (bytes: Buffer): string =>
  gunzipSync(bytes, { finishFlush: constants.Z_SYNC_FLUSH }).toString('utf8');
const presenceEvents = (text: string): number => text.split('event: agent.presence_changed').length - 1;

Given(
  'a signed-in player whose agent is paired, with one stream that asks for gzip and one that does not',
  async ({ world }) => {
    const agent = await world.pairAgent('Ana');
    expect((await agent.heartbeat(ONLINE)).status, "Ana's agent is online").toBe(204);
    const session = await world.sessionOf('Ana');
    streams.set(world, {
      compressed: await openRaw(world, session, 'gzip'),
      plain: await openRaw(world, session, null),
      sent: [],
    });
  },
);

When('the agent reports ten changes of what the game shows', async ({ world }) => {
  const state = streamsOf(world);
  const agent = world.currentAgentOf('Ana');
  for (let change = 0; change < 10; change += 1) {
    const before = presenceEvents(textOf(state.plain));
    // The agent started on the character select screen, so every heartbeat of the loop is a change.
    const screen = change % 2 === 0 ? 'AUTOMAP_OPEN' : 'CHARACTER_SELECT';
    const reported = await agent.heartbeat({ running: true, screen });
    expect(reported.status, `the heartbeat ${change + 1}`).toBe(204);
    state.sent.push(Date.now());
    // The next change is sent once this one has reached the plain stream, so each event is its own write.
    await expect
      .poll(() => presenceEvents(textOf(state.plain)), { timeout: STREAM_WAIT_MS })
      .toBe(before + 1);
  }
});

Then('the stream that asked answers compressed and the other answers plain', ({ world }) => {
  const state = streamsOf(world);
  expect(state.compressed.response.headers['content-encoding'], 'the stream that asked').toBe('gzip');
  expect(state.plain.response.headers['content-encoding'], 'the stream that did not').toBeUndefined();
});

Then('each of the ten events reaches the compressed stream within 2 seconds, readable', async ({ world }) => {
  const state = streamsOf(world);
  await expect
    .poll(() => presenceEvents(inflatedOf(wireOf(state.compressed))), { timeout: STREAM_WAIT_MS })
    .toBe(10);
  // The bytes that had arrived 2 s after each heartbeat already held its event.
  for (const [index, sentAt] of state.sent.entries()) {
    const arrived = Buffer.concat(
      state.compressed.arrivals
        .filter((arrival) => arrival.at <= sentAt + 2_000)
        .map((arrival) => arrival.bytes),
    );
    expect(
      presenceEvents(inflatedOf(arrived)),
      `the events readable 2 s after the heartbeat ${index + 1}`,
    ).toBeGreaterThanOrEqual(index + 1);
  }
});

Then('the compressed stream carries fewer bytes on the wire than the plain one', ({ world }) => {
  const state = streamsOf(world);
  expect(wireOf(state.compressed).length, 'bytes on the wire').toBeLessThan(wireOf(state.plain).length);
});

Then('the plain stream has the ten events as text, in order', ({ world }) => {
  const text = textOf(streamsOf(world).plain);
  expect(presenceEvents(text), 'the events as text').toBe(10);
  expect(text, 'the frames as the API writes them').toContain('event: agent.presence_changed\ndata: {');
});

// --- SBG-05: a join answers the ticket's id only, and the view follows on the stream -------------------------------------------

Given(
  'a signed-in player whose agent is online, with a character that may join a PvP duel on Hell',
  async ({ world }) => {
    await readyPlayer(world, 'Alice', SORC_OF_ALICE, 'browser');
  },
);

Given("the player's site is watching the stream", async ({ world }) => {
  await world.siteStreamOf('Alice');
});

When('the player joins the PvP duel queue on Hell in the Americas', async ({ world }) => {
  await joinAs(world, 'Alice', 'PvP', 'Sorc', 'Hell', 'Americas', { format: 'duel', rules: 'gm' });
  expect(world.last?.status, 'the join').toBe(201);
});

Then("the answer holds the ticket's id and its status and nothing else", ({ world }) => {
  const body = world.last?.body as { id?: unknown; status?: unknown } | undefined;
  expect(Object.keys(body ?? {}).sort(), 'the fields of the answer').toEqual(['id', 'status']);
  expect(body?.status, 'the status').toBe('waiting');
  expect(typeof body?.id, 'the id').toBe('string');
});

Then(
  "the player's site is told the waiting ticket with its mode, options, joined time and pool size",
  async ({ world }) => {
    const stream = await world.siteStreamOf('Alice');
    const event = await stream.waitFor(
      (candidate) =>
        candidate.type === 'queue.updated' && (candidate.data as { status?: string }).status === 'waiting',
      STREAM_WAIT_MS,
    );
    const ticket = event.data as {
      mode?: string;
      options?: unknown;
      joinedAt?: unknown;
      poolSize?: unknown;
    };
    expect(ticket.mode, 'mode').toBe('pvp');
    expect(ticket.options, 'options').toBeDefined();
    expect(typeof ticket.joinedAt, 'joined time').toBe('string');
    expect(typeof ticket.poolSize, 'pool size').toBe('number');
    received.set(world, new Map([['Alice', event]]));
  },
);

Then('the ticket in that message has the id the answer gave', ({ world }) => {
  const event = receivedOf(world).get('Alice');
  expect((event?.data as { id?: string }).id).toBe((world.last?.body as { id?: string }).id);
});
