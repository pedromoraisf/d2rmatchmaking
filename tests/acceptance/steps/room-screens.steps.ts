// Steps of room-screens (RSC-01 to RSC-26): what the room, the run in progress and the ways a room ends look like on the site.
// Black box: the stack's API and its clock, the simulated agents (an observation is an HTTP post, as in lobby-rooms) and the
// browser. The room itself is lobby-rooms' business; these steps only read what the screens show and drive the controls on
// them. The Background and the Givens that form the room are lobby-rooms' steps.
//
// Two clocks. The stack's clock moves the server's time (the sweeps run and the expiry comes). The page's own clock is the
// browser's: a countdown the page draws from the server's times follows the page's time, so a step that has the server pass time
// and then reads a countdown reads it the way a returning player does (after a reload), and the one scenario that needs the page's
// time to run past the server's moves the page's clock alone (`page.clock`).
import { expect, type Page } from '@playwright/test';
import { Given, Then, When } from '../fixtures.ts';
import { shownEnglish, shownKeys, siteCatalogues } from '../support/journey-text.ts';
import {
  closeRoomOnSite,
  currentStep,
  expectShownStage,
  gameNameOf,
  partyTile,
  partyTiles,
  roomScreen,
  runRow,
  stageLabels,
} from '../support/room-ui.ts';
import type { World } from '../support/world.ts';
import { shownTexts } from './journeys.steps.ts';
import { expectStage, pageOf, roomViewOf, toStage } from './lobby-rooms.steps.ts';
import { openSiteFor, passTime } from './queues.steps.ts';

/** A page shows a change within this long of the observation or the action behind it (NFR-01). */
const SITE_LIMIT_MS = 2_000;
/** What a stage change may take beyond the sites: the API stores it from a request or a sweep. */
const API_WAIT_MS = 15_000;

/** The class and level of each player's character, as the party tiles show them. */
const TILE_TEXT: Record<string, RegExp> = { Alice: /Sorceress.*Level 90/, Bob: /Warlock.*Level 90/ };

interface ScreensState {
  /** The seconds a countdown or a clock showed when a step first read it. */
  seconds?: number;
  /** The name the next run card showed. */
  nextName?: string;
  /** How many requests each visitor's page had made when a change was made. */
  requestsBefore: Map<string, number>;
  /** The pages whose own clock was taken over. */
  clocked: WeakSet<Page>;
}

const states = new WeakMap<World, ScreensState>();

function stateOf(world: World): ScreensState {
  let state = states.get(world);
  if (state === undefined) {
    state = { requestsBefore: new Map(), clocked: new WeakSet() };
    states.set(world, state);
  }
  return state;
}

/** `m:ss` or `h:mm:ss` as the seconds it says. */
function secondsOf(text: string): number {
  const parts = text.trim().split(':').map(Number);
  expect(
    parts.every((part) => Number.isInteger(part)),
    `a clock reading, got "${text}"`,
  ).toBe(true);
  return parts.reduce((total, part) => total * 60 + part, 0);
}

/** The countdown of the room screen or the run clock of the in-game screen: the first `time` of the screen. */
async function clockOn(page: Page): Promise<number> {
  const time = roomScreen(page).locator('time').first();
  await expect(time, 'a clock on the screen').toBeVisible({ timeout: API_WAIT_MS });
  return secondsOf((await time.textContent()) ?? '');
}

/** Reads the page the way a returning player does: from the times the server gives now. */
async function reloadedClock(page: Page): Promise<number> {
  await page.reload();
  return clockOn(page);
}

/** Takes the page's own clock over, once, so a step can move the page's time alone. */
async function takeClock(world: World, page: Page): Promise<void> {
  const state = stateOf(world);
  if (!state.clocked.has(page)) {
    await page.clock.install();
    state.clocked.add(page);
  }
}

/** The player's agent reports the game name of the room's current run, as its Party step does. */
async function agentSees(world: World, name: string): Promise<void> {
  const room = await roomViewOf(world, name);
  await world.observe(world.currentAgentOf(name), room.roomId, {
    type: 'GAME_NAME_SEEN',
    value: room.expectedGameName,
    run: room.run,
  });
  expect(world.last?.status, `the observation of ${name}'s agent`).toBe(202);
}

/** Tab presses a keyboard walk may take before the control must hold the focus. */
const KEYBOARD_STOPS = 80;

async function tabUntilFocused(page: Page, control: ReturnType<Page['locator']>): Promise<void> {
  for (let press = 0; press < KEYBOARD_STOPS; press += 1) {
    if (await control.evaluate((element) => element === document.activeElement)) {
      return;
    }
    await page.keyboard.press('Tab');
  }
  throw new Error('the keyboard walk never reached the control');
}

/** Every open site of the scenario by player name, in the order the scenarios name them. */
function openSites(world: World, names: readonly string[]): Page[] {
  return names.map((name) => pageOf(world, name));
}

// --- Opening the site, in a state and a language -------------------------------------------------------------------------

When('Alice and Bob open the site', async ({ world }) => {
  await openSiteFor(world, 'Alice');
  await openSiteFor(world, 'Bob');
});

// The sites of the Background already show the room: these steps say who is looking, and wait for the room to be there.
Given('Alice and Bob have the site open', async ({ world }) => {
  for (const page of openSites(world, ['Alice', 'Bob'])) {
    await expect(roomScreen(page)).toBeVisible({ timeout: API_WAIT_MS });
  }
});

Given('Alice, Bob and Cara have the site open', async ({ world }) => {
  for (const page of openSites(world, ['Alice', 'Bob', 'Cara'])) {
    await expect(roomScreen(page)).toBeVisible({ timeout: API_WAIT_MS });
  }
});

When(/^(\w+) reloads the site$/, async ({ world }, name: string) => {
  await pageOf(world, name).reload();
});

Given("Bob's language is Brazilian Portuguese", ({ world }) => {
  world.locale = 'pt-BR';
});

Given('the viewport is 390 pixels wide', () => {
  // The width is set on the page that is checked (the Then steps of RSC-25): a page opened after this keeps the default size.
});

// --- RSC-01, RSC-02: the headline and the stages -----------------------------------------------------------------------

Then(
  /^Alice's room screen says to create the game and offers "([^"]+)" and "([^"]+)"$/,
  async ({ world }, close: string, leave: string) => {
    const page = pageOf(world, 'Alice');
    await expect(page.getByRole('heading', { level: 2, name: 'Create the game' })).toBeVisible();
    await expect(page.getByRole('button', { name: close, exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: leave, exact: true })).toBeVisible();
  },
);

Then(
  /^Bob's room screen says he is waiting for the host and offers "([^"]+)" only$/,
  async ({ world }, leave: string) => {
    const page = pageOf(world, 'Bob');
    await expect(page.getByRole('heading', { level: 2, name: 'Waiting for the host' })).toBeVisible();
    await expect(page.getByRole('button', { name: leave, exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Close room', exact: true })).toHaveCount(0);
  },
);

Then("both show the room's activity and difficulty", async ({ world }) => {
  for (const page of openSites(world, ['Alice', 'Bob'])) {
    await expect(roomScreen(page).getByText('PvP · Hell', { exact: true })).toBeVisible();
  }
});

Then('Bob sees the steps Formed, Awaiting host, Created and Active', async ({ world }) => {
  await expect(stageLabels(pageOf(world, 'Bob'))).toHaveText([
    'Formed',
    'Awaiting host',
    'Created',
    'Active',
  ]);
});

Then(
  'Formed is marked reached, Awaiting host is the current step and Created and Active are marked to come',
  async ({ world }) => {
    const steps = pageOf(world, 'Bob')
      .getByRole('list', { name: 'Room stages', exact: true })
      .getByRole('listitem');
    await expect(steps.nth(0)).toContainText('Reached');
    await expect(steps.nth(1)).toContainText('Current step');
    await expect(steps.nth(2)).toContainText('To come');
    await expect(steps.nth(3)).toContainText('To come');
  },
);

Then('the current step is exposed to assistive technology as the current step', async ({ world }) => {
  const page = pageOf(world, 'Bob');
  await expect(page.locator('[aria-current="step"]')).toHaveCount(1);
  await expect(currentStep(page)).toHaveText('Awaiting host');
});

When("the host's agent sees the game name in the Party panel", async ({ world }) => {
  const bob = world.player('Bob').visitor;
  // The site's first read follows the opening of its stream: wait until the page has gone quiet, so what is counted after is
  // what the change itself caused.
  let seen = -1;
  while (bob !== undefined && seen !== bob.requests.length) {
    seen = bob.requests.length;
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
  stateOf(world).requestsBefore.set('Bob', bob?.requests.length ?? 0);
  await agentSees(world, 'Alice');
});

Then('Created becomes the current step', async ({ world }) => {
  await expect(currentStep(pageOf(world, 'Bob'))).toHaveText('Created', { timeout: SITE_LIMIT_MS });
});

// --- RSC-03: the game name ------------------------------------------------------------------------------------------------

Then(
  /^Bob sees the room's game name with "([^"]+)" and a copy button$/,
  async ({ world }, noPassword: string) => {
    const page = pageOf(world, 'Bob');
    const room = await roomViewOf(world, 'Bob');
    await expect(gameNameOf(page)).toHaveText(room.expectedGameName);
    await expect(roomScreen(page).getByText(noPassword, { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Copy game name', exact: true })).toBeVisible();
  },
);

When('Bob presses the copy button', async ({ world }) => {
  const visitor = world.player('Bob').visitor;
  expect(visitor, 'Bob has a site open').toBeDefined();
  await visitor?.context.grantPermissions(['clipboard-read', 'clipboard-write'], {
    origin: new URL(visitor.page.url()).origin,
  });
  await visitor?.page.getByRole('button', { name: 'Copy game name', exact: true }).click();
});

Then('Bob sees that the game name was copied', async ({ world }) => {
  await expect(pageOf(world, 'Bob').getByText('Game name copied.', { exact: true })).toBeVisible();
});

Given("Bob's browser refuses clipboard writes", async ({ world }) => {
  // Bob's site opens after this step, so the refusal is in place before the page's own scripts run.
  const session = await world.sessionOf('Bob');
  const visitor = await world.newVisitor();
  await visitor.context.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: () => Promise.reject(new Error('clipboard refused')) },
    });
  });
  const previous = world.pendingSessionCookie;
  world.pendingSessionCookie = session;
  try {
    await world.openSite(visitor);
  } finally {
    world.pendingSessionCookie = previous;
  }
  world.player('Bob').visitor = visitor;
});

When('Bob opens the site and presses the copy button', async ({ world }) => {
  const page = pageOf(world, 'Bob');
  await expect(roomScreen(page)).toBeVisible({ timeout: API_WAIT_MS });
  await page.getByRole('button', { name: 'Copy game name', exact: true }).click();
});

Then('Bob is told to press Ctrl+C', async ({ world }) => {
  await expect(pageOf(world, 'Bob').getByRole('alert')).toContainText('Ctrl+C');
});

Then('the game name is selected', async ({ world }) => {
  const page = pageOf(world, 'Bob');
  const room = await roomViewOf(world, 'Bob');
  expect(await page.evaluate(() => window.getSelection()?.toString() ?? '')).toBe(room.expectedGameName);
});

// --- RSC-04: what to do ------------------------------------------------------------------------------------------------------

Then(
  'Alice sees to create a public game with the exact name and no password, to open the Party panel, and the 3-minute rule',
  async ({ world }) => {
    const room = await roomViewOf(world, 'Alice');
    const steps = pageOf(world, 'Alice').getByRole('list', { name: 'What to do', exact: true });
    await expect(steps).toContainText(`Create a public game named ${room.expectedGameName} with no password`);
    await expect(steps).toContainText('open the Party panel');
    await expect(steps).toContainText('within 3 minutes');
  },
);

Then(
  'Bob sees to join the game with the exact name, to open the Party panel, and that the screen updates by itself',
  async ({ world }) => {
    const room = await roomViewOf(world, 'Bob');
    const steps = pageOf(world, 'Bob').getByRole('list', { name: 'What to do', exact: true });
    await expect(steps).toContainText(
      `The host creates a public game named ${room.expectedGameName} with no password`,
    );
    await expect(steps).toContainText('Join it from the Game List');
    await expect(steps).toContainText('open the Party panel');
    await expect(steps).toContainText('updates on its own');
  },
);

// --- RSC-05, RSC-06: the party and presence --------------------------------------------------------------------------------

Then(
  'Bob sees two party tiles in join order, each with a class code, the class and the level',
  async ({ world }) => {
    const tiles = partyTiles(pageOf(world, 'Bob'));
    await expect(tiles).toHaveCount(2);
    await expect(tiles.nth(0)).toContainText('SO');
    await expect(tiles.nth(0)).toContainText(TILE_TEXT['Alice'] ?? /Alice/);
    await expect(tiles.nth(1)).toContainText('WL');
    await expect(tiles.nth(1)).toContainText(TILE_TEXT['Bob'] ?? /Bob/);
  },
);

Then("Alice's tile carries the host mark and Bob's tile carries the you mark", async ({ world }) => {
  const page = pageOf(world, 'Bob');
  await expect(partyTile(page, TILE_TEXT['Alice'] ?? /Alice/)).toContainText('Host');
  await expect(partyTile(page, TILE_TEXT['Bob'] ?? /Bob/)).toContainText('You');
  await expect(partyTile(page, TILE_TEXT['Alice'] ?? /Alice/)).not.toContainText('You');
});

Then(
  'above the tiles Bob sees how many members are in game against how many are in the room',
  async ({ world }) => {
    await expect(pageOf(world, 'Bob').getByText('0 / 2 in game', { exact: true })).toBeVisible();
  },
);

Then('Alice is shown as in game and Bob as waiting', async ({ world }) => {
  const page = pageOf(world, 'Bob');
  await expect(partyTile(page, TILE_TEXT['Alice'] ?? /Alice/)).toHaveAttribute('data-presence', 'in-game');
  await expect(partyTile(page, TILE_TEXT['Bob'] ?? /Bob/)).toHaveAttribute('data-presence', 'waiting');
});

Then("there is no control to confirm anyone's presence", async ({ world }) => {
  const page = pageOf(world, 'Bob');
  await expect(partyTiles(page).getByRole('button')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /confirm|mark|in game/i })).toHaveCount(0);
});

Then("the screen says each player's own desktop agent confirms it", async ({ world }) => {
  await expect(
    pageOf(world, 'Bob').getByText("Presence is confirmed by each player's desktop agent.", { exact: true }),
  ).toBeVisible();
});

When("Bob's agent sees the game name in the Party panel", async ({ world }) => {
  await agentSees(world, 'Bob');
});

Then('Bob is shown as in game', async ({ world }) => {
  await expect(partyTile(pageOf(world, 'Bob'), TILE_TEXT['Bob'] ?? /Bob/)).toHaveAttribute(
    'data-presence',
    'in-game',
    { timeout: SITE_LIMIT_MS },
  );
});

Given("Bob's agent sees Bob in another game", async ({ world }) => {
  // The server records "elsewhere" only for a member the agent has confirmed (ARL-10): Bob's agent sees the room's game first.
  await agentSees(world, 'Bob');
  const room = await roomViewOf(world, 'Bob');
  await world.observe(world.currentAgentOf('Bob'), room.roomId, {
    type: 'OTHER_GAME_SEEN',
    value: '',
    run: room.run,
  });
  expect(world.last?.status, "the observation of Bob's agent").toBe(202);
});

Then('Alice sees Bob as in another game', async ({ world }) => {
  const page = pageOf(world, 'Alice');
  await expect(partyTile(page, TILE_TEXT['Bob'] ?? /Bob/)).toContainText('In another game');
  await expect(partyTile(page, TILE_TEXT['Bob'] ?? /Bob/)).toHaveAttribute('data-presence', 'elsewhere');
});

// --- RSC-07: the time left --------------------------------------------------------------------------------------------------

Then(
  'Bob sees the time left before the room expires as minutes and seconds, 3 minutes at most',
  async ({ world }) => {
    const page = pageOf(world, 'Bob');
    const seconds = await reloadedClock(page);
    expect(seconds, 'the time left').toBeLessThanOrEqual(180);
    expect(seconds, 'the time left').toBeGreaterThan(150);
    stateOf(world).seconds = seconds;
  },
);

When('1 minute passes', async ({ world }) => {
  await passTime(world, 60_000);
});

Then('the time left is about 1 minute shorter', async ({ world }) => {
  const before = stateOf(world).seconds ?? 0;
  const now = await reloadedClock(pageOf(world, 'Bob'));
  expect(Math.abs(before - 60 - now), `${now} s left after 1 minute from ${before} s`).toBeLessThanOrEqual(5);
  stateOf(world).seconds = now;
});

Then('the time left is the same as before the reload, within a second', async ({ world }) => {
  const before = stateOf(world).seconds ?? -100;
  const now = await clockOn(pageOf(world, 'Bob'));
  expect(Math.abs(before - now), `${now} s left after the reload, ${before} s before it`).toBeLessThanOrEqual(
    2,
  );
});

When(
  "the countdown on Bob's screen reaches zero before the server has expired the room",
  async ({ world }) => {
    const page = pageOf(world, 'Bob');
    await takeClock(world, page);
    await page.clock.runFor(181_000);
    await expect(roomScreen(page).locator('time').first()).toHaveText('0:00', { timeout: SITE_LIMIT_MS * 3 });
  },
);

Then("Bob's screen still shows the room and no expired message", async ({ world }) => {
  const page = pageOf(world, 'Bob');
  await expect(roomScreen(page)).toBeVisible();
  await expect(page.getByText('The room expired', { exact: true })).toHaveCount(0);
});

When('3 minutes have passed on the server', async ({ world }) => {
  await passTime(world, 3 * 60_000);
});

Then("Bob's screen shows that the room expired", async ({ world }) => {
  await expect(pageOf(world, 'Bob').getByText('The room expired', { exact: true })).toBeVisible({
    timeout: API_WAIT_MS,
  });
});

// --- RSC-08: leaving and closing --------------------------------------------------------------------------------------------

When(/^(\w+) presses "(Close room|Leave room)"$/, async ({ world }, name: string, label: string) => {
  await pageOf(world, name).getByRole('button', { name: label, exact: true }).click();
});

When(/^(\w+) presses "Leave room" again$/, async ({ world }, name: string) => {
  await pageOf(world, name).getByRole('button', { name: 'Leave room', exact: true }).click();
});

Then('Alice is asked to confirm in a dialog and the room is still open', async ({ world }) => {
  await expect(
    pageOf(world, 'Alice').getByRole('dialog', { name: 'Close the room?', exact: true }),
  ).toBeVisible();
  await expectStage(world, 'Alice', 'awaiting_host');
});

When('Alice cancels', async ({ world }) => {
  await pageOf(world, 'Alice')
    .getByRole('dialog', { name: 'Close the room?', exact: true })
    .getByRole('button', { name: 'Keep room open', exact: true })
    .click();
});

Then('the room is still open and the focus is back on "Close room"', async ({ world }) => {
  await expectStage(world, 'Alice', 'awaiting_host');
  await expect(pageOf(world, 'Alice').getByRole('button', { name: 'Close room', exact: true })).toBeFocused();
});

When('Alice presses "Close room" and confirms', async ({ world }) => {
  await closeRoomOnSite(pageOf(world, 'Alice'));
});

Given('the server refuses the next room action', async ({ world }) => {
  for (const page of openSites(world, ['Alice', 'Bob'])) {
    let refused = false;
    await page.route(/\/api\/v1\/lobby-rooms\/[^/]+\/(leave|close|runs)$/u, async (route) => {
      if (!refused) {
        refused = true;
        await route.fulfill({ status: 409, contentType: 'application/json', body: '{}' });
        return;
      }
      await route.continue();
    });
  }
});

Then('Bob is told the action did not go through', async ({ world }) => {
  await expect(pageOf(world, 'Bob').getByRole('alert')).toHaveText(
    'The action did not go through. Try again.',
  );
});

Then("Bob's screen still shows the room", async ({ world }) => {
  await expect(roomScreen(pageOf(world, 'Bob'))).toBeVisible();
});

// --- RSC-09, RSC-10, RSC-11: the in-game screen ------------------------------------------------------------------------------

Then('Alice sees the in-game screen with run 1 and no stage steps', async ({ world }) => {
  const page = pageOf(world, 'Alice');
  await expect(page.getByRole('heading', { level: 2, name: 'Run 1', exact: true })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Room stages', exact: true })).toHaveCount(0);
});

Then("Alice's site shows the in-game screen with run 2, and no stage steps", async ({ world }) => {
  const page = pageOf(world, 'Alice');
  await expect(page.getByRole('heading', { level: 2, name: 'Run 2', exact: true })).toBeVisible({
    timeout: SITE_LIMIT_MS,
  });
  await expect(page.getByRole('list', { name: 'Room stages', exact: true })).toHaveCount(0);
});

Then('Alice sees a run clock of about 2 minutes', async ({ world }) => {
  const seconds = await reloadedClock(pageOf(world, 'Alice'));
  expect(Math.abs(seconds - 120), `${seconds} s on the run clock`).toBeLessThanOrEqual(10);
  stateOf(world).seconds = seconds;
});

Then('the run clock is the same, within a second', async ({ world }) => {
  const before = stateOf(world).seconds ?? -100;
  const now = await clockOn(pageOf(world, 'Alice'));
  expect(
    Math.abs(before - now),
    `${now} s on the clock after the reload, ${before} s before`,
  ).toBeLessThanOrEqual(3);
});

Then(
  /^Bob sees the current game name, "([^"]+)" and a copy button$/,
  async ({ world }, noPassword: string) => {
    const page = pageOf(world, 'Bob');
    const room = await roomViewOf(world, 'Bob');
    await expect(gameNameOf(page)).toHaveText(room.expectedGameName);
    await expect(roomScreen(page).getByText(noPassword, { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Copy game name', exact: true })).toBeVisible();
  },
);

Then('Bob sees that his agent confirmed him for this run', async ({ world }) => {
  await expect(pageOf(world, 'Bob').getByText('Confirmed by your agent', { exact: true })).toBeVisible();
});

Then('Bob sees that his agent is waiting to see the new game', async ({ world }) => {
  await expect(
    pageOf(world, 'Bob').getByText('Waiting for your agent to see the new game', { exact: true }),
  ).toBeVisible({ timeout: SITE_LIMIT_MS });
});

// --- RSC-12: the in-game party ---------------------------------------------------------------------------------------------

Then('Alice sees both party tiles with their presence', async ({ world }) => {
  const tiles = partyTiles(pageOf(world, 'Alice'));
  await expect(tiles).toHaveCount(2);
  await expect(tiles.nth(0)).toHaveAttribute('data-presence', /^(waiting|in-game|elsewhere)$/u);
  await expect(tiles.nth(1)).toHaveAttribute('data-presence', /^(waiting|in-game|elsewhere)$/u);
});

Then('Alice is told a free slot opens in the room list when someone leaves', async ({ world }) => {
  await expect(
    pageOf(world, 'Alice').getByText('A free slot opens in the room list when someone leaves.', {
      exact: true,
    }),
  ).toBeVisible();
});

// --- RSC-13, RSC-14: the next run -------------------------------------------------------------------------------------------

/** The next run card of the in-game screen. */
function nextRunCard(page: Page) {
  return roomScreen(page)
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Next run', exact: true }) });
}

const GAME_NAME_PATTERN = /^mm[a-z]+[nmh]-\d+$/u;

Then('Alice sees the next run\'s name and "Start next run"', async ({ world }) => {
  const page = pageOf(world, 'Alice');
  const name = (await nextRunCard(page).locator('code').textContent()) ?? '';
  expect(name, 'the next run name').toMatch(GAME_NAME_PATTERN);
  stateOf(world).nextName = name;
  await expect(page.getByRole('button', { name: 'Start next run', exact: true })).toBeEnabled();
});

Then('the game name of run 2 is the name Alice saw before', async ({ world }) => {
  await expect
    .poll(async () => (await roomViewOf(world, 'Alice')).run, { timeout: API_WAIT_MS, message: 'run 2' })
    .toBe(2);
  expect((await roomViewOf(world, 'Alice')).expectedGameName, 'the name of run 2').toBe(
    stateOf(world).nextName,
  );
});

Then('Alice now sees the name of run 3 as the next run', async ({ world }) => {
  const page = pageOf(world, 'Alice');
  await expect(nextRunCard(page).locator('code')).not.toHaveText(stateOf(world).nextName ?? '', {
    timeout: SITE_LIMIT_MS * 3,
  });
  expect((await nextRunCard(page).locator('code').textContent()) ?? '').toMatch(GAME_NAME_PATTERN);
});

Then("Bob sees the next run's name and that the host starts it", async ({ world }) => {
  const page = pageOf(world, 'Bob');
  expect((await nextRunCard(page).locator('code').textContent()) ?? '').toMatch(GAME_NAME_PATTERN);
  await expect(page.getByText('The host starts the next run.', { exact: true })).toBeVisible();
});

Then('Bob has no "Start next run" button', async ({ world }) => {
  await expect(pageOf(world, 'Bob').getByRole('button', { name: 'Start next run', exact: true })).toHaveCount(
    0,
  );
});

Given('the room is Active on run 1 and the server has reserved no next name', async ({ world }) => {
  await toStage(world, false, 'active');
  const room = await roomViewOf(world, 'Alice');
  expect(room.nextGameName, 'the room reserved a name when it opened').not.toBeNull();
  await world.stack.clearReservedName(room.roomId);
  expect((await roomViewOf(world, 'Alice')).nextGameName, 'the room now holds none').toBeNull();
  await pageOf(world, 'Alice').reload();
});

Then('Alice sees the next run card without a name and "Start next run" disabled', async ({ world }) => {
  const page = pageOf(world, 'Alice');
  await expect(page.getByText('The next game name is not ready yet.', { exact: true })).toBeVisible();
  await expect(nextRunCard(page).locator('code')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Start next run', exact: true })).toBeDisabled();
});

Then('Alice and Bob each see run 2, its new game name and a clock that starts again', async ({ world }) => {
  await expect
    .poll(async () => (await roomViewOf(world, 'Alice')).run, { timeout: API_WAIT_MS, message: 'run 2' })
    .toBe(2);
  const room = await roomViewOf(world, 'Alice');
  for (const page of openSites(world, ['Alice', 'Bob'])) {
    await expect(page.getByRole('heading', { level: 2, name: 'Run 2', exact: true })).toBeVisible({
      timeout: SITE_LIMIT_MS,
    });
    await expect(gameNameOf(page)).toHaveText(room.expectedGameName);
    expect(await clockOn(page), 'the run clock starts again').toBeLessThanOrEqual(30);
  }
});

Then('each is told in a status message that run 2 was opened with that name', async ({ world }) => {
  await expect
    .poll(async () => (await roomViewOf(world, 'Alice')).run, { timeout: API_WAIT_MS, message: 'run 2' })
    .toBe(2);
  const room = await roomViewOf(world, 'Alice');
  for (const page of openSites(world, ['Alice', 'Bob'])) {
    await expect(
      page
        .getByRole('status')
        .filter({ hasText: `Run 2 opened. The game name is ${room.expectedGameName}.` }),
    ).toBeVisible({
      timeout: SITE_LIMIT_MS,
    });
  }
});

// --- RSC-15: the run history ---------------------------------------------------------------------------------------------------

Given('the room is Active on run 2 after run 1 lasted 6 minutes', async ({ world }) => {
  await toStage(world, false, 'active');
  const first = (await roomViewOf(world, 'Alice')).expectedGameName;
  await passTime(world, 6 * 60_000);
  await pageOf(world, 'Alice').getByRole('button', { name: 'Start next run', exact: true }).click();
  await expect
    .poll(async () => (await roomViewOf(world, 'Alice')).run, { timeout: API_WAIT_MS, message: 'run 2' })
    .toBe(2);
  expect((await roomViewOf(world, 'Alice')).expectedGameName, 'a new game name').not.toBe(first);
  await agentSees(world, 'Alice');
  await agentSees(world, 'Bob');
  await expectStage(world, 'Alice', 'active', 2);
});

Then(
  'Bob sees run 1 with its game name and its duration, and run 2 marked as now with the time it has run',
  async ({ world }) => {
    const page = pageOf(world, 'Bob');
    const room = await roomViewOf(world, 'Bob');
    const [first, second] = room.runs;
    expect(room.runs, 'two runs').toHaveLength(2);
    await expect(runRow(page, 1, first?.gameName ?? '', false)).toContainText(/6:0\d/u);
    await expect(runRow(page, 2, second?.gameName ?? '')).toContainText(/Now · \d+:\d{2}/u);
  },
);

Then('Bob sees how long the room has been open', async ({ world }) => {
  await expect(pageOf(world, 'Bob').getByText(/^Room open for \d+:\d{2}$/u)).toBeVisible();
});

// --- RSC-16, RSC-17, RSC-18, RSC-19, RSC-20: the endings --------------------------------------------------------------------------

Then(
  'Alice and Bob each see that the game was not created within 3 minutes and that everyone was released',
  async ({ world }) => {
    for (const page of openSites(world, ['Alice', 'Bob'])) {
      await expect(page.getByText('The room expired', { exact: true })).toBeVisible({ timeout: API_WAIT_MS });
      await expect(page.getByText(/not created within 3 minutes/u)).toBeVisible();
      await expect(page.getByText(/Everyone was released/u)).toBeVisible();
    }
  },
);

Then('each sees the run history and one primary action "Back to open rooms"', async ({ world }) => {
  for (const page of openSites(world, ['Alice', 'Bob'])) {
    await expect(page.getByRole('region', { name: 'Runs in this room', exact: true })).toBeVisible();
    await expect(
      page.locator('section[aria-labelledby="room-ended-heading"]').getByRole('button'),
    ).toHaveCount(1, {
      timeout: SITE_LIMIT_MS,
    });
    await expect(page.getByRole('button', { name: 'Back to open rooms', exact: true })).toBeVisible();
  }
});

Given('Alice closed the room', async ({ world }) => {
  await closeRoomOnSite(pageOf(world, 'Alice'));
  await expectStage(world, 'Alice', 'closed');
});

Then('Bob sees that the host closed the room and that everyone was released', async ({ world }) => {
  const page = pageOf(world, 'Bob');
  await expect(page.getByText('The room was closed', { exact: true })).toBeVisible({ timeout: API_WAIT_MS });
  await expect(page.getByText(/The host closed the room\. Everyone was released/u)).toBeVisible();
});

Then('Bob sees the run history and "Back to open rooms"', async ({ world }) => {
  const page = pageOf(world, 'Bob');
  await expect(page.getByRole('region', { name: 'Runs in this room', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Back to open rooms', exact: true })).toBeVisible();
});

Then(
  'Bob sees that he left the room and that his slot reopens on the room list while it has room',
  async ({ world }) => {
    const page = pageOf(world, 'Bob');
    await expect(page.getByText('You left the room', { exact: true })).toBeVisible({ timeout: API_WAIT_MS });
    await expect(page.getByText(/slot reopens on the room list/u)).toBeVisible();
  },
);

Then('Bob is offered "Back to open rooms"', async ({ world }) => {
  await expect(
    pageOf(world, 'Bob').getByRole('button', { name: 'Back to open rooms', exact: true }),
  ).toBeVisible();
});

Then('Bob sees that he is no longer in the room', async ({ world }) => {
  await expect(pageOf(world, 'Bob').getByText('You are no longer in this room', { exact: true })).toBeVisible(
    {
      timeout: API_WAIT_MS,
    },
  );
});

Then('Bob is not told the cause', async ({ world }) => {
  const card = pageOf(world, 'Bob').getByText('The server removed you from the room', { exact: false });
  await expect(card).toBeVisible();
  // The ending says that the server removed the player, and never why (the contract carries no reason).
  expect((await card.textContent()) ?? '', 'the ending says no cause').not.toMatch(
    /agent|offline|heartbeat|stream/iu,
  );
});

Then(
  'Bob sees that he is the host and sees the host steps, "Close room" and, once active, "Start next run"',
  async ({ world }) => {
    const page = pageOf(world, 'Bob');
    await expect(page.getByRole('list', { name: 'What to do', exact: true })).toContainText(
      'You are the host',
      {
        timeout: API_WAIT_MS,
      },
    );
    await expect(page.getByRole('button', { name: 'Close room', exact: true })).toBeVisible();
    // "Start next run" belongs to the in-game screen: the room is not active yet, so it is not offered here.
    await expect(page.getByRole('button', { name: 'Start next run', exact: true })).toHaveCount(0);
  },
);

Then('Cara sees a status message that the room has a new host, by class and level', async ({ world }) => {
  await expect(
    pageOf(world, 'Cara')
      .getByRole('status')
      .filter({ hasText: /^The room has a new host: the [A-Za-z]+, level \d+\.$/u }),
  ).toBeVisible({ timeout: API_WAIT_MS });
});

Then('Alice no longer sees host controls', async ({ world }) => {
  const page = pageOf(world, 'Alice');
  await expect(page.getByRole('button', { name: 'Close room', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Start next run', exact: true })).toHaveCount(0);
});

When('Bob puts the ended room away', async ({ world }) => {
  const page = pageOf(world, 'Bob');
  await expect(page.getByText('The room was closed', { exact: true })).toBeVisible({ timeout: API_WAIT_MS });
  await page.getByRole('button', { name: 'Back to open rooms', exact: true }).click();
});

Then("Bob's site no longer shows the room", async ({ world }) => {
  const page = pageOf(world, 'Bob');
  await expect(page.getByText('The room was closed', { exact: true })).toHaveCount(0);
  await expect(roomScreen(page)).toHaveCount(0);
});

Then("Bob's site still does not show the room", async ({ world }) => {
  const page = pageOf(world, 'Bob');
  await expect(page.getByText(`Signed in as Bob`, { exact: true })).toBeVisible({ timeout: API_WAIT_MS });
  await expect(page.getByText('The room was closed', { exact: true })).toHaveCount(0);
  await expect(roomScreen(page)).toHaveCount(0);
});

Then('Bob has no way to put the room away', async ({ world }) => {
  await expect(
    pageOf(world, 'Bob').getByRole('button', { name: 'Back to open rooms', exact: true }),
  ).toHaveCount(0);
});

// --- RSC-22: the keyboard and the live region ------------------------------------------------------------------------------------

Then(
  'using only the keyboard Bob can copy the game name and reach "Leave room", in that order',
  async ({ world }) => {
    const visitor = world.player('Bob').visitor;
    expect(visitor, 'Bob has a site open').toBeDefined();
    const page = pageOf(world, 'Bob');
    await visitor?.context.grantPermissions(['clipboard-read', 'clipboard-write'], {
      origin: new URL(page.url()).origin,
    });
    await tabUntilFocused(page, page.getByRole('button', { name: 'Copy game name', exact: true }));
    await page.keyboard.press('Enter');
    await expect(page.getByText('Game name copied.', { exact: true })).toBeVisible();
    await tabUntilFocused(page, page.getByRole('button', { name: 'Leave room', exact: true }));
  },
);

Then('the change of stage is announced once in a polite live region', async ({ world }) => {
  const page = pageOf(world, 'Bob');
  const announced = page.locator('p[role="status"]').filter({ hasText: 'The room is now Created.' });
  await expect(announced).toHaveCount(1, { timeout: API_WAIT_MS });
});

When('the room becomes Active', async ({ world }) => {
  // The host's agent first (INV-06: the room is Created only on the host's observation), then the other member's.
  await agentSees(world, 'Alice');
  await expectStage(world, 'Alice', 'created');
  await agentSees(world, 'Bob');
  await expectStage(world, 'Alice', 'active');
});

Then('the focus is on the heading of the in-game screen', async ({ world }) => {
  const page = pageOf(world, 'Bob');
  await expect(page.getByRole('heading', { level: 2, name: 'Run 1', exact: true })).toBeFocused({
    timeout: API_WAIT_MS,
  });
});

Then(
  'using only the keyboard Alice can reach "Start next run", "Close room" and "Leave room"',
  async ({ world }) => {
    const page = pageOf(world, 'Alice');
    for (const name of ['Start next run', 'Close room', 'Leave room']) {
      await expect(page.getByRole('button', { name, exact: true })).toBeVisible({ timeout: API_WAIT_MS });
    }
    await page.locator('#room-heading').focus();
    for (const name of ['Start next run', 'Close room', 'Leave room']) {
      await tabUntilFocused(page, page.getByRole('button', { name, exact: true }));
    }
  },
);

// --- RSC-24: Portuguese ------------------------------------------------------------------------------------------------------------

async function expectPortuguese(page: Page): Promise<void> {
  await expect(page.locator('html'), 'the page is in Portuguese').toHaveAttribute('lang', /^pt/u);
  const { en, ptBR } = siteCatalogues();
  const shown = await shownTexts(page);
  expect(shownKeys(shown, en), 'catalogue keys shown as they are').toStrictEqual([]);
  expect(shownEnglish(shown, en, ptBR), 'English source strings shown').toStrictEqual([]);
}

Then('every text of the room screen is in Portuguese', async ({ world }) => {
  const page = pageOf(world, 'Bob');
  await expect(roomScreen(page)).toBeVisible({ timeout: API_WAIT_MS });
  await expectPortuguese(page);
});

Then('every text of the in-game screen is in Portuguese', async ({ world }) => {
  const page = pageOf(world, 'Bob');
  await expect(page.getByRole('heading', { level: 2, name: 'Corrida 1', exact: true })).toBeVisible({
    timeout: API_WAIT_MS,
  });
  await expectPortuguese(page);
});

Then('the capitals of the headings come from the style and not from the text', async ({ world }) => {
  const heading = pageOf(world, 'Bob').locator('#room-heading');
  const text = (await heading.textContent()) ?? '';
  expect(text, 'the heading as typed').not.toBe(text.toUpperCase());
  expect(
    await heading.evaluate((element) => getComputedStyle(element).textTransform),
    'the heading style',
  ).toBe('uppercase');
});

// --- RSC-25: a phone ----------------------------------------------------------------------------------------------------------------

async function expectNoSidewaysScroll(page: Page): Promise<void> {
  await page.setViewportSize({ width: 390, height: 800 });
  await expect(roomScreen(page)).toBeVisible({ timeout: API_WAIT_MS });
  const sideways = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(sideways, 'pixels the page scrolls sideways at 390 px').toBeLessThanOrEqual(0);
}

Then('the room screen does not scroll sideways', async ({ world }) => {
  await expectNoSidewaysScroll(pageOf(world, 'Bob'));
});

Then(
  'the in-game screen does not scroll sideways, and the run history scrolls only inside its own box',
  async ({ world }) => {
    const page = pageOf(world, 'Bob');
    await expect(page.getByRole('heading', { level: 2, name: 'Run 1', exact: true })).toBeVisible({
      timeout: API_WAIT_MS,
    });
    await expectNoSidewaysScroll(page);
    const box = page.getByRole('region', { name: 'Run history', exact: true });
    await expect(box).toBeVisible();
    expect(
      await box.evaluate((element) => getComputedStyle(element).overflowX),
      'the run history box',
    ).toMatch(/auto|scroll/u);
  },
);

// --- RSC-26: no new request, no game art -----------------------------------------------------------------------------------------------

Then("Bob's screen shows the room as Created within 2 seconds", async ({ world }) => {
  await expectShownStage(pageOf(world, 'Bob'), 'Created', SITE_LIMIT_MS);
});

Then('the site made no request beyond the room stream and its first read', async ({ world }) => {
  const visitor = world.player('Bob').visitor;
  expect(visitor, 'Bob has a site open').toBeDefined();
  const before = stateOf(world).requestsBefore.get('Bob') ?? 0;
  const since = (visitor?.requests ?? [])
    .slice(before)
    .filter((request) => !/\/stream|\/telemetry/u.test(request.url));
  expect(
    since.map((request) => request.url),
    'requests after the change',
  ).toEqual([]);
});

Then('the page loaded no image from outside the site', async ({ world }) => {
  const visitor = world.player('Bob').visitor;
  expect(visitor, 'Bob has a site open').toBeDefined();
  const origin = new URL(visitor?.page.url() ?? 'http://localhost').origin;
  const outside = (visitor?.requests ?? [])
    .filter((request) => request.resourceType === 'image')
    .filter((request) => !request.url.startsWith(origin) && !request.url.startsWith('data:'));
  expect(
    outside.map((request) => request.url),
    'images from another origin',
  ).toEqual([]);
});
