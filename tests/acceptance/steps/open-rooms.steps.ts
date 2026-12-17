// Steps of open-rooms (OPR-01 … OPR-13): a player creates a room from the list and another joins it directly. Black box: HTTP,
// the raw streams and the stack's controls. Players are whole (agent online, character declared, site stream open); rooms
// that only need to exist for a join to meet are seeded through the staging API's test control, as room-list does.
import { expect } from '@playwright/test';
import { AgentStreamEvent } from '@d2rmm/contracts';
import { Given, Then, When } from '../fixtures.ts';
import type { SeededRoom } from '../support/stack.ts';
import type { EventStream, StreamEvent } from '../support/sse.ts';
import { SESSION_COOKIE, type World } from '../support/world.ts';
import {
  HEARTBEAT_EVERY_MS,
  ONLINE,
  joinAs,
  readyCheckOf,
  readyPlayer,
  registerCharacter,
  roomOf,
  type QueueCharacter,
} from './queues.steps.ts';
import { recordListAnswer } from './room-list.steps.ts';

type Json = Record<string, unknown>;

const API_WAIT_MS = 15_000;
const ALL_DIFFICULTIES = ['normal', 'nightmare', 'hell'];
const SORCERESS: QueueCharacter = {
  name: 'Sorc',
  class: 'sorceress',
  level: 80,
  hardcore: false,
  unlockedDifficulties: ALL_DIFFICULTIES,
  ladder: 'ladder',
  era: 'lod',
};
/** The characters Ana swaps in for one scenario row: each fails one rule alone. */
const ROOKIE: QueueCharacter = {
  ...SORCERESS,
  name: 'Rookie',
  unlockedDifficulties: ['normal', 'nightmare'],
};
const NEWBIE: QueueCharacter = { ...SORCERESS, name: 'Newbie', level: 30 };

interface Answer {
  readonly status: number;
  readonly body: Json;
}

interface State {
  answer?: Answer | undefined;
  /** The room each owner opened or was seeded for, by the owner's name. */
  readonly rooms: Map<string, string>;
  /** "That room": the room the last step opened, seeded or joined. */
  that?: string | undefined;
  /** The character a player's requests name; the player's own default when none is chosen. */
  readonly characterOf: Map<string, string>;
  /** Players whose requests go to the API that has staging endpoints off, so their account is not linked (INV-03). */
  readonly unlinked: Set<string>;
  readonly ready: Set<string>;
  /** The streams of players watching the list, and where each one stood when the step began. */
  readonly watching: Map<string, EventStream>;
  readonly raced: Answer[];
}

const states = new WeakMap<World, State>();
function stateOf(world: World): State {
  const found = states.get(world) ?? {
    rooms: new Map(),
    characterOf: new Map(),
    unlinked: new Set(),
    ready: new Set(['Ana']),
    watching: new Map(),
    raced: [],
  };
  states.set(world, found);
  return found;
}

function cookieOf(session: string): Record<string, string> {
  return { Cookie: `${SESSION_COOKIE}=${session}` };
}

/** The character every player but Ana plays: a level 82 Paladin on ladder in the Lord of Destruction era. */
function paladinOf(name: string): QueueCharacter {
  return { ...SORCERESS, name: `${name}Pala`, class: 'paladin', level: 82 };
}

export async function ensurePlayer(world: World, name: string): Promise<void> {
  const state = stateOf(world);
  if (state.ready.has(name)) {
    return;
  }
  await readyPlayer(world, name, paladinOf(name), 'stream');
  state.ready.add(name);
}

/** The id of a character of the player, by name. */
async function characterIdOf(world: World, name: string, characterName: string): Promise<string> {
  const response = await fetch(`${world.site.api}/v1/me/characters`, {
    headers: cookieOf(await world.sessionOf(name)),
  });
  const characters = ((await response.json()) as { characters: { id: string; name: string }[] }).characters;
  const found = characters.find((character) => character.name.toLowerCase() === characterName.toLowerCase());
  if (found === undefined) {
    throw new Error(`${name} has no character named "${characterName}"`);
  }
  return found.id;
}

/** The name of the character a player's requests name (a step that swapped it), or undefined for the player's own default. */
export function chosenCharacterOf(world: World, name: string): string | undefined {
  return stateOf(world).characterOf.get(name);
}

/** The character a request of the player names. */
async function requestCharacter(world: World, name: string): Promise<string> {
  const chosen = stateOf(world).characterOf.get(name);
  return characterIdOf(world, name, chosen ?? (name === 'Ana' ? SORCERESS.name : paladinOf(name).name));
}

/** A request as the player, to the API that knows the player's account as linked or, for an unlinked account, the one that does not. */
async function requestAs(
  world: World,
  name: string | undefined,
  path: string,
  init: { method: 'GET' | 'POST'; body?: unknown; origin?: string },
): Promise<Answer> {
  const unlinked = name !== undefined && stateOf(world).unlinked.has(name);
  const endpoint = unlinked ? world.stack.plain : world.stack.staging;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Origin: init.origin ?? endpoint.site,
  };
  if (name !== undefined) {
    Object.assign(headers, cookieOf(await world.sessionOf(name)));
  }
  const response = await fetch(`${endpoint.api}${path}`, {
    method: init.method,
    headers,
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    signal: AbortSignal.timeout(15_000),
  });
  return { status: response.status, body: ((await response.json().catch(() => ({}))) as Json) ?? {} };
}

/** Keeps an answer as the one "the answer is" steps check (also used by the pairing-code-fix steps). */
export function keep(world: World, answer: Answer): Answer {
  stateOf(world).answer = answer;
  recordListAnswer(world, answer.status, answer.body);
  return answer;
}

const ACTIVITIES: Readonly<Record<string, string>> = {
  baal: 'baal',
  chaos: 'chaos',
  cows: 'cows',
  tz: 'tz',
  heralds: 'heralds',
  duel1v1: 'duel1v1',
  duel2v2: 'duel2v2',
  arena6: 'arena6',
};

function tagsOf(words: string | undefined): string[] {
  return [...(words ?? '').matchAll(/"([^"]*)"/g)].map((match) => match[1] ?? '');
}

/** Creates a room as the player (`POST /v1/rooms`) and keeps the answer and, when it opened, the room. */
export async function createAs(
  world: World,
  name: string | undefined,
  activity: string,
  difficulty: string,
  tags: string[],
  origin?: string,
): Promise<Answer> {
  const characterId = name === undefined ? 'no-character' : await requestCharacter(world, name);
  const answer = keep(
    world,
    await requestAs(world, name, '/v1/rooms', {
      method: 'POST',
      body: {
        activity: ACTIVITIES[activity.toLowerCase()] ?? activity.toLowerCase(),
        difficulty: difficulty.toLowerCase(),
        tags,
        characterId,
      },
      ...(origin === undefined ? {} : { origin }),
    }),
  );
  if (answer.status === 201 && name !== undefined) {
    const roomId = String(answer.body['roomId']);
    stateOf(world).rooms.set(name, roomId);
    stateOf(world).that = roomId;
  }
  return answer;
}

async function joinAsPlayer(world: World, name: string, roomId: string): Promise<Answer> {
  // The joiner's agent listens before the join, as a paired agent does, so the assignment it is sent is the one it hears.
  await world.agentStreamOf(world.currentAgentOf(name));
  const answer = keep(
    world,
    await requestAs(world, name, `/v1/rooms/${roomId}/join`, {
      method: 'POST',
      body: { characterId: await requestCharacter(world, name) },
    }),
  );
  if (answer.status === 200) {
    stateOf(world).that = roomId;
  }
  return answer;
}

async function leaveAs(world: World, name: string, roomId: string): Promise<void> {
  const answer = await requestAs(world, name, `/v1/lobby-rooms/${roomId}/leave`, {
    method: 'POST',
    body: {},
  });
  expect(answer.status, `${name} leaves the room`).toBeLessThan(300);
}

export function thatRoom(world: World): string {
  const roomId = stateOf(world).that;
  if (roomId === undefined) {
    throw new Error('no room was opened, seeded or joined in this scenario');
  }
  return roomId;
}

function roomOfOwner(world: World, owner: string): string {
  const roomId = stateOf(world).rooms.get(owner);
  if (roomId === undefined) {
    throw new Error(`${owner} has no room in this scenario`);
  }
  return roomId;
}

async function seed(world: World, owner: string, kind: SeededRoom): Promise<string> {
  const made = await world.stack.seedRoom(kind);
  stateOf(world).rooms.set(owner, made.roomId);
  stateOf(world).that = made.roomId;
  return made.roomId;
}

interface Row {
  readonly id: string;
  readonly origin: string;
  readonly activity: string;
  readonly difficulty: string;
  readonly ladder: string;
  readonly core: string;
  readonly era: string;
  readonly stage: string;
  readonly members: number;
  readonly capacity: number;
  readonly tags: string[];
  readonly acceptsJoin?: boolean;
}

async function listAs(world: World, name: string): Promise<{ region: string; rooms: Row[] }> {
  const answer = await requestAs(world, name, '/v1/rooms', { method: 'GET' });
  expect(answer.status, `${name} reads the list`).toBe(200);
  return answer.body as unknown as { region: string; rooms: Row[] };
}

async function findThat(world: World, name = 'Ana'): Promise<Row | undefined> {
  return (await listAs(world, name)).rooms.find((candidate) => candidate.id === thatRoom(world));
}

async function rowOfThat(world: World, name = 'Ana'): Promise<Row> {
  const row = (await listAs(world, name)).rooms.find((candidate) => candidate.id === thatRoom(world));
  expect(row, 'the room is in the list').toBeDefined();
  return row as Row;
}

/** The player's view of the room, or undefined when the player is not in it. */
async function viewIn(world: World, name: string, roomId: string) {
  const view = await roomOf(world, name);
  return view?.roomId === roomId ? view : undefined;
}

const KNOWN_PLAYERS = ['Ana', 'Bruno', 'Carla', 'Dani', 'Eli'];

/** The stage of a room: a member's view of it, or the last stage change a player's site stream heard when no member is left to ask. */
async function stageOfRoom(world: World, roomId: string): Promise<string | undefined> {
  for (const name of KNOWN_PLAYERS) {
    if (!stateOf(world).ready.has(name)) {
      continue;
    }
    const view = await viewIn(world, name, roomId);
    if (view !== undefined) {
      return view.stage;
    }
  }
  const heard: string[] = [];
  for (const name of KNOWN_PLAYERS) {
    const stream = world.player(name).stream;
    for (const event of stream?.events ?? []) {
      const data = event.data as { roomId?: string; stage?: string } | undefined;
      if (event.type === 'room.stage_changed' && data?.roomId === roomId && data.stage !== undefined) {
        heard.push(data.stage);
      }
    }
  }
  return heard.at(-1);
}

/** Moves the clock, with every agent reporting but the ones named: an agent with no heartbeat for 45 seconds is offline. */
async function passTimeExcept(world: World, ms: number, silent: readonly string[]): Promise<void> {
  const quiet = new Set(silent.map((name) => world.currentAgentOf(name)));
  let left = ms;
  while (left > 0) {
    const step = Math.min(HEARTBEAT_EVERY_MS, left);
    await world.stack.advanceClock(step);
    left -= step;
    for (const agent of world.paired) {
      if (!quiet.has(agent)) {
        expect((await agent.heartbeat(ONLINE)).status, 'a heartbeat that keeps an agent online').toBe(204);
      }
    }
  }
}

async function readGameName(world: World, name: string, roomId: string): Promise<void> {
  const view = await viewIn(world, name, roomId);
  expect(view, `${name} is in the room`).toBeDefined();
  await world.observe(world.currentAgentOf(name), roomId, {
    type: 'GAME_NAME_SEEN',
    value: view?.expectedGameName ?? '',
    run: view?.run ?? 1,
  });
  expect(world.last?.status, `the observation of ${name}'s agent`).toBe(202);
}

async function stageIs(world: World, roomId: string, stage: string): Promise<void> {
  await expect.poll(() => stageOfRoom(world, roomId), { timeout: API_WAIT_MS }).toBe(stage);
}

// --- Background ------------------------------------------------------------------------------------------------------

Given("Ana's agent is paired and online and her site is open", async ({ world }) => {
  const agent = world.currentAgentOf('Ana');
  expect((await agent.heartbeat(ONLINE)).status, "Ana's agent reports").toBe(204);
  await expect
    .poll(() => world.stack.siteStreamCount(world.player('Ana').accountId ?? ''), { timeout: API_WAIT_MS })
    .toBeGreaterThan(0);
});

// --- Creating a room (OPR-01 … OPR-04) -------------------------------------------------------------------------------

When(
  /^(\w+) creates an? (\w+) room on (Normal|Nightmare|Hell)(?: with the tags? (.+))?$/,
  async ({ world }, name: string, activity: string, difficulty: string, tags?: string) => {
    await ensurePlayer(world, name);
    await createAs(world, name, activity, difficulty, tagsOf(tags));
  },
);

When(
  /^(\w+) creates an? (\w+) room on (Normal|Nightmare|Hell) from another origin$/,
  async ({ world }, name: string, activity: string, difficulty: string) => {
    await createAs(world, name, activity, difficulty, [], 'https://evil.example');
  },
);

When(
  /^the visitor creates an? (\w+) room on (Normal|Nightmare|Hell)$/,
  async ({ world }, activity: string, difficulty: string) => {
    await createAs(world, undefined, activity, difficulty, []);
  },
);

Given(
  /^(\w+) created an? (\w+) room on (Normal|Nightmare|Hell)$/,
  async ({ world }, name: string, activity: string, difficulty: string) => {
    await ensurePlayer(world, name);
    expect((await createAs(world, name, activity, difficulty, [])).status, `${name} creates a room`).toBe(
      201,
    );
  },
);

Given(
  /^(\w+) created an? (\w+) room on (Normal|Nightmare|Hell) and (\w+) joined$/,
  async ({ world }, owner: string, activity: string, difficulty: string, joiner: string) => {
    await ensurePlayer(world, owner);
    await ensurePlayer(world, joiner);
    expect((await createAs(world, owner, activity, difficulty, [])).status).toBe(201);
    expect((await joinAsPlayer(world, joiner, roomOfOwner(world, owner))).status).toBe(200);
  },
);

Then('the answer is created', ({ world }) => {
  expect(stateOf(world).answer?.status).toBe(201);
});

Then('the answer is ok', ({ world }) => {
  expect(stateOf(world).answer?.status).toBe(200);
});

Then(/^the answer is "([a-z-]+)"$/, ({ world }, reason: string) => {
  const answer = stateOf(world).answer;
  expect(answer, 'a request was made').toBeDefined();
  const body = answer?.body ?? {};
  if (reason === 'forbidden') {
    expect(answer?.status).toBe(403);
    return;
  }
  const reasons = Array.isArray(body['reasons']) ? (body['reasons'] as string[]) : [];
  if (body['error'] === 'not-fit') {
    // A refused fit says every reason that applies: the scenario names the one that does.
    expect(reasons).toEqual([reason]);
  } else {
    expect(body['error']).toBe(reason);
  }
  expect(answer?.status).toBeGreaterThanOrEqual(400);
});

Then('no room was created', async ({ world }) => {
  const stillThere = (await listAs(world, 'Ana')).rooms;
  expect(stillThere.filter((row) => row.origin === 'platform')).toEqual([]);
  const view = await roomOf(world, 'Ana');
  expect(view === null || view.stage === 'closed' || view.stage === 'expired', 'Ana is in no open room').toBe(
    true,
  );
});

Then(
  'the room is in the Americas, ladder, softcore, Lord of Destruction, with room for 8',
  async ({ world }) => {
    const list = await listAs(world, 'Ana');
    expect(list.region).toBe('americas');
    const row = list.rooms.find((candidate) => candidate.id === thatRoom(world));
    expect(row).toMatchObject({ ladder: 'ladder', core: 'softcore', era: 'lod', capacity: 8 });
  },
);

Then(/^the room has room for (\d+)$/, async ({ world }, capacity: string) => {
  expect((await rowOfThat(world)).capacity).toBe(Number(capacity));
});

Then('Ana is its host and only member', async ({ world }) => {
  const view = await viewIn(world, 'Ana', thatRoom(world));
  expect(view?.members).toHaveLength(1);
  expect(view?.members[0]).toMatchObject({ accountId: world.player('Ana').accountId, role: 'host' });
});

Then(
  /^the room is "([a-z_]+)" and its game name starts with "([^"]+)"$/,
  async ({ world }, stage: string, prefix: string) => {
    const view = await viewIn(world, 'Ana', thatRoom(world));
    expect(view?.stage).toBe(stage);
    expect(view?.expectedGameName.startsWith(prefix)).toBe(true);
  },
);

Then('the room has no password', async ({ world }) => {
  expect((await viewIn(world, 'Ana', thatRoom(world)))?.password).toBe('');
});

Then(/^the room is listed with the tags? (.+)$/, async ({ world }, tags: string) => {
  expect((await rowOfThat(world)).tags).toEqual(tagsOf(tags));
});

// The conditions of an entry check (OPR-03, OPR-07): each takes one thing from Ana.
Given(/^Ana has no Battle\.net account linked$/, ({ world }) => {
  // A test account counts as linked only on an API with staging endpoints on; the plain API shares the database.
  stateOf(world).unlinked.add('Ana');
});

Given("Ana's agent is offline", async ({ world }) => {
  await passTimeExcept(world, 120_000, ['Ana']);
});

Given("Ana's site is closed", async ({ world }) => {
  const accountId = world.player('Ana').accountId ?? '';
  await world.stack.closeSiteStreams(accountId);
  await expect.poll(() => world.stack.siteStreamCount(accountId), { timeout: API_WAIT_MS }).toBe(0);
});

Given("Ana's character has no declared ladder and era", async ({ world }) => {
  const read = await world.currentAgentOf('Ana').send('/v1/me/characters', {
    method: 'POST',
    body: {
      characters: [
        {
          name: 'Plain',
          class: 'sorceress',
          level: 80,
          hardcore: false,
          unlockedDifficulties: ALL_DIFFICULTIES,
        },
      ],
    },
  });
  expect(read.status).toBe(204);
  stateOf(world).characterOf.set('Ana', 'Plain');
});

Given("Ana's character has not unlocked Hell", async ({ world }) => {
  await registerCharacter(world, 'Ana', ROOKIE);
  stateOf(world).characterOf.set('Ana', ROOKIE.name);
});

Given("Ana's character is level 30", async ({ world }) => {
  await registerCharacter(world, 'Ana', NEWBIE);
  stateOf(world).characterOf.set('Ana', NEWBIE.name);
});

Given('Ana created 5 rooms and closed each one within the last 10 minutes', async ({ world }) => {
  for (let made = 0; made < 5; made += 1) {
    const answer = await createAs(world, 'Ana', 'baal', 'hell', []);
    expect(answer.status, `room ${made + 1}`).toBe(201);
    await leaveAs(world, 'Ana', thatRoom(world));
  }
});

// --- One room at a time (OPR-04) -------------------------------------------------------------------------------------

Given('Ana is a member of an open room', async ({ world }) => {
  expect((await createAs(world, 'Ana', 'baal', 'hell', [])).status).toBe(201);
});

Given('Ana is a member of an open ready check', async ({ world }) => {
  await ensurePlayer(world, 'Dani');
  await joinAs(world, 'Ana', 'PvP', SORCERESS.name, 'Hell', 'Americas', { format: 'duel', rules: 'gm' });
  expect(world.last?.status, 'Ana queues').toBe(201);
  await joinAs(world, 'Dani', 'PvP', paladinOf('Dani').name, 'Hell', 'Americas', {
    format: 'duel',
    rules: 'gm',
  });
  expect(world.last?.status, 'Dani queues').toBe(201);
  await expect.poll(async () => readyCheckOf(world, 'Ana'), { timeout: API_WAIT_MS }).not.toBeNull();
});

Given(
  /^an open (\w+) room of (\w+)(?: on (Normal|Nightmare|Hell))?$/,
  async ({ world }, activity: string, owner: string, difficulty?: string) => {
    await ensurePlayer(world, owner);
    expect((await createAs(world, owner, activity, difficulty ?? 'Hell', [])).status).toBe(201);
  },
);

Given(
  /^a full (\w+) room of (\w+) on (Normal|Nightmare|Hell)$/,
  async ({ world }, activity: string, owner: string, difficulty: string) => {
    await seed(world, owner, {
      members: 8,
      activity: ACTIVITIES[activity.toLowerCase()] ?? 'baal',
      difficulty: difficulty.toLowerCase(),
    });
  },
);

When(/^(\w+) joins (\w+)'s room$/, async ({ world }, name: string, owner: string) => {
  await ensurePlayer(world, name);
  await joinAsPlayer(world, name, roomOfOwner(world, owner));
});

When(/^(\w+) joins that room$/, async ({ world }, name: string) => {
  await ensurePlayer(world, name);
  await joinAsPlayer(world, name, thatRoom(world));
});

When('Ana joins a room that does not exist', async ({ world }) => {
  await joinAsPlayer(world, 'Ana', '5f0c2c1e-0000-4000-8000-0000000000ff');
});

Given(/^(\w+) waits in the queue for a Baal match on Hell$/, async ({ world }, name: string) => {
  await joinAs(world, name, 'leveling', SORCERESS.name, 'Hell', 'Americas', {
    activity: 'baal',
    role: 'killer',
    minLevel: 70,
  });
  expect(world.last?.status, `${name} queues`).toBe(201);
});

async function ticketOf(world: World, name: string): Promise<unknown> {
  const answer = await requestAs(world, name, '/v1/queue/tickets/me', { method: 'GET' });
  expect(answer.status).toBe(200);
  return answer.body['ticket'] ?? null;
}

Then('Ana is no longer in the queue', async ({ world }) => {
  expect(await ticketOf(world, 'Ana')).toBeNull();
});

Then('Ana is still in the queue', async ({ world }) => {
  expect(await ticketOf(world, 'Ana')).not.toBeNull();
});

Then('Ana is in a room', async ({ world }) => {
  expect(await roomOf(world, 'Ana')).not.toBeNull();
});

// --- Listed (OPR-05) -------------------------------------------------------------------------------------------------

Given(/^(\w+) watches the room list$/, async ({ world }, name: string) => {
  await ensurePlayer(world, name);
  const stream = await world.openSiteStream(await world.sessionOf(name), undefined, '?rooms=1');
  expect(stream.status).toBe(200);
  await stream.waitFor((event) => event.type === 'rooms.snapshot', API_WAIT_MS);
  stateOf(world).watching.set(name, stream);
});

function changesOf(stream: EventStream): StreamEvent[] {
  return stream.events.filter((event) => event.type === 'rooms.changed');
}

function addedRows(stream: EventStream, roomId: string): Row[] {
  return changesOf(stream).flatMap((event) =>
    ((event.data as { added?: Row[] }).added ?? []).filter((row) => row.id === roomId),
  );
}

function removals(stream: EventStream, roomId: string): { id: string; reason: string }[] {
  return changesOf(stream).flatMap((event) =>
    ((event.data as { removed?: { id: string; reason: string }[] }).removed ?? []).filter(
      (removed) => removed.id === roomId,
    ),
  );
}

function watcher(world: World, name: string): EventStream {
  const stream = stateOf(world).watching.get(name);
  if (stream === undefined) {
    throw new Error(`${name} is not watching the room list`);
  }
  return stream;
}

Then(/^(\w+)'s list received that room as one added row$/, async ({ world }, name: string) => {
  const stream = watcher(world, name);
  await expect.poll(() => addedRows(stream, thatRoom(world)).length, { timeout: API_WAIT_MS }).toBe(1);
});

Then(
  'that row says Baal, Hell, ladder, softcore, Lord of Destruction, 1 of 8, the tag "fast-runs" and its origin is the platform',
  ({ world }) => {
    const [row] = addedRows(watcher(world, 'Bruno'), thatRoom(world));
    expect(row).toMatchObject({
      origin: 'platform',
      activity: 'baal',
      difficulty: 'hell',
      ladder: 'ladder',
      core: 'softcore',
      era: 'lod',
      members: 1,
      capacity: 8,
      tags: ['fast-runs'],
    });
  },
);

Given('a PvP duel room of Ana for 2 on Hell, ladder, Lord of Destruction', async ({ world }) => {
  expect((await createAs(world, 'Ana', 'duel1v1', 'Hell', [])).status).toBe(201);
});

Then(/^(\w+)'s list received that room as removed because it is full$/, async ({ world }, name: string) => {
  const stream = watcher(world, name);
  await expect
    .poll(() => removals(stream, thatRoom(world)).map((removed) => removed.reason), { timeout: API_WAIT_MS })
    .toEqual(['full']);
});

Then('Ana asking for the open rooms does not list it', async ({ world }) => {
  expect((await listAs(world, 'Ana')).rooms.map((row) => row.id)).not.toContain(thatRoom(world));
});

// --- Joining (OPR-06 … OPR-08) ---------------------------------------------------------------------------------------

Given(
  'Bruno is signed in with a Paladin level 82 on ladder in the Lord of Destruction era, his agent online and his site open',
  async ({ world }) => {
    await ensurePlayer(world, 'Bruno');
  },
);

Then(/^(\w+) is a member of the room after (\w+)$/, async ({ world }, name: string, owner: string) => {
  const view = await viewIn(world, name, thatRoom(world));
  expect(view?.members.map((member) => member.accountId)).toEqual([
    world.player(owner).accountId,
    world.player(name).accountId,
  ]);
});

Then(/^the room lists (\d+) of (\d+)$/, async ({ world }, members: string, capacity: string) => {
  expect(await rowOfThat(world)).toMatchObject({ members: Number(members), capacity: Number(capacity) });
});

Then(/^no ready check was opened for (\w+)$/, async ({ world }, name: string) => {
  expect(await readyCheckOf(world, name)).toBeNull();
});

Given(/^an open Baal room on Hell for non-ladder$/, async ({ world }) => {
  await seed(world, 'seeded', { members: 3, ladder: 'sc-nonladder' });
});

Given('an open Baal room on Hell in the Reign of the Warlock era', async ({ world }) => {
  await seed(world, 'seeded', { members: 3, era: 'rotw' });
});

Given('an open Baal room on Hell for hardcore', async ({ world }) => {
  await seed(world, 'seeded', { members: 3, ladder: 'hc-ladder' });
});

Given("an open Cows room on Hell, Ana's character locked to Nightmare", async ({ world }) => {
  await seed(world, 'seeded', { members: 3, activity: 'cows' });
  await registerCharacter(world, 'Ana', ROOKIE);
  stateOf(world).characterOf.set('Ana', ROOKIE.name);
});

Given("an open Chaos room on Hell, Ana's character level 30", async ({ world }) => {
  await seed(world, 'seeded', { members: 3, activity: 'chaos' });
  await registerCharacter(world, 'Ana', NEWBIE);
  stateOf(world).characterOf.set('Ana', NEWBIE.name);
});

Then('Ana is not in the room', async ({ world }) => {
  expect(await viewIn(world, 'Ana', thatRoom(world))).toBeUndefined();
});

Given('an open Baal room of Bruno in Europe', async ({ world }) => {
  await seed(world, 'Bruno', { members: 3, region: 'europe' });
});

Given(
  /^an open (leveling|PvP) room that is (formed|awaiting_host|created|active) with a free slot$/,
  async ({ world }, mode: string, stage: string) => {
    await seed(world, 'seeded', {
      members: mode === 'leveling' ? 3 : 1,
      activity: mode === 'leveling' ? 'baal' : 'duel1v1',
      stage,
    });
  },
);

Given(/^an open Baal room that is (full, 8 of 8|closed|expired)$/, async ({ world }, state: string) => {
  await seed(world, 'seeded', state.startsWith('full') ? { members: 8 } : { members: 3, stage: state });
});

Given('an open Baal room on Hell with 7 of 8 players', async ({ world }) => {
  await seed(world, 'seeded', { members: 7 });
});

Given('an open Baal room on Hell with 8 of 8 players', async ({ world }) => {
  // Seven places are held by players who are not accounts of the platform; the eighth is a real player who joins.
  await ensurePlayer(world, 'Dani');
  await seed(world, 'seeded', { members: 7 });
  expect((await joinAsPlayer(world, 'Dani', thatRoom(world))).status, 'Dani takes the last slot').toBe(200);
});

Given('Bruno and Carla are signed in and eligible', async ({ world }) => {
  await ensurePlayer(world, 'Bruno');
  await ensurePlayer(world, 'Carla');
});

When('Bruno and Carla join that room at the same moment', async ({ world }) => {
  const roomId = thatRoom(world);
  const answers = await Promise.all(
    ['Bruno', 'Carla'].map(async (name) => ({
      name,
      answer: await requestAs(world, name, `/v1/rooms/${roomId}/join`, {
        method: 'POST',
        body: { characterId: await requestCharacter(world, name) },
      }),
    })),
  );
  stateOf(world).raced.splice(0, stateOf(world).raced.length, ...answers.map((entry) => entry.answer));
  (stateOf(world) as State & { racers?: string[] }).racers = answers.map((entry) => entry.name);
});

Then('exactly one of them is a member', async ({ world }) => {
  const winners = stateOf(world).raced.filter((answer) => answer.status === 200);
  expect(winners).toHaveLength(1);
});

Then(/^the other is answered "([a-z-]+)"$/, ({ world }, reason: string) => {
  const refused = stateOf(world).raced.filter((answer) => answer.status !== 200);
  expect(refused).toHaveLength(1);
  expect(refused[0]?.body['error']).toBe(reason);
});

Then(/^the room holds (\d+) members$/, async ({ world }, count: string) => {
  const row = (await listAs(world, 'Ana')).rooms.find((candidate) => candidate.id === thatRoom(world));
  expect(row, 'a full room is not listed').toBeUndefined();
  const view = await viewIn(world, 'Bruno', thatRoom(world)).then(
    (found) => found ?? viewIn(world, 'Carla', thatRoom(world)),
  );
  expect(view?.members).toHaveLength(Number(count));
});

// --- A room in `active` and the joiner (OPR-09, OPR-10) --------------------------------------------------------------

/** A Baal room of Ana whose members have all read the game name: created by the host, then every member confirmed. */
async function activeRoomOfAna(world: World, others: readonly string[]): Promise<string> {
  expect((await createAs(world, 'Ana', 'baal', 'hell', [])).status).toBe(201);
  const roomId = thatRoom(world);
  await readGameName(world, 'Ana', roomId);
  for (const name of others) {
    await ensurePlayer(world, name);
    expect((await joinAsPlayer(world, name, roomId)).status, `${name} joins`).toBe(200);
    await readGameName(world, name, roomId);
  }
  await stageIs(world, roomId, 'active');
  return roomId;
}

Given('an active Baal room of Ana on Hell with 3 of 8 players, all confirmed', async ({ world }) => {
  await activeRoomOfAna(world, ['Dani', 'Eli']);
});

Given('an active Baal room of Ana on Hell where Bruno joined and is not confirmed', async ({ world }) => {
  const roomId = await activeRoomOfAna(world, ['Dani', 'Eli']);
  await ensurePlayer(world, 'Bruno');
  expect((await joinAsPlayer(world, 'Bruno', roomId)).status).toBe(200);
});

Then(/^the room is "([a-z_]+)"$/, async ({ world }, stage: string) => {
  await stageIs(world, thatRoom(world), stage);
});

Then('Bruno is a member who is not confirmed', async ({ world }) => {
  const view = await viewIn(world, 'Bruno', thatRoom(world));
  expect(view?.members.find((member) => member.accountId === world.player('Bruno').accountId)).toMatchObject({
    confirmed: false,
  });
});

Then('the other 3 members are still confirmed', async ({ world }) => {
  const view = await viewIn(world, 'Bruno', thatRoom(world));
  const others = (view?.members ?? []).filter(
    (member) => member.accountId !== world.player('Bruno').accountId,
  );
  expect(others).toHaveLength(3);
  expect(others.every((member) => member.confirmed === true)).toBe(true);
});

When(/^(\w+)'s agent reads the room's game name$/, async ({ world }, name: string) => {
  await readGameName(world, name, thatRoom(world));
});

Then(/^(\w+) is confirmed$/, async ({ world }, name: string) => {
  await expect
    .poll(
      async () => {
        const view = await viewIn(world, name, thatRoom(world));
        return view?.members.find((member) => member.accountId === world.player(name).accountId)?.confirmed;
      },
      { timeout: API_WAIT_MS },
    )
    .toBe(true);
});

Given('a created Baal room of Ana on Hell where Ana is confirmed', async ({ world }) => {
  expect((await createAs(world, 'Ana', 'baal', 'hell', [])).status).toBe(201);
  await readGameName(world, 'Ana', thatRoom(world));
  await stageIs(world, thatRoom(world), 'created');
});

Given('Bruno joined and the room is "created"', async ({ world }) => {
  await ensurePlayer(world, 'Bruno');
  expect((await joinAsPlayer(world, 'Bruno', thatRoom(world))).status).toBe(200);
  await stageIs(world, thatRoom(world), 'created');
});

Given('a created PvP room for 4 of Ana on Hell where Ana and Bruno are confirmed', async ({ world }) => {
  expect((await createAs(world, 'Ana', 'duel2v2', 'hell', [])).status).toBe(201);
  const roomId = thatRoom(world);
  await readGameName(world, 'Ana', roomId);
  await ensurePlayer(world, 'Bruno');
  expect((await joinAsPlayer(world, 'Bruno', roomId)).status).toBe(200);
  await readGameName(world, 'Bruno', roomId);
});

Then('the room still accepts joins', async ({ world }) => {
  expect((await rowOfThat(world)).acceptsJoin).toBe(true);
});

When("Carla and Dani join and their agents read the room's game name", async ({ world }) => {
  for (const name of ['Carla', 'Dani']) {
    await ensurePlayer(world, name);
    expect((await joinAsPlayer(world, name, thatRoom(world))).status, `${name} joins`).toBe(200);
    await readGameName(world, name, thatRoom(world));
  }
});

Then('the room no longer accepts joins', async ({ world }) => {
  await ensurePlayer(world, 'Eli');
  const answer = await joinAsPlayer(world, 'Eli', thatRoom(world));
  expect(answer.status).toBe(409);
  expect(['room-full', 'room-not-joinable']).toContain(answer.body['error']);
});

// --- The joiner's agent (OPR-11) -------------------------------------------------------------------------------------

Given('an open Baal room of Ana on Hell in run 1', async ({ world }) => {
  expect((await createAs(world, 'Ana', 'baal', 'hell', [])).status).toBe(201);
});

Then("Bruno's agent receives the assignment of run 1 with the room's game name", async ({ world }) => {
  const stream = await world.agentStreamOf(world.currentAgentOf('Bruno'));
  const view = await viewIn(world, 'Ana', thatRoom(world));
  const heard = await stream.waitFor(
    (event) =>
      event.type === 'room.assigned' && (event.data as { roomId?: string }).roomId === thatRoom(world),
    API_WAIT_MS,
  );
  expect(heard.data).toMatchObject({
    roomId: thatRoom(world),
    run: 1,
    expectedGameName: view?.expectedGameName,
  });
});

Then('Ana sees Bruno in the party, not confirmed', async ({ world }) => {
  const view = await viewIn(world, 'Ana', thatRoom(world));
  expect(view?.members.find((member) => member.accountId === world.player('Bruno').accountId)).toMatchObject({
    role: 'member',
    confirmed: false,
  });
});

Then("Bruno's agent was sent no command", async ({ world }) => {
  const stream = await world.agentStreamOf(world.currentAgentOf('Bruno'));
  for (const event of stream.events) {
    const parsed = AgentStreamEvent.safeParse({ type: event.type, data: event.data });
    expect(parsed.success, `the agent stream carries data events only, saw "${event.type}"`).toBe(true);
  }
});

Then('Bruno asking for his current room gets that room', async ({ world }) => {
  expect((await roomOf(world, 'Bruno'))?.roomId).toBe(thatRoom(world));
});

Then('Bruno is not the host', async ({ world }) => {
  const view = await viewIn(world, 'Bruno', thatRoom(world));
  expect(view?.members.find((member) => member.accountId === world.player('Bruno').accountId)?.role).toBe(
    'member',
  );
});

// --- Slots that reopen (OPR-12) --------------------------------------------------------------------------------------

When('one member leaves the room', async ({ world }) => {
  await leaveAs(world, 'Dani', thatRoom(world));
});

Then(
  /^(\w+)'s list received that room as one added row with (\d+) of 8$/,
  async ({ world }, name: string, members: string) => {
    const stream = watcher(world, name);
    await expect
      .poll(() => addedRows(stream, thatRoom(world)).map((row) => row.members), { timeout: API_WAIT_MS })
      .toEqual([Number(members)]);
  },
);

Then('Ana joining that room is accepted', async ({ world }) => {
  expect((await joinAsPlayer(world, 'Ana', thatRoom(world))).status).toBe(200);
});

When("one member's agent has been offline beyond the tolerance", async ({ world }) => {
  // A tolerance of 60 seconds after the 45 an agent may stay silent, with the sweep's second on top.
  await passTimeExcept(world, 150_000, ['Dani']);
  // The sweep that drops the member runs on the API's own timer: the step ends when it has, before any later step makes the
  // agent report again.
  await expect
    .poll(async () => (await viewIn(world, 'Dani', thatRoom(world))) === undefined, { timeout: API_WAIT_MS })
    .toBe(true);
});

Then(/^the room is listed again with (\d+) of 8$/, async ({ world }, members: string) => {
  await expect
    .poll(async () => (await findThat(world))?.members, { timeout: API_WAIT_MS })
    .toBe(Number(members));
});

When(/^(\w+) leaves the room$/, async ({ world }, name: string) => {
  await leaveAs(world, name, thatRoom(world));
});

Then('Bruno is the host', async ({ world }) => {
  const view = await viewIn(world, 'Bruno', thatRoom(world));
  expect(view?.members.find((member) => member.role === 'host')?.accountId).toBe(
    world.player('Bruno').accountId,
  );
});

Then(/^the room is listed with (\d+) of 8$/, async ({ world }, members: string) => {
  await expect
    .poll(async () => (await findThat(world))?.members, { timeout: API_WAIT_MS })
    .toBe(Number(members));
});

Then('the open rooms do not list it', async ({ world }) => {
  expect((await listAs(world, 'Ana')).rooms.map((row) => row.id)).not.toContain(thatRoom(world));
});

// --- Expiry (OPR-13) -------------------------------------------------------------------------------------------------

When("3 minutes pass without Ana's agent reading the game name", async ({ world }) => {
  await passTimeExcept(world, 3 * 60_000, []);
});

Then('Ana and Bruno are free to create or join another room', async ({ world }) => {
  for (const name of ['Ana', 'Bruno']) {
    const view = await roomOf(world, name);
    expect(view === null || view.roomId !== thatRoom(world) || view.stage === 'expired').toBe(true);
  }
  const expired = thatRoom(world);
  expect((await createAs(world, 'Ana', 'chaos', 'hell', [])).status, 'Ana opens another room').toBe(201);
  stateOf(world).that = expired;
});
