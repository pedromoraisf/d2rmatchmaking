// Steps of room-list (RLS-01 … RLS-15): the open rooms of the player's region, their filters, the fit of a character, and the
// list on the site stream. Black box: HTTP, the raw stream and the stack's controls. Rooms with a free slot are seeded through
// the staging API's test control, because a room opens from a match only and joining one past the queue is `open-rooms`.
// The stack's clock moves only when a step moves it, so a step that changes a room also passes the one-second window.
import { expect } from '@playwright/test';
import { SESSION_COOKIE, type World } from '../support/world.ts';
import type { EventStream, StreamEvent } from '../support/sse.ts';
import type { SeededRoom } from '../support/stack.ts';
import { Given, Then, When } from '../fixtures.ts';
import { answerAs, joinAs, readyPlayer, rememberCheck, roomOf, type QueueCharacter } from './queues.steps.ts';

/** The window the API holds a change before it leaves (room-list D-10). */
const WINDOW_MS = 1000;
/** NFR-01: a change reaches the site within 2 seconds. */
const NFR_01_MS = 2000;
/** How long a step waits to see that nothing arrives: longer than the window plus the clock's poll. */
const QUIET_MS = 1500;
const API_WAIT_MS = 15_000;

type Json = Record<string, unknown>;

interface Answer {
  readonly status: number;
  readonly body: Json;
}

interface Seeded {
  readonly roomId: string;
  readonly gameName: string;
  readonly kind: SeededRoom;
}

interface State {
  /** The last answer of `GET /v1/rooms`. */
  answer?: Answer;
  /** The rooms seeded by a step, by a label the Then steps use. */
  readonly rooms: Map<string, Seeded>;
  /** The rooms a "every activity" Given seeded. */
  grid: Seeded[];
  /** The character of Ana the requests name, and a character that is another player's. */
  sorceressId?: string | undefined;
  paladinId?: string | undefined;
  /** Ana's streams. */
  watching?: EventStream;
  notWatching?: EventStream;
  lateStream?: EventStream;
  /** The events the list stream held before the step that changed a room, to read only what came after. */
  seen: number;
  lastChangeAt?: number;
  /** A room seeded by the step in hand (opened, changed and ended in turn). */
  current?: Seeded;
  /** The sequence numbers of the three changes of RLS-14, and the snapshot of the stream opened between. */
  seqs: number[];
  lateSnapshotSeq?: number;
}

const states = new WeakMap<World, State>();

/** Lets another feature's steps leave their answer where "the request is refused as invalid" reads it (open-rooms). */
export function recordListAnswer(world: World, status: number, body: Json): void {
  stateOf(world).answer = { status, body };
}
function stateOf(world: World): State {
  const found = states.get(world) ?? { rooms: new Map(), grid: [], seen: 0, seqs: [] };
  states.set(world, found);
  return found;
}

const ALL_DIFFICULTIES = ['normal', 'nightmare', 'hell'];
const ANA = 'Ana';
const SORCERESS: QueueCharacter = {
  name: 'Sorc',
  class: 'sorceress',
  level: 80,
  hardcore: false,
  unlockedDifficulties: ALL_DIFFICULTIES,
  ladder: 'ladder',
  era: 'lod',
};

const ERA_WORDS: Readonly<Record<string, string>> = {
  'Lord of Destruction': 'lod',
  'Reign of the Warlock': 'rotw',
  Classic: 'classic',
};

function cookieOf(session: string): Record<string, string> {
  return { Cookie: `${SESSION_COOKIE}=${session}` };
}

/** `GET /v1/rooms?<query>` as the named player, or with no session. */
async function listAs(world: World, name: string | undefined, query: string): Promise<void> {
  const headers = name === undefined ? {} : cookieOf(await world.sessionOf(name));
  const response = await fetch(`${world.site.api}/v1/rooms${query === '' ? '' : `?${query}`}`, {
    headers,
    signal: AbortSignal.timeout(10_000),
  });
  stateOf(world).answer = {
    status: response.status,
    body: ((await response.json().catch(() => ({}))) as Json) ?? {},
  };
}

interface Row {
  readonly id: string;
  readonly origin: string;
  readonly gameName: string;
  readonly activity: string;
  readonly difficulty: string;
  readonly ladder: string;
  readonly core: string;
  readonly era: string;
  readonly stage: string;
  readonly members: number;
  readonly capacity: number;
  readonly acceptsJoin: boolean;
  readonly tags?: string[];
  readonly fit?: { ok: boolean; reasons?: string[] };
}

function rowsOf(world: World): Row[] {
  const answer = stateOf(world).answer;
  expect(answer?.status, 'the list answered 200').toBe(200);
  return (answer?.body['rooms'] ?? []) as Row[];
}

function rowOfRoom(world: World, label: string): Row {
  const seeded = stateOf(world).rooms.get(label);
  const row = rowsOf(world).find((candidate) => candidate.id === seeded?.roomId);
  expect(row, `the ${label} room is in the list`).toBeDefined();
  return row as Row;
}

async function seed(world: World, label: string, kind: SeededRoom): Promise<Seeded> {
  const made = await world.stack.seedRoom(kind);
  const seeded = { ...made, kind };
  stateOf(world).rooms.set(label, seeded);
  return seeded;
}

// --- Background ------------------------------------------------------------------------------------------------------

Given('the platform is running with a fake clock', async ({ world }) => {
  // The stack's staging API runs on a controllable clock (AD-045); a step that needs time passing moves it.
  expect(world.stack.staging.api, 'the staging API').toContain('http');
});

Given(
  'a signed-in player "Ana" in the Americas whose Sorceress is level 80 on ladder in the Lord of Destruction era',
  async ({ world }) => {
    await readyPlayer(world, ANA, SORCERESS, 'stream');
    const listed = await fetch(`${world.site.api}/v1/me/characters`, {
      headers: cookieOf(await world.sessionOf(ANA)),
    });
    const characters = ((await listed.json()) as { characters: { id: string; name: string }[] }).characters;
    stateOf(world).sorceressId = characters.find((character) => character.name === SORCERESS.name)?.id;
    expect(stateOf(world).sorceressId, "Ana's Sorceress").toBeDefined();
  },
);

// --- RLS-01 ----------------------------------------------------------------------------------------------------------

Given(
  'a match of a PvP duel on Hell, ladder, Lord of Destruction in the Americas has formed',
  async ({ world }) => {
    const alice: QueueCharacter = { ...SORCERESS, name: 'Sorc', level: 90 };
    const bob: QueueCharacter = { ...SORCERESS, name: 'Hammer', class: 'warlock', level: 90 };
    await readyPlayer(world, 'Alice', alice, 'stream');
    await readyPlayer(world, 'Bob', bob, 'stream');
    await joinAs(world, 'Alice', 'PvP', 'Sorc', 'Hell', 'Americas', { format: 'duel', rules: 'gm' });
    await joinAs(world, 'Bob', 'PvP', 'Hammer', 'Hell', 'Americas', { format: 'duel', rules: 'gm' });
    const check = await rememberCheck(world, 'Alice');
    for (const name of ['Alice', 'Bob']) {
      await answerAs(world, name, check?.id ?? '', 'accept');
    }
    await expect
      .poll(async () => (await roomOf(world, 'Bob'))?.roomId ?? null, { timeout: API_WAIT_MS })
      .not.toBeNull();
  },
);

When('the room of that match is read', async ({ world }) => {
  // The duel is full, so the list does not show it. Bob leaves, a slot frees, and the room is listed with what the match gave it.
  const room = await roomOf(world, 'Bob');
  const left = await fetch(`${world.site.api}/v1/lobby-rooms/${room?.roomId ?? ''}/leave`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: world.site.site,
      ...cookieOf(await world.sessionOf('Bob')),
    },
    body: '{}',
  });
  expect(left.status, 'Bob leaves the room').toBeLessThan(300);
  await listAs(world, ANA, '');
});

Then(
  'the room is in the Americas on ladder in the Lord of Destruction era with room for 2',
  async ({ world }) => {
    expect(stateOf(world).answer?.body['region']).toBe('americas');
    const rows = rowsOf(world);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      activity: 'duel1v1',
      difficulty: 'hell',
      ladder: 'ladder',
      core: 'softcore',
      era: 'lod',
      capacity: 2,
      members: 1,
    });
  },
);

Given('a room that was opened before rooms kept their facts and is still live', async ({ world }) => {
  await seed(world, 'legacy', { members: 3, legacy: true });
});

Then('that room is not in the list', async ({ world }) => {
  const legacy = stateOf(world).rooms.get('legacy');
  expect(rowsOf(world).map((row) => row.id)).not.toContain(legacy?.roomId);
});

// --- RLS-02, RLS-03, RLS-04 ------------------------------------------------------------------------------------------

Given('a leveling room for Baal on Hell in the Americas with 3 of 8 players', async ({ world }) => {
  await seed(world, 'baal', { members: 3, activity: 'baal', difficulty: 'hell', region: 'americas' });
});

Given('a leveling room for Cows on Normal in the Americas with 8 of 8 players', async ({ world }) => {
  await seed(world, 'cows', { members: 8, activity: 'cows', difficulty: 'normal', region: 'americas' });
});

Given('a leveling room for Chaos on Hell in the Americas that closed a minute ago', async ({ world }) => {
  await seed(world, 'chaos', {
    members: 3,
    activity: 'chaos',
    difficulty: 'hell',
    region: 'americas',
    stage: 'closed',
  });
});

When('Ana asks for the open rooms', async ({ world }) => {
  await listAs(world, ANA, '');
});

Then('the list has exactly the Baal room', async ({ world }) => {
  const baal = stateOf(world).rooms.get('baal');
  expect(rowsOf(world).map((row) => row.id)).toEqual([baal?.roomId]);
});

Then(
  'that row says Baal, Hell, ladder, softcore, Lord of Destruction, 3 of 8 and its stage',
  async ({ world }) => {
    expect(rowOfRoom(world, 'baal')).toMatchObject({
      activity: 'baal',
      difficulty: 'hell',
      ladder: 'ladder',
      core: 'softcore',
      era: 'lod',
      members: 3,
      capacity: 8,
      stage: 'created',
    });
  },
);

Then('that row says its origin is the platform', async ({ world }) => {
  expect(rowOfRoom(world, 'baal').origin).toBe('platform');
});

Given(
  'a Baal room opened at 10:00 and a Chaos room opened at 09:00, both with free slots',
  async ({ world }) => {
    await seed(world, 'baal', { members: 3, activity: 'baal', ageSeconds: 0 });
    await seed(world, 'chaos', { members: 3, activity: 'chaos', ageSeconds: 3600 });
  },
);

Then('the Chaos room comes before the Baal room', async ({ world }) => {
  const ids = rowsOf(world).map((row) => row.id);
  const state = stateOf(world);
  expect(ids).toEqual([state.rooms.get('chaos')?.roomId, state.rooms.get('baal')?.roomId]);
});

Given('a visitor with no session', async () => {
  // The visitor is the request below, sent with no cookie.
});

When('the visitor asks for the open rooms', async ({ world }) => {
  await listAs(world, undefined, '');
});

Then('the answer is "unauthenticated" and lists no room', async ({ world }) => {
  const answer = stateOf(world).answer;
  expect(answer?.status).toBe(401);
  expect(answer?.body['error']).toBe('unauthenticated');
  expect(answer?.body['rooms']).toBeUndefined();
});

Given('a Baal room in the Americas with free slots', async ({ world }) => {
  await seed(world, 'baal', { members: 3, activity: 'baal', region: 'americas' });
});

Given('a Baal room in Europe with free slots', async ({ world }) => {
  await seed(world, 'baal-europe', { members: 3, activity: 'baal', region: 'europe' });
});

Then('the list names the Americas as its region', async ({ world }) => {
  expect(stateOf(world).answer?.body['region']).toBe('americas');
});

Then('the list has only the Americas room', async ({ world }) => {
  expect(rowsOf(world).map((row) => row.id)).toEqual([stateOf(world).rooms.get('baal')?.roomId]);
});

When('Ana asks for the open rooms of Europe', async ({ world }) => {
  await listAs(world, ANA, 'region=europe');
});

Then('the request is refused as invalid', async ({ world }) => {
  expect(stateOf(world).answer?.status).toBe(400);
});

// --- RLS-05 ----------------------------------------------------------------------------------------------------------

/** Eight rooms that between them have every value of every filter, each with a free slot. */
Given('open rooms of every activity, difficulty, ladder and core in the Americas', async ({ world }) => {
  const kinds: SeededRoom[] = [
    { members: 3, activity: 'baal', difficulty: 'hell', ladder: 'sc-ladder' },
    { members: 3, activity: 'baal', difficulty: 'hell', ladder: 'hc-nonladder' },
    { members: 3, activity: 'baal', difficulty: 'normal', ladder: 'hc-ladder' },
    { members: 3, activity: 'chaos', difficulty: 'nightmare', ladder: 'sc-nonladder' },
    { members: 3, activity: 'cows', difficulty: 'hell', ladder: 'hc-ladder' },
    { members: 3, activity: 'tz', difficulty: 'normal', ladder: 'sc-ladder' },
    { members: 3, activity: 'heralds', difficulty: 'nightmare', ladder: 'hc-nonladder' },
    { members: 1, activity: 'duel1v1', difficulty: 'hell', ladder: 'sc-ladder' },
    { members: 3, activity: 'duel2v2', difficulty: 'normal', ladder: 'sc-nonladder' },
    { members: 3, activity: 'arena6', difficulty: 'nightmare', ladder: 'hc-ladder' },
  ];
  const state = stateOf(world);
  state.grid = [];
  for (const kind of kinds) {
    state.grid.push(await seed(world, `grid-${state.grid.length}`, kind));
  }
});

/** The filter words of the last request of each scenario, to count the rooms that should have come back. */
const lastFilter = new WeakMap<World, string>();
const capacityOf = (activity: string): number =>
  ({ duel1v1: 2, duel2v2: 4, arena6: 6 })[activity as 'duel1v1'] ?? 8;

/** What a filter word says about a seeded room. */
function matches(room: Seeded, filter: string): boolean {
  const ladder = room.kind.ladder ?? 'sc-ladder';
  const [name, value] = filter.split(' ');
  switch (name) {
    case 'origin':
      return value === 'platform';
    case 'activity':
      return room.kind.activity === value;
    case 'difficulty':
      return (room.kind.difficulty ?? 'hell') === value;
    case 'ladder':
      return (ladder.endsWith('-ladder') ? 'ladder' : 'non-ladder') === value;
    case 'core':
      return (ladder.startsWith('hc') ? 'hardcore' : 'softcore') === value;
    default:
      throw new Error(`no filter named "${name}"`);
  }
}

When(
  /^Ana asks for the open rooms with (origin|activity|difficulty|ladder|core) ([a-z0-9-]+)$/,
  async ({ world }, name: string, value: string) => {
    lastFilter.set(world, `${name} ${value}`);
    await listAs(world, ANA, `${name}=${value}`);
  },
);

Then(/^every room listed matches (.+)$/, async ({ world }, filter: string) => {
  const grid = stateOf(world).grid;
  const rows = rowsOf(world);
  expect(rows.length, 'the filter keeps some room').toBeGreaterThan(0);
  for (const row of rows) {
    const seeded = grid.find((room) => room.roomId === row.id);
    expect(seeded, `row ${row.gameName} is a seeded room`).toBeDefined();
    expect(matches(seeded as Seeded, filter), `${row.gameName} matches ${filter}`).toBe(true);
  }
});

Then('no matching room is missing', async ({ world }) => {
  // The filter text of the last request is in the answer's own rooms: recompute from the request's query.
  const filter = lastFilter.get(world);
  const expected = stateOf(world)
    .grid.filter((room) => room.kind.members < capacityOf(room.kind.activity ?? 'baal'))
    .filter((room) => (filter === undefined ? true : matches(room, filter)));
  expect(
    rowsOf(world)
      .map((row) => row.id)
      .sort(),
  ).toEqual(expected.map((room) => room.roomId).sort());
});

When(
  'Ana asks for the open rooms with activity baal, difficulty hell and core hardcore',
  async ({ world }) => {
    await listAs(world, ANA, 'activity=baal&difficulty=hell&core=hardcore');
  },
);

Then('every room listed is a Hell hardcore Baal room', async ({ world }) => {
  const rows = rowsOf(world);
  expect(rows.length).toBeGreaterThan(0);
  for (const row of rows) {
    expect(row).toMatchObject({ activity: 'baal', difficulty: 'hell', core: 'hardcore' });
  }
});

When('Ana asks for the open rooms with activity "rush"', async ({ world }) => {
  await listAs(world, ANA, 'activity=rush');
});

// --- RLS-06 ----------------------------------------------------------------------------------------------------------

Given('a leveling room for Baal that is active with 5 of 8 players', async ({ world }) => {
  await seed(world, 'baal', { members: 5, activity: 'baal', stage: 'active' });
});

Given('a PvP duel room that is active with 1 of 2 players after a member left', async ({ world }) => {
  await seed(world, 'duel-active', { members: 1, activity: 'duel1v1', stage: 'active' });
});

Given('a PvP duel room that is awaiting its host with 1 of 2 players', async ({ world }) => {
  await seed(world, 'duel-forming', { members: 1, activity: 'duel1v1', stage: 'awaiting_host' });
});

When('Ana asks for the open rooms with only rooms with a free slot', async ({ world }) => {
  await listAs(world, ANA, 'freeSlot=true');
});

Then('the list has the Baal room and the duel that is awaiting its host', async ({ world }) => {
  const state = stateOf(world);
  expect(
    rowsOf(world)
      .map((row) => row.id)
      .sort(),
  ).toEqual([state.rooms.get('baal')?.roomId, state.rooms.get('duel-forming')?.roomId].sort());
});

Then('the active duel is not in it', async ({ world }) => {
  expect(rowsOf(world).map((row) => row.id)).not.toContain(stateOf(world).rooms.get('duel-active')?.roomId);
});

Then('the duel is in the list and says it does not accept a join', async ({ world }) => {
  expect(rowOfRoom(world, 'duel-active').acceptsJoin).toBe(false);
});

// --- RLS-07, RLS-08 --------------------------------------------------------------------------------------------------

Given(
  'a leveling room for Baal on Hell on ladder in the Lord of Destruction era with free slots',
  async ({ world }) => {
    await seed(world, 'baal', {
      members: 3,
      activity: 'baal',
      difficulty: 'hell',
      ladder: 'sc-ladder',
      era: 'lod',
    });
  },
);

Given(
  /^a leveling room on (Normal|Nightmare|Hell) on (ladder|non-ladder) in the (Lord of Destruction|Reign of the Warlock) era with free slots$/,
  async ({ world }, difficulty: string, ladder: string, era: string) => {
    await seed(world, 'room', {
      members: 3,
      activity: 'baal',
      difficulty: difficulty.toLowerCase(),
      ladder: ladder === 'ladder' ? 'sc-ladder' : 'sc-nonladder',
      era: ERA_WORDS[era] ?? 'lod',
    });
  },
);

/** Registers a new Sorceress of Ana, with the declaration when there is one, and makes it the character the requests name. */
async function registerVariant(
  world: World,
  level: string,
  upTo: string,
  declaration: { ladder: string; era: string } | undefined,
): Promise<void> {
  const unlocked = ALL_DIFFICULTIES.slice(0, ALL_DIFFICULTIES.indexOf(upTo.toLowerCase()) + 1);
  const reading = {
    name: 'Variant',
    class: 'sorceress',
    level: Number(level),
    hardcore: false,
    unlockedDifficulties: unlocked,
  };
  const registered = await world.currentAgentOf(ANA).send('/v1/me/characters', {
    method: 'POST',
    body: { characters: [reading] },
  });
  expect(registered.status, 'the registration of the variant').toBe(204);
  const listed = await fetch(`${world.site.api}/v1/me/characters`, {
    headers: cookieOf(await world.sessionOf(ANA)),
  });
  const characters = ((await listed.json()) as { characters: { id: string; name: string }[] }).characters;
  const id = characters.find((character) => character.name === 'Variant')?.id ?? '';
  if (declaration !== undefined) {
    const declared = await fetch(`${world.site.api}/v1/me/characters/${id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Origin: world.site.site,
        ...cookieOf(await world.sessionOf(ANA)),
      },
      body: JSON.stringify(declaration),
    });
    expect(declared.status, 'the declaration of the variant').toBe(204);
  }
  stateOf(world).sorceressId = id;
}

Given(
  /^Ana's Sorceress is level (\d+), unlocked up to (Normal|Nightmare|Hell), on (ladder|non-ladder), (Lord of Destruction|Reign of the Warlock)$/,
  async ({ world }, level: string, upTo: string, ladder: string, era: string) => {
    await registerVariant(world, level, upTo, { ladder, era: ERA_WORDS[era] ?? 'lod' });
  },
);

Given(
  /^Ana's Sorceress is level (\d+), unlocked up to (Normal|Nightmare|Hell), with no ladder and era declared$/,
  async ({ world }, level: string, upTo: string) => {
    await registerVariant(world, level, upTo, undefined);
  },
);

When('Ana asks for the open rooms for her Sorceress', async ({ world }) => {
  await listAs(world, ANA, `characterId=${stateOf(world).sorceressId ?? ''}`);
});

Then('that row says her Sorceress fits', async ({ world }) => {
  const [row] = rowsOf(world);
  expect(row?.fit).toEqual({ ok: true });
});

Then(/^that row says her Sorceress does not fit because of (.+)$/, async ({ world }, reasons: string) => {
  const [row] = rowsOf(world);
  expect(row?.fit?.ok).toBe(false);
  expect([...(row?.fit?.reasons ?? [])].sort()).toEqual(
    reasons
      .split(',')
      .map((reason) => reason.trim())
      .sort(),
  );
});

Given("another player's Paladin", async ({ world }) => {
  const paladin: QueueCharacter = { ...SORCERESS, name: 'Smiter', class: 'paladin' };
  await readyPlayer(world, 'Bob', paladin, 'stream');
  const listed = await fetch(`${world.site.api}/v1/me/characters`, {
    headers: cookieOf(await world.sessionOf('Bob')),
  });
  const characters = ((await listed.json()) as { characters: { id: string; name: string }[] }).characters;
  stateOf(world).paladinId = characters.find((character) => character.name === 'Smiter')?.id;
});

When('Ana asks for the open rooms for that Paladin', async ({ world }) => {
  await listAs(world, ANA, `characterId=${stateOf(world).paladinId ?? ''}`);
});

Then('the answer is "not found"', async ({ world }) => {
  expect(stateOf(world).answer?.status).toBe(404);
});

Given(
  "a Baal room Ana's Sorceress fits and a Chaos room on non-ladder that she does not",
  async ({ world }) => {
    await seed(world, 'baal', { members: 3, activity: 'baal', ladder: 'sc-ladder', era: 'lod' });
    await seed(world, 'chaos', { members: 3, activity: 'chaos', ladder: 'sc-nonladder', era: 'lod' });
  },
);

When(
  'Ana asks for the open rooms for her Sorceress with only rooms my character can join',
  async ({ world }) => {
    await listAs(world, ANA, `characterId=${stateOf(world).sorceressId ?? ''}&joinable=true`);
  },
);

Then('the list has only the Baal room', async ({ world }) => {
  expect(rowsOf(world).map((row) => row.id)).toEqual([stateOf(world).rooms.get('baal')?.roomId]);
});

When(
  'Ana asks for the open rooms with only rooms my character can join and no character',
  async ({ world }) => {
    await listAs(world, ANA, 'joinable=true');
  },
);

// --- RLS-09, RLS-10 --------------------------------------------------------------------------------------------------

When('Ana asks for the open rooms from the origin "spotted"', async ({ world }) => {
  await listAs(world, ANA, 'origin=spotted');
});

Then('the list is empty', async ({ world }) => {
  expect(rowsOf(world)).toEqual([]);
});

Given('a leveling room for Baal with 3 of 8 players', async ({ world }) => {
  await seed(world, 'baal', { members: 3, activity: 'baal' });
});

Then('the row carries counts only', async ({ world }) => {
  const [row] = rowsOf(world);
  expect(Object.keys(row ?? {}).sort()).toEqual(
    [
      'acceptsJoin',
      'activity',
      'capacity',
      'core',
      'difficulty',
      'era',
      'gameName',
      'id',
      'ladder',
      'members',
      'origin',
      'stage',
      // The host's predefined tags, from open-rooms: labels of a closed set, never free text or a name.
      'tags',
    ].sort(),
  );
  expect(typeof row?.members).toBe('number');
  expect(Array.isArray(row?.tags)).toBe(true);
});

Then('the answer names no account, BattleTag or character', async ({ world }) => {
  const text = JSON.stringify(stateOf(world).answer?.body);
  expect(text).not.toMatch(/account|battletag|character|#test/i);
});

// --- RLS-11 … RLS-15: the stream -------------------------------------------------------------------------------------

async function openList(world: World, watching: boolean): Promise<EventStream> {
  const stream = await world.openSiteStream(
    await world.sessionOf(ANA),
    undefined,
    watching ? '?rooms=1' : '',
  );
  expect(stream.status, 'the stream opens').toBe(200);
  return stream;
}

const listEvents = (stream: EventStream): StreamEvent[] =>
  stream.events.filter((event) => event.type === 'rooms.snapshot' || event.type === 'rooms.changed');

const changesOf = (stream: EventStream): StreamEvent[] =>
  stream.events.filter((event) => event.type === 'rooms.changed');

/** Passes the one-second window of the API, so what changed leaves. */
async function passWindow(world: World): Promise<void> {
  await world.stack.advanceClock(WINDOW_MS);
}

Given("Ana's site is watching the room list", async ({ world }) => {
  const stream = await openList(world, true);
  await stream.waitFor((event) => event.type === 'rooms.snapshot', API_WAIT_MS);
  stateOf(world).watching = stream;
});

Given("Ana's site is watching the room list and a Baal room has 3 of 8 players", async ({ world }) => {
  await seed(world, 'baal', { members: 3, activity: 'baal' });
  const stream = await openList(world, true);
  await stream.waitFor((event) => event.type === 'rooms.snapshot', API_WAIT_MS);
  stateOf(world).watching = stream;
});

Given("Ana's site is watching the room list and a Baal room is listed", async ({ world }) => {
  await seed(world, 'baal', { members: 3, activity: 'baal' });
  const stream = await openList(world, true);
  await stream.waitFor((event) => event.type === 'rooms.snapshot', API_WAIT_MS);
  stateOf(world).watching = stream;
});

Given("Ana's site is watching the room list and two rooms are listed", async ({ world }) => {
  await seed(world, 'first', { members: 3, activity: 'baal' });
  await seed(world, 'second', { members: 3, activity: 'chaos' });
  const stream = await openList(world, true);
  await stream.waitFor((event) => event.type === 'rooms.snapshot', API_WAIT_MS);
  stateOf(world).watching = stream;
});

When("Ana's site opens its stream watching the room list", async ({ world }) => {
  const stream = await openList(world, true);
  await stream.waitFor((event) => event.type === 'rooms.snapshot', API_WAIT_MS);
  stateOf(world).watching = stream;
  await listAs(world, ANA, '');
});

Then('its first event is the list as it stands, with the region and a sequence number', async ({ world }) => {
  const [first] = (stateOf(world).watching as EventStream).events;
  expect(first?.type).toBe('rooms.snapshot');
  const data = first?.data as { region: string; seq: number; rooms: Row[] };
  expect(data.region).toBe('americas');
  expect(Number.isInteger(data.seq)).toBe(true);
});

Then('that event has the same rooms as asking for the open rooms', async ({ world }) => {
  const first = (stateOf(world).watching as EventStream).events[0];
  const streamed = (first?.data as { rooms: Row[] }).rooms;
  const asked = rowsOf(world).map((row) => {
    const wire: Record<string, unknown> = { ...row };
    delete wire['acceptsJoin'];
    delete wire['fit'];
    return wire;
  });
  expect(streamed).toEqual(asked);
});

When("Ana's site opens its stream without watching the room list", async ({ world }) => {
  stateOf(world).notWatching = await openList(world, false);
});

Then('it receives no room list event', async ({ world }) => {
  // A room changes and its window passes: a stream that did not ask for the list must hear nothing of it.
  const stream = stateOf(world).notWatching as EventStream;
  const room = stateOf(world).rooms.get('baal');
  await world.stack.changeRoom(room?.roomId ?? '', { members: 4 });
  await passWindow(world);
  await new Promise((resolve) => setTimeout(resolve, QUIET_MS));
  expect(listEvents(stream)).toEqual([]);
});

When('a fourth player joins the Baal room', async ({ world }) => {
  const room = stateOf(world).rooms.get('baal');
  stateOf(world).seen = changesOf(stateOf(world).watching as EventStream).length;
  await world.stack.changeRoom(room?.roomId ?? '', { members: 4 });
  await passWindow(world);
  stateOf(world).lastChangeAt = Date.now();
});

Then("within 2 seconds Ana's site is told that room now has 4 of 8", async ({ world }) => {
  const state = stateOf(world);
  const room = state.rooms.get('baal');
  const stream = state.watching as EventStream;
  const event = await stream.waitFor(
    (candidate) =>
      candidate.type === 'rooms.changed' &&
      (candidate.data as { changed: { id: string; members: number }[] }).changed.some(
        (change) => change.id === room?.roomId && change.members === 4,
      ),
    NFR_01_MS,
  );
  expect(event.type).toBe('rooms.changed');
});

When(
  'one room gains a player, then another, then the first loses one within one second',
  async ({ world }) => {
    const state = stateOf(world);
    const first = state.rooms.get('first')?.roomId ?? '';
    const second = state.rooms.get('second')?.roomId ?? '';
    state.seen = changesOf(state.watching as EventStream).length;
    await world.stack.changeRoom(first, { members: 4 });
    await world.stack.changeRoom(second, { members: 4 });
    await world.stack.changeRoom(first, { members: 5 });
    await passWindow(world);
  },
);

Then("Ana's site gets one change event", async ({ world }) => {
  const state = stateOf(world);
  const stream = state.watching as EventStream;
  await expect.poll(() => changesOf(stream).length - state.seen, { timeout: NFR_01_MS }).toBe(1);
  await new Promise((resolve) => setTimeout(resolve, QUIET_MS));
  expect(changesOf(stream).length - state.seen).toBe(1);
});

Then('each of the two rooms appears once, with its last state', async ({ world }) => {
  const state = stateOf(world);
  const event = changesOf(state.watching as EventStream)[state.seen];
  const changed = (event?.data as { changed: { id: string; members: number }[] }).changed;
  const first = state.rooms.get('first')?.roomId;
  const second = state.rooms.get('second')?.roomId;
  expect(changed.map((change) => change.id).sort()).toEqual([first, second].sort());
  expect(changed.find((change) => change.id === first)?.members).toBe(5);
  expect(changed.find((change) => change.id === second)?.members).toBe(4);
});

When('a player joins and leaves within one second', async ({ world }) => {
  const state = stateOf(world);
  const room = state.rooms.get('baal')?.roomId ?? '';
  state.seen = changesOf(state.watching as EventStream).length;
  await world.stack.changeRoom(room, { members: 4 });
  await world.stack.changeRoom(room, { members: 3 });
  await passWindow(world);
});

Then("Ana's site gets no change event", async ({ world }) => {
  const state = stateOf(world);
  await new Promise((resolve) => setTimeout(resolve, QUIET_MS));
  expect(changesOf(state.watching as EventStream).length - state.seen).toBe(0);
});

// RLS-13 -----------------------------------------------------------------------------------------------------------------

When('a room opens with a free slot', async ({ world }) => {
  const state = stateOf(world);
  const stream = state.watching as EventStream;
  state.seen = changesOf(stream).length;
  state.current = await seed(world, 'opened', { members: 3, activity: 'baal' });
  await passWindow(world);
  await stream.waitFor((event) => event.type === 'rooms.changed', NFR_01_MS);
});

const lastChange = (world: World): { added: Row[]; changed: Json[]; removed: Json[]; seq: number } => {
  const stream = stateOf(world).watching as EventStream;
  const events = changesOf(stream);
  return events[events.length - 1]?.data as { added: Row[]; changed: Json[]; removed: Json[]; seq: number };
};

Then('the change event carries that room whole', async ({ world }) => {
  const change = lastChange(world);
  const current = stateOf(world).current;
  expect(change.added.map((row) => row.id)).toEqual([current?.roomId]);
  expect(change.added[0]).toMatchObject({ members: 3, capacity: 8, origin: 'platform', activity: 'baal' });
});

When('that room gains a player', async ({ world }) => {
  const state = stateOf(world);
  const stream = state.watching as EventStream;
  const before = changesOf(stream).length;
  await world.stack.changeRoom(state.current?.roomId ?? '', { members: 4 });
  await passWindow(world);
  await expect.poll(() => changesOf(stream).length, { timeout: NFR_01_MS }).toBeGreaterThan(before);
});

Then("the change event carries only the room's id, its player count and its stage", async ({ world }) => {
  const change = lastChange(world);
  expect(change.added).toEqual([]);
  expect(change.changed).toEqual([{ id: stateOf(world).current?.roomId, members: 4, stage: 'created' }]);
  expect(Object.keys(change.changed[0] ?? {}).sort()).toEqual(['id', 'members', 'stage']);
});

When('that room fills', async ({ world }) => {
  const state = stateOf(world);
  const stream = state.watching as EventStream;
  const before = changesOf(stream).length;
  await world.stack.changeRoom(state.current?.roomId ?? '', { members: 8 });
  await passWindow(world);
  await expect.poll(() => changesOf(stream).length, { timeout: NFR_01_MS }).toBeGreaterThan(before);
});

Then(`the change event carries only the room's id and the reason "full"`, async ({ world }) => {
  const change = lastChange(world);
  expect(change.removed).toEqual([{ id: stateOf(world).current?.roomId, reason: 'full' }]);
  expect(change.changed).toEqual([]);
});

When(/^the room (is closed by its host|expires with no host)$/, async ({ world }, how: string) => {
  const state = stateOf(world);
  const stream = state.watching as EventStream;
  const before = changesOf(stream).length;
  const room = state.rooms.get('baal');
  await world.stack.changeRoom(room?.roomId ?? '', {
    stage: how === 'is closed by its host' ? 'closed' : 'expired',
  });
  await passWindow(world);
  await expect.poll(() => changesOf(stream).length, { timeout: NFR_01_MS }).toBeGreaterThan(before);
});

Then(
  /^Ana's site is told the room left, with the reason "(closed|expired)"$/,
  async ({ world }, reason: string) => {
    const change = lastChange(world);
    expect(change.removed).toEqual([{ id: stateOf(world).rooms.get('baal')?.roomId, reason }]);
  },
);

// RLS-14 -----------------------------------------------------------------------------------------------------------------

When('three changes leave the server in three separate seconds', async ({ world }) => {
  const state = stateOf(world);
  const stream = state.watching as EventStream;
  const wait = async (count: number): Promise<number> => {
    await expect.poll(() => changesOf(stream).length, { timeout: NFR_01_MS }).toBe(count);
    return (changesOf(stream)[count - 1]?.data as { seq: number }).seq;
  };
  state.seen = changesOf(stream).length;
  state.current = await seed(world, 'opened', { members: 3, activity: 'baal' });
  await passWindow(world);
  state.seqs.push(await wait(state.seen + 1));
  await world.stack.changeRoom(state.current.roomId, { members: 4 });
  await passWindow(world);
  state.seqs.push(await wait(state.seen + 2));
  // A stream that opens now, after the second change, starts from the list as the second change left it.
  const late = await openList(world, true);
  const snapshot = await late.waitFor((event) => event.type === 'rooms.snapshot', API_WAIT_MS);
  state.lateStream = late;
  state.lateSnapshotSeq = (snapshot.data as { seq: number }).seq;
  await world.stack.changeRoom(state.current.roomId, { members: 5 });
  await passWindow(world);
  state.seqs.push(await wait(state.seen + 3));
});

Then('their sequence numbers are one higher each than the one before', async ({ world }) => {
  const [first, second, third] = stateOf(world).seqs;
  expect([second, third]).toEqual([(first ?? 0) + 1, (first ?? 0) + 2]);
});

Then(
  "a stream opened after the second change starts with a list whose sequence number is the second's",
  async ({ world }) => {
    const state = stateOf(world);
    expect(state.lateSnapshotSeq).toBe(state.seqs[1]);
  },
);

// RLS-15 -----------------------------------------------------------------------------------------------------------------

When('a Baal room opens in Europe', async ({ world }) => {
  const state = stateOf(world);
  state.seen = listEvents(state.watching as EventStream).length;
  await seed(world, 'baal-europe', { members: 3, activity: 'baal', region: 'europe' });
  await passWindow(world);
});

Then("Ana's site gets no event", async ({ world }) => {
  const state = stateOf(world);
  await new Promise((resolve) => setTimeout(resolve, QUIET_MS));
  expect(listEvents(state.watching as EventStream).length - state.seen).toBe(0);
});
