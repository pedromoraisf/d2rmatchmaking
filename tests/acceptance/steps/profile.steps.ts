// Steps of profile (PRF-01 to PRF-14): the signed-in player's page for the account, the desktop agent, the characters the
// agent read and Preferences. Black box: the browser and HTTP only. The agent is the suite's simulated agent, which sends
// heartbeats and character readings with its token as the real one does. Characters are registered and declared with the
// steps of `characters`, a signed-in player and a paired agent come from `agents`, rooms are seeded as in `room-list`.
import { expect, type Locator, type Page } from '@playwright/test';
import { Given, Then, When } from '../fixtures.ts';
import type { GameState } from '../support/agent-client.ts';
import { SESSION_COOKIE, type World } from '../support/world.ts';
import { joinAs } from './queues.steps.ts';

type Json = Record<string, unknown>;

/** The origin of a request the site does not own (the same origin the Battle.net and declaration scenarios use). */
const OTHER_ORIGIN = 'https://elsewhere.example';
/** How many Tab presses a keyboard walk may take before it must have reached its control. */
const KEYBOARD_STOPS = 80;
/** Presses an arrow key may take to reach the wanted option of a radio group. */
const OPTION_STEPS = 4;
const SITE_WAIT_MS = 15_000;

const LADDER_TEXT: Readonly<Record<string, string>> = { ladder: 'Ladder', 'non-ladder': 'Non-ladder' };
const ERA_TEXT: Readonly<Record<string, string>> = {
  classic: 'Classic',
  expansion: 'Expansion',
  'reign of the warlock': 'Reign of the Warlock',
};
const LADDER_VALUE: Readonly<Record<string, string>> = { ladder: 'ladder', 'non-ladder': 'non-ladder' };
const ERA_VALUE: Readonly<Record<string, string>> = {
  classic: 'classic',
  expansion: 'lod',
  'reign of the warlock': 'rotw',
};

/** The state of the agent as the scenarios word it, and the heartbeat each sends (`null`: no heartbeat at all). */
const AGENT_STATES: Readonly<Record<string, GameState | null>> = {
  'online with the game closed': { running: false, screen: 'UNKNOWN' },
  'online with the game open on character select': { running: true, screen: 'CHARACTER_SELECT' },
  offline: null,
};

interface State {
  /** The page the profile steps read: the visitor's page, or a second tab of it. */
  page?: Page;
  /** The writes the page made, other than telemetry, since it opened (PRF-10). */
  writes: string[];
  /** The site refuses to store anything in this browser (PRF-09). */
  blockStorage: boolean;
  /** The last list of open rooms, and the rooms the scenario seeded. */
  rooms: { europe?: string; americas?: string; suiting?: string };
  list?: { status: number; rooms: Row[] };
  /** What a keyboard walk visited and whether each stop showed a focus ring (PRF-14). */
  walk?: { visited: string[]; rings: boolean[] };
}

interface Row {
  readonly id: string;
  readonly fit?: { ok: boolean; reasons?: string[] };
}

const states = new WeakMap<World, State>();
function stateOf(world: World): State {
  const found = states.get(world) ?? { writes: [], blockStorage: false, rooms: {} };
  states.set(world, found);
  return found;
}

function pageOf(world: World): Page {
  return stateOf(world).page ?? world.currentVisitor.page;
}

function wordValue<T>(table: Readonly<Record<string, T>>, word: string, what: string): T {
  const value = table[word];
  if (value === undefined) {
    throw new Error(`the scenarios use no ${what} "${word}"`);
  }
  return value;
}

/** The framed section of the profile with this name: a labelled region. */
function section(page: Page, name: string): Locator {
  return page.getByRole('region', { name, exact: true });
}

/** The card of one character in the profile's list. */
function card(page: Page, characterName: string): Locator {
  return section(page, 'Your characters')
    .getByRole('listitem')
    .filter({ has: page.getByText(characterName, { exact: true }) });
}

/** Opens the site signed in as the player in a new browser, and waits until it says so. The page stays on `/`. */
async function openSignedIn(world: World, name: string, width?: number): Promise<Page> {
  const state = stateOf(world);
  const session = await world.sessionOf(name);
  const visitor = await world.newVisitor();
  if (state.blockStorage) {
    // A browser that keeps nothing: every read and write of the site's storage throws (PRF-09).
    await visitor.context.addInitScript(() => {
      const refuse = () => {
        throw new Error('storage is blocked');
      };
      Object.defineProperty(window, 'localStorage', { get: refuse });
    });
  }
  if (width !== undefined) {
    await visitor.page.setViewportSize({ width, height: 800 });
  }
  visitor.page.on('request', (request) => {
    if (request.method() !== 'GET' && !request.url().includes('/v1/telemetry')) {
      state.writes.push(`${request.method()} ${request.url()}`);
    }
  });
  const previous = world.pendingSessionCookie;
  world.pendingSessionCookie = session;
  try {
    await world.openSite(visitor);
  } finally {
    world.pendingSessionCookie = previous;
  }
  await expect(
    visitor.page.getByText(`Signed in as ${name}`, { exact: true }),
    `"${name}" is signed in`,
  ).toBeVisible();
  world.player(name).visitor = visitor;
  state.page = visitor.page;
  return visitor.page;
}

/** Opens the profile page signed in as the player. */
async function openProfile(world: World, name: string, width?: number): Promise<Page> {
  const page = await openSignedIn(world, name, width);
  stateOf(world).writes.length = 0;
  await page.goto(`${world.site.site}/profile`);
  await expect(page.getByRole('heading', { level: 2, name: 'Profile', exact: true })).toBeVisible({
    timeout: SITE_WAIT_MS,
  });
  // A page that is reloaded loses this mark: "without a reload" is the mark still being there.
  await page.evaluate(() => {
    (window as unknown as { __profileMark?: number }).__profileMark = 1;
  });
  return page;
}

async function expectNoReload(page: Page): Promise<void> {
  expect(
    await page.evaluate(() => (window as unknown as { __profileMark?: number }).__profileMark),
    'the page was not reloaded',
  ).toBe(1);
}

function cookieOf(session: string): Record<string, string> {
  return { Cookie: `${SESSION_COOKIE}=${session}` };
}

/** The player's characters, as the API lists them. */
async function charactersOf(world: World, name: string): Promise<{ id: string; name: string }[]> {
  const response = await fetch(`${world.site.api}/v1/me/characters`, {
    headers: cookieOf(await world.sessionOf(name)),
    signal: AbortSignal.timeout(10_000),
  });
  expect(response.status, 'the character list answer').toBe(200);
  return ((await response.json()) as { characters: { id: string; name: string }[] }).characters;
}

async function characterIdOf(world: World, name: string, characterName: string): Promise<string> {
  const found = (await charactersOf(world, name)).find(
    (character) => character.name.toLowerCase() === characterName.toLowerCase(),
  );
  if (found === undefined) {
    throw new Error(`${name} has no character named "${characterName}"`);
  }
  return found.id;
}

/** `GET /v1/rooms` as the player, with the fit of the named character when there is one. */
async function listRooms(world: World, name: string, characterName?: string): Promise<void> {
  const query =
    characterName === undefined ? '' : `?characterId=${await characterIdOf(world, name, characterName)}`;
  const response = await fetch(`${world.site.api}/v1/rooms${query}`, {
    headers: cookieOf(await world.sessionOf(name)),
    signal: AbortSignal.timeout(10_000),
  });
  const body = ((await response.json().catch(() => ({}))) as Json) ?? {};
  stateOf(world).list = { status: response.status, rooms: (body['rooms'] ?? []) as Row[] };
}

function listed(world: World): Row[] {
  const list = stateOf(world).list;
  expect(list?.status, 'the list answered 200').toBe(200);
  return list?.rooms ?? [];
}

/** The player's presence as the API reads it. */
async function presenceBody(world: World, name: string): Promise<Json> {
  const presence = await world.presenceOf(name);
  expect(presence.status, 'the presence answer').toBe(200);
  return presence.body as Json;
}

/** Tabs until the control has the focus, or fails after KEYBOARD_STOPS presses. */
async function tabTo(page: Page, control: Locator): Promise<void> {
  for (let press = 0; press < KEYBOARD_STOPS; press += 1) {
    if (await control.evaluate((element) => element === document.activeElement)) {
      return;
    }
    await page.keyboard.press('Tab');
  }
  await expect(control, 'the keyboard reached the control').toBeFocused();
}

// --- PRF-01: the page ------------------------------------------------------------------------------------------------

When(/^(\w+) opens the site and follows the profile chip in the header$/, async ({ world }, name: string) => {
  const page = await openSignedIn(world, name);
  await page.getByRole('link', { name: `Signed in as ${name}`, exact: true }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Profile', exact: true })).toBeVisible();
});

Then(/^she is on "([^"]+)"$/, ({ world }, path: string) => {
  expect(new URL(pageOf(world).url()).pathname).toBe(path);
});

Then(/^she sees "([^"]+)" and "([^"]+)"$/, async ({ world }, first: string, second: string) => {
  for (const text of [first, second]) {
    await expect(pageOf(world).getByText(text, { exact: true }), `"${text}"`).toBeVisible();
  }
});

Then(
  /^she sees the sections "([^"]+)", "([^"]+)" and "([^"]+)" in that order$/,
  async ({ world }, first: string, second: string, third: string) => {
    const page = pageOf(world);
    const headings = await page.getByRole('heading', { level: 2 }).allTextContents();
    const wanted = [first, second, third];
    // The page's own title is "Profile"; the account section comes first and is not named by the scenario.
    const positions = wanted.map((heading) => headings.indexOf(heading));
    expect(
      positions.every((position) => position >= 0),
      `the headings ${headings.join(', ')}`,
    ).toBe(true);
    expect(
      [...positions].sort((a, b) => a - b),
      'the sections are in that order',
    ).toEqual(positions);
  },
);

Given(/^(\w+) is signed out$/, async ({ world }, name: string) => {
  const session = await world.sessionOf(name);
  const response = await fetch(`${world.site.api}/v1/auth/logout`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: world.site.site, ...cookieOf(session) },
    body: '{}',
    signal: AbortSignal.timeout(10_000),
  });
  expect(response.status, 'the sign-out').toBe(204);
});

When(/^she opens "([^"]+)"$/, async ({ world }, path: string) => {
  const visitor = await world.newVisitor();
  stateOf(world).page = visitor.page;
  await visitor.page.goto(`${world.site.site}${path}`);
  await expect(visitor.page.getByText('Loading…')).toHaveCount(0, { timeout: SITE_WAIT_MS });
});

Then('she sees the landing page', async ({ world }) => {
  await expect(
    pageOf(world).getByRole('heading', { level: 1, name: 'Find your party. Skip the lobby.' }),
  ).toBeVisible();
});

Then('she sees no account name and no character', async ({ world }) => {
  const page = pageOf(world);
  await expect(page.getByRole('heading', { name: 'Profile', exact: true })).toHaveCount(0);
  await expect(page.getByText('Signed in with Battle.net', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Your characters', exact: true })).toHaveCount(0);
});

// --- PRF-02, PRF-03, PRF-04: the characters --------------------------------------------------------------------------

Given(/^(\w+) has the profile open$/, async ({ world }, name: string) => {
  await openProfile(world, name);
});

When(/^(\w+) opens the profile$/, async ({ world }, name: string) => {
  await openProfile(world, name);
});

Then(/^the profile lists "([^"]+)" within 2 seconds$/, async ({ world }, characterName: string) => {
  await expect(
    section(pageOf(world), 'Your characters').getByText(characterName, { exact: true }),
    `"${characterName}" in the list`,
  ).toBeVisible({ timeout: 2_000 });
});

Then(
  /^she sees "([^"]+)", (\w+), level (\d+), (softcore|hardcore), with (.+) unlocked$/,
  async (
    { world },
    characterName: string,
    characterClass: string,
    level: string,
    mode: string,
    difficulties: string,
  ) => {
    const list = section(pageOf(world), 'Your characters');
    const texts = [
      characterName,
      characterClass.charAt(0).toUpperCase() + characterClass.slice(1),
      `Level ${level}`,
      mode.charAt(0).toUpperCase() + mode.slice(1),
      `Unlocked: ${difficulties}`,
    ];
    for (const text of texts) {
      await expect(list.getByText(text, { exact: true }), `"${text}" in the list`).toBeVisible();
    }
    await expect(list.getByText(/^Last read /).first(), 'the time it was read').toBeVisible();
  },
);

Then('she sees no control to add a character by hand', async ({ world }) => {
  const list = section(pageOf(world), 'Your characters');
  await expect(list.getByRole('button')).toHaveCount(0);
  await expect(list.getByRole('textbox')).toHaveCount(0);
});

// PRF-03: the player declares ladder and era with the keyboard alone: Tab into the card's form, arrow to the ladder, Tab to
// the era group, arrow to it, Tab to Save and press Enter.
When(
  /^(\w+) opens the profile and, using only the keyboard, declares "([^"]+)" as (ladder|non-ladder), (.+)$/,
  async ({ world }, name: string, characterName: string, ladder: string, era: string) => {
    const page = await openProfile(world, name);
    const cardOf = card(page, characterName);
    const ladderRadio = cardOf.getByRole('radio', {
      name: wordValue(LADDER_TEXT, ladder, 'ladder'),
      exact: true,
    });
    await tabTo(page, cardOf.getByRole('radio').first());
    for (let press = 0; press < OPTION_STEPS && !(await ladderRadio.isChecked()); press += 1) {
      await page.keyboard.press('ArrowDown');
    }
    await expect(ladderRadio, 'the ladder is chosen').toBeChecked();
    await page.keyboard.press('Tab');
    const eraRadio = cardOf.getByRole('radio', {
      name: wordValue(ERA_TEXT, era.toLowerCase(), 'era'),
      exact: true,
    });
    for (let press = 0; press < OPTION_STEPS && !(await eraRadio.isChecked()); press += 1) {
      await page.keyboard.press('ArrowDown');
    }
    await expect(eraRadio, 'the era is chosen').toBeChecked();
    await page.keyboard.press('Tab');
    await expect(
      cardOf.getByRole('button', { name: 'Save', exact: true }),
      'Save has the focus',
    ).toBeFocused();
    await page.keyboard.press('Enter');
  },
);

Then(
  /^she sees "([^"]+)" at level (\d+) as (ladder|non-ladder), (.+)$/,
  async ({ world }, characterName: string, level: string, ladder: string, era: string) => {
    const cardOf = card(pageOf(world), characterName);
    await expect(cardOf.getByText(`Level ${level}`, { exact: true })).toBeVisible();
    await expect(cardOf.getByText(wordValue(LADDER_TEXT, ladder, 'ladder'), { exact: true })).toBeVisible();
    await expect(
      cardOf.getByText(wordValue(ERA_TEXT, era.toLowerCase(), 'era'), { exact: true }),
    ).toBeVisible();
  },
);

Then(/^"([^"]+)" offers no control to change ladder or era$/, async ({ world }, characterName: string) => {
  const cardOf = card(pageOf(world), characterName);
  await expect(cardOf.getByRole('radio')).toHaveCount(0);
  await expect(cardOf.getByRole('button')).toHaveCount(0);
});

When(
  /^(\w+) opens the profile and chooses only ladder for "([^"]+)"$/,
  async ({ world }, name: string, characterName: string) => {
    const page = await openProfile(world, name);
    await card(page, characterName).getByRole('radio', { name: 'Ladder', exact: true }).check();
  },
);

// PRF-03: a declared character shows its ladder and era and says it is ready. The era is letters and spaces only, so the
// step of `characters` ("she sees "Sorc" as ladder, era") does not also match this longer text.
Then(
  /^she sees "([^"]+)" as (ladder|non-ladder), ([A-Za-z ]+) and "Ready to queue"$/,
  async ({ world }, characterName: string, ladder: string, era: string) => {
    const cardOf = card(pageOf(world), characterName);
    await expect(cardOf.getByText(wordValue(LADDER_TEXT, ladder, 'ladder'), { exact: true })).toBeVisible();
    await expect(
      cardOf.getByText(wordValue(ERA_TEXT, era.toLowerCase(), 'era'), { exact: true }),
    ).toBeVisible();
    await expect(cardOf.getByText('Ready to queue', { exact: true })).toBeVisible();
  },
);

Then(/^"Save" is off for "([^"]+)"$/, async ({ world }, characterName: string) => {
  await expect(
    card(pageOf(world), characterName).getByRole('button', { name: 'Save', exact: true }),
  ).toBeDisabled();
});

Then(/^"([^"]+)" shows "([^"]+)" in words$/, async ({ world }, characterName: string, reason: string) => {
  const cardOf = card(pageOf(world), characterName);
  await expect(cardOf.getByText(reason, { exact: true })).toBeVisible();
  await expect(cardOf.getByText('Ready to queue', { exact: true })).toHaveCount(0);
});

// PRF-04: the API refuses a queue entry for a character without ladder and era.
Then(/^(\w+) cannot queue with "([^"]+)"$/, async ({ world }, name: string, characterName: string) => {
  // The entry rules run in order: the agent must be online before the character is looked at (QUE-03, QUE-05).
  const heartbeat = await world.currentAgentOf(name).heartbeat({ running: false, screen: 'UNKNOWN' });
  expect(heartbeat.status, 'the heartbeat is accepted').toBe(204);
  await joinAs(world, name, 'PvP', characterName, 'Normal', 'Americas', { format: 'duel', rules: 'gm' });
  expect([409, 422], 'a refusal answers 409 or 422').toContain(world.last?.status);
  expect((world.last?.body as { error?: string } | undefined)?.error, 'the refusal reason').toBe(
    'undeclared-character',
  );
});

// --- PRF-05: the room list's reason ----------------------------------------------------------------------------------
// The room list is read through the API here (`GET /v1/rooms?characterId=`): its screen belongs to a later feature. The words
// the site shows for the reason `undeclared-character` are pinned by the unit tests of the profile and of the queue.

Given(/^an open platform room that suits a level 85 softcore Sorceress$/, async ({ world }) => {
  const made = await world.stack.seedRoom({
    members: 3,
    activity: 'baal',
    difficulty: 'normal',
    region: 'americas',
    ladder: 'sc-ladder',
    era: 'rotw',
  });
  stateOf(world).rooms.suiting = made.roomId;
});

When(/^(\w+) opens the room list with "([^"]+)"$/, async ({ world }, name: string, characterName: string) => {
  await listRooms(world, name, characterName);
});

Then(/^the room is not joinable and the reason reads "[^"]+"$/, ({ world }) => {
  const row = listed(world).find((candidate) => candidate.id === stateOf(world).rooms.suiting);
  expect(row, 'the room is in the list').toBeDefined();
  expect(row?.fit?.ok, 'the character does not fit').toBe(false);
  expect(row?.fit?.reasons, 'the reason is the undeclared character').toContain('undeclared-character');
});

When(
  /^(\w+) declares "([^"]+)" as (ladder|non-ladder), ((?!.* (?:from the site|without a session|from another origin)$)(?!.* from (?:"|a preview's address )).+)$/,
  async ({ world }, name: string, characterName: string, ladder: string, era: string) => {
    const response = await fetch(
      `${world.site.api}/v1/me/characters/${await characterIdOf(world, name, characterName)}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Origin: world.site.site,
          ...cookieOf(await world.sessionOf(name)),
        },
        body: JSON.stringify({
          ladder: wordValue(LADDER_VALUE, ladder, 'ladder'),
          era: wordValue(ERA_VALUE, era.toLowerCase(), 'era'),
        }),
        signal: AbortSignal.timeout(10_000),
      },
    );
    expect(response.status, 'the declaration is saved').toBe(204);
    await listRooms(world, name, characterName);
  },
);

Then('the room is joinable without a reload', ({ world }) => {
  const row = listed(world).find((candidate) => candidate.id === stateOf(world).rooms.suiting);
  expect(row?.fit, 'the character fits').toEqual({ ok: true });
});

// --- PRF-06 to PRF-08: the agent -------------------------------------------------------------------------------------

// "Ana's agent is offline" is the step of `open-rooms`, which moves the stack's clock past the 45-second rule for everyone but
// Ana; here "offline" means the agent was never heard, so the player is not Ana.
Given(
  /^(?!Ana')(\w+)'s agent is (online with the game closed|online with the game open on character select|offline)$/,
  async ({ world }, name: string, state: string) => {
    const heartbeat = wordValue(AGENT_STATES, state, 'agent state');
    if (heartbeat !== null) {
      const answer = await world.currentAgentOf(name).heartbeat(heartbeat);
      expect(answer.status, 'the heartbeat is accepted').toBe(204);
    }
  },
);

Then(/^the "([^"]+)" section shows "([^"]+)"$/, async ({ world }, name: string, text: string) => {
  await expect(section(pageOf(world), name).getByText(text, { exact: true }), `"${text}"`).toBeVisible();
});

Then('the section says the agent is read-only', async ({ world }) => {
  await expect(
    section(pageOf(world), 'Desktop agent').getByText('Read-only. The agent only looks at the game window.', {
      exact: true,
    }),
  ).toBeVisible();
});

Given(/^(\w+) has no paired agent$/, async ({ world }, name: string) => {
  const presence = await presenceBody(world, name);
  if (presence['status'] === 'paired') {
    const response = await fetch(`${world.site.api}/v1/agents/${String(presence['agentId'])}`, {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        Origin: world.site.site,
        ...cookieOf(await world.sessionOf(name)),
      },
      body: '{}',
      signal: AbortSignal.timeout(10_000),
    });
    expect(response.status, 'the agent is revoked').toBe(204);
  }
  expect(await presenceBody(world, name), 'no agent is paired').toEqual({ status: 'none' });
});

Then('she sees the steps to pair this PC', async ({ world }) => {
  const agent = section(pageOf(world), 'Desktop agent');
  await expect(agent.getByText('Type the code here', { exact: true })).toBeVisible();
  await expect(agent.getByLabel('Pairing code')).toBeVisible();
});

When(/^\w+'s agent stops sending heartbeats$/, async ({ world }) => {
  await world.stack.advanceClock(46_000);
});

Then(
  /^the "([^"]+)" section shows "([^"]+)" within (\d+) seconds$/,
  async ({ world }, name: string, text: string, seconds: string) => {
    await expect(section(pageOf(world), name).getByText(text, { exact: true }), `"${text}"`).toBeVisible({
      timeout: Number(seconds) * 1000,
    });
  },
);

When(/^\w+, using only the keyboard, asks to revoke her agent$/, async ({ world }) => {
  const page = pageOf(world);
  const revoke = section(page, 'Desktop agent').getByRole('button', { name: 'Revoke agent', exact: true });
  await tabTo(page, revoke);
  await page.keyboard.press('Enter');
});

Then(/^a dialog says "([^"]+)"$/, async ({ world }, text: string) => {
  await expect(pageOf(world).getByRole('dialog').getByText(text)).toBeVisible();
});

When('she confirms', async ({ world }) => {
  await pageOf(world).getByRole('dialog').getByRole('button', { name: 'Revoke', exact: true }).click();
});

Then("the revoked agent's token is refused", async ({ world }) => {
  const agent = world.paired[0];
  expect(agent, 'the scenario paired an agent').toBeDefined();
  const answer = await agent?.heartbeat({ running: false, screen: 'UNKNOWN' });
  expect(answer?.status, "the revoked agent's heartbeat").toBe(401);
});

When(/^\w+ asks to revoke her agent and presses Escape$/, async ({ world }) => {
  const page = pageOf(world);
  await section(page, 'Desktop agent').getByRole('button', { name: 'Revoke agent', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
});

Then('the dialog closes and the focus returns to the control that opened it', async ({ world }) => {
  const page = pageOf(world);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(
    section(page, 'Desktop agent').getByRole('button', { name: 'Revoke agent', exact: true }),
  ).toBeFocused();
});

Then(/^her (?:first )?agent is still paired$/, async ({ world }) => {
  expect((await presenceBody(world, 'Alice'))['status'], 'the agent is paired').toBe('paired');
});

When(
  /^(\w+) asks to pair another PC and enters a valid code from a second agent$/,
  async ({ world }, name: string) => {
    const page = pageOf(world);
    const second = world.newAgent();
    const shown = await second.requestPairingCode();
    expect(shown.status, 'the pairing code').toBe(201);
    const agent = section(page, 'Desktop agent');
    await agent.getByRole('button', { name: 'Pair another PC', exact: true }).click();
    await agent.getByLabel('Pairing code').fill(second.code ?? '');
    await agent.getByRole('button', { name: 'Pair agent', exact: true }).click();
    // The player's site has taken the code; the second agent collects its token as the real one does.
    await expect
      .poll(async () => (await second.claim()).status, { message: 'the second agent claims its token' })
      .toBe(200);
    world.player(name).agents.push(second);
    world.paired.push(second);
  },
);

Then('the "Desktop agent" section shows the second agent', async ({ world }) => {
  const answer = await world.lastAgent.heartbeat({ running: false, screen: 'UNKNOWN' });
  expect(answer.status, "the second agent's heartbeat").toBe(204);
  await expect(
    section(pageOf(world), 'Desktop agent').getByText('Online · game closed', { exact: true }),
  ).toBeVisible({ timeout: SITE_WAIT_MS });
});

Then("the first agent's token is refused", async ({ world }) => {
  const first = world.paired[0];
  const answer = await first?.heartbeat({ running: false, screen: 'UNKNOWN' });
  expect(answer?.status, "the first agent's heartbeat").toBe(401);
});

When(/^\w+ asks to pair another PC and enters a code that does not exist$/, async ({ world }) => {
  const agent = section(pageOf(world), 'Desktop agent');
  await agent.getByRole('button', { name: 'Pair another PC', exact: true }).click();
  await agent.getByLabel('Pairing code').fill('000000');
  await agent.getByRole('button', { name: 'Pair agent', exact: true }).click();
});

Then('she sees why the code was refused', async ({ world }) => {
  await expect(
    pageOf(world).getByRole('alert').getByText('This code is invalid or has expired.'),
  ).toBeVisible();
});

// --- PRF-09: the language --------------------------------------------------------------------------------------------

Given(/^\w+'s browser prefers English$/, ({ world }) => {
  world.locale = 'en-US';
});

Given(/^\w+'s browser refuses to store site data$/, ({ world }) => {
  stateOf(world).blockStorage = true;
});

When(
  /^(\w+) opens the profile and chooses Portuguese \(Brazil\) as the site language$/,
  async ({ world }, name: string) => {
    const page = await openProfile(world, name);
    await page.getByRole('combobox', { name: 'Language', exact: true }).selectOption('pt-BR');
  },
);

Then(/^the profile shows "([^"]+)" without a reload$/, async ({ world }, text: string) => {
  const page = pageOf(world);
  await expect(page.getByRole('region', { name: text, exact: true })).toBeVisible();
  await expectNoReload(page);
});

When('she opens the profile again in a new tab', async ({ world }) => {
  const state = stateOf(world);
  const tab = await world.currentVisitor.context.newPage();
  state.page = tab;
  await tab.goto(`${world.site.site}/profile`);
});

Then(/^the profile still shows "([^"]+)"$/, async ({ world }, text: string) => {
  await expect(pageOf(world).getByRole('region', { name: text, exact: true })).toBeVisible({
    timeout: SITE_WAIT_MS,
  });
});

Then('the language line says the agent follows the Windows display language', async ({ world }) => {
  await expect(
    pageOf(world).getByText('O idioma deste site. O agente segue o idioma de exibição do Windows.', {
      exact: true,
    }),
  ).toBeVisible();
});

// --- PRF-10: the hotkey ----------------------------------------------------------------------------------------------

Then(
  /^the "Preferences" section says the accept hotkey is set in the agent, in Agent options from the tray menu$/,
  async ({ world }) => {
    await expect(
      section(pageOf(world), 'Preferences').getByText(
        /Set in the agent, in Agent options from the tray menu/,
      ),
    ).toBeVisible();
  },
);

Then(/^it says the default is "([^"]+)"$/, async ({ world }, hotkey: string) => {
  await expect(section(pageOf(world), 'Preferences').getByText(`The default is ${hotkey}.`)).toBeVisible();
});

Then(/^it does not show "([^"]+)" as her current key$/, async ({ world }, hotkey: string) => {
  const text = await section(pageOf(world), 'Preferences').innerText();
  expect(
    text.replace(`The default is ${hotkey}.`, ''),
    'the hotkey is named only as the default',
  ).not.toContain(hotkey);
});

Then('it has no field that changes the hotkey', async ({ world }) => {
  const preferences = section(pageOf(world), 'Preferences');
  await expect(preferences.getByRole('textbox')).toHaveCount(0);
  await expect(preferences.getByLabel(/hotkey|shortcut/i)).toHaveCount(0);
});

Then('the site sent the agent no command', ({ world }) => {
  expect(stateOf(world).writes, 'the page wrote nothing while the profile was open').toEqual([]);
});

// --- PRF-11: the region ----------------------------------------------------------------------------------------------

Given('a platform room in Europe and a platform room in the Americas are open', async ({ world }) => {
  const europe = await world.stack.seedRoom({ members: 3, activity: 'baal', region: 'europe' });
  const americas = await world.stack.seedRoom({ members: 3, activity: 'baal', region: 'americas' });
  const rooms = stateOf(world).rooms;
  rooms.europe = europe.roomId;
  rooms.americas = americas.roomId;
});

Given('Alice sees the Americas room on the room list', async ({ world }) => {
  await listRooms(world, 'Alice');
  expect(listed(world).map((row) => row.id)).toContain(stateOf(world).rooms.americas);
});

When(/^(\w+) opens the profile and chooses Europe as her region$/, async ({ world }, name: string) => {
  const page = await openProfile(world, name);
  const saved = page.waitForResponse(
    (response) => response.url().endsWith('/v1/me/region') && response.request().method() === 'PUT',
  );
  await page.getByRole('combobox', { name: 'Region', exact: true }).selectOption('europe');
  expect((await saved).status(), 'the region is saved').toBe(204);
});

Then('she sees "Europe" chosen', async ({ world }) => {
  await expect(pageOf(world).getByRole('combobox', { name: 'Region', exact: true })).toHaveValue('europe');
});

Then('the room list shows the Europe room and not the Americas room', async ({ world }) => {
  await listRooms(world, 'Alice');
  const ids = listed(world).map((row) => row.id);
  expect(ids, 'the Europe room is listed').toContain(stateOf(world).rooms.europe);
  expect(ids, 'the Americas room is not listed').not.toContain(stateOf(world).rooms.americas);
});

When(
  /^(\w+) sets the region to "([^"]*)" (from the site|without a session|from another origin)$/,
  async ({ world }, name: string, region: string, how: string) => {
    const response = await fetch(`${world.site.api}/v1/me/region`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Origin: how === 'from another origin' ? OTHER_ORIGIN : world.site.site,
        ...(how === 'without a session' ? {} : cookieOf(await world.sessionOf(name))),
      },
      body: JSON.stringify({ region }),
      signal: AbortSignal.timeout(10_000),
    });
    world.last = { status: response.status, body: await response.json().catch(() => undefined) };
  },
);

Then(/^(\w+)'s region is still "([^"]+)"$/, async ({ world }, name: string, region: string) => {
  const response = await fetch(`${world.site.api}/v1/me`, {
    headers: cookieOf(await world.sessionOf(name)),
    signal: AbortSignal.timeout(10_000),
  });
  expect(((await response.json()) as Json)['region'], `${name}'s region`).toBe(region);
});

// --- PRF-14: keyboard and phone --------------------------------------------------------------------------------------

/** The accessible name of the focused control: its label, its aria-label or its text. */
function focusedName(page: Page): Promise<string> {
  return page.evaluate(() => {
    const element = document.activeElement as HTMLElement | null;
    if (element === null) {
      return '';
    }
    const labelled = (element as HTMLInputElement).labels?.[0]?.textContent;
    return (element.getAttribute('aria-label') ?? labelled ?? element.textContent ?? '').trim();
  });
}

When(/^(\w+) opens the profile and presses Tab through the page$/, async ({ world }, name: string) => {
  const page = await openProfile(world, name);
  const visited: string[] = [];
  const rings: boolean[] = [];
  for (let press = 0; press < KEYBOARD_STOPS; press += 1) {
    await page.keyboard.press('Tab');
    const focused = await focusedName(page);
    if (focused === '' || visited.at(-1) === focused) {
      continue;
    }
    visited.push(focused);
    rings.push(
      await page.evaluate(() => {
        const style = getComputedStyle(document.activeElement as Element);
        return style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0;
      }),
    );
    // The walk ends at the last control the scenario names; what comes after is the browser's own chrome.
    if (focused === 'Region') {
      break;
    }
  }
  stateOf(world).walk = { visited, rings };
});

Then(
  /^the focus visits Sign out, the agent's controls, the character's declaration, the language and the region, in that order$/,
  ({ world }) => {
    const visited = stateOf(world).walk?.visited ?? [];
    const wanted = ['Sign out', 'Pair another PC', 'Revoke agent', 'Ladder', 'Classic', 'Language', 'Region'];
    // Walk the names in the order they were reached: each wanted control comes after the one before it.
    let from = 0;
    for (const name of wanted) {
      const at = visited.indexOf(name, from);
      expect(
        at,
        `"${name}" is reached after the previous control (${visited.join(' > ')})`,
      ).toBeGreaterThanOrEqual(0);
      from = at + 1;
    }
  },
);

Then('every focused control shows a focus ring', ({ world }) => {
  const rings = stateOf(world).walk?.rings ?? [];
  expect(rings.length, 'the walk reached controls').toBeGreaterThan(0);
  expect(rings.every(Boolean), `every control has a ring (${rings.join(', ')})`).toBe(true);
});

When(
  /^(\w+) opens the profile on a screen (\d+) pixels wide$/,
  async ({ world }, name: string, width: string) => {
    await openProfile(world, name, Number(width));
  },
);

// "the page does not scroll sideways" is the step of `site-shell`: it reads the visitor's page, which is the profile here.
