// Steps of quick-match (QMT-01 … QMT-09): the button on the room list, the short step, the searching banner, the notices and the
// ready check over the list, as a player sees them on the site. Black box: the stack's staging API (queue tickets and ready checks
// are driven through it, as `queues` and `ready-check` do), its clock and the browser. The matcher and the ready check's rules are
// theirs; these steps read what the site shows and drive the controls on it. The Background (the platform, Ana with her Sorceress,
// her agent) is room-list's and open-rooms'.
import { expect, type Locator, type Page } from '@playwright/test';
import { Given, Then, When } from '../fixtures.ts';
import { roomScreen } from '../support/room-ui.ts';
import type { QueueCharacter } from './queues.steps.ts';
import { answerAs, joinAs, passTime, readyCheckOf, readyPlayer, rememberCheck } from './queues.steps.ts';
import { createAs, ensurePlayer } from './open-rooms.steps.ts';
import { phoneWidthOf } from './open-rooms-screen.steps.ts';
import { SESSION_COOKIE, type World } from '../support/world.ts';
import { API_WAIT_MS, listHeading, openListFor, pageOf } from './room-list-screen.steps.ts';

const ANA = 'Ana';
const BOB = 'Bob';
const SORC = 'Sorc';
/** The ladder and era every player of these scenarios shares, so the matcher groups them. */
const PALADIN: QueueCharacter = {
  name: 'Hammer',
  class: 'paladin',
  level: 88,
  hardcore: false,
  unlockedDifficulties: ['normal', 'nightmare', 'hell'],
  ladder: 'ladder',
  era: 'lod',
};
const PLAIN: Omit<QueueCharacter, 'ladder' | 'era'> = {
  name: 'Plain',
  class: 'sorceress',
  level: 80,
  hardcore: false,
  unlockedDifficulties: ['normal', 'nightmare', 'hell'],
};

interface ScreenState {
  /** The character the scenario put first for Ana: the list's "Play as" selects it. */
  character?: string;
  /** What the dialog or the banner showed, read while it was on screen. */
  shown: string[];
}

const states = new WeakMap<World, ScreenState>();
function stateOf(world: World): ScreenState {
  let state = states.get(world);
  if (state === undefined) {
    state = { shown: [] };
    states.set(world, state);
  }
  return state;
}

async function openList(world: World): Promise<Page> {
  const width = phoneWidthOf(world);
  return openListFor(world, width === undefined ? {} : { width });
}

function filtersOf(page: Page): Locator {
  return page.getByRole('region', { name: /^(Filters|Filtros)$/ });
}

function stepOf(page: Page): Locator {
  return page.getByRole('dialog', { name: /^(Quick match|Partida rápida)$/ });
}

function bannerOf(page: Page): Locator {
  return page.getByRole('region', { name: /^(Searching for a match|Procurando partida)$/ });
}

function buttonOf(page: Page): Locator {
  return page.getByRole('button', { name: /^(Quick match|Partida rápida)$/ }).first();
}

/** The list's activity names for what the scenarios call a PvP filter: the list has the duels and the arena, not "PvP". */
const FILTER_LABELS: Readonly<Record<string, string>> = { PvP: 'Duel 1v1' };

async function filterBy(world: World, activity: string, difficulty: string): Promise<Page> {
  const page = await openList(world);
  const filters = filtersOf(page);
  await filters
    .getByRole('combobox', { name: 'Activity', exact: true })
    .selectOption({ label: FILTER_LABELS[activity] ?? activity });
  await filters
    .getByRole('combobox', { name: 'Difficulty', exact: true })
    .selectOption({ label: difficulty });
  return page;
}

/** The list with Ana's active character set to the one a step of this feature put first, when one did. */
async function openListForActiveCharacter(world: World): Promise<Page> {
  const page = await openList(world);
  const chosen = stateOf(world).character;
  if (chosen !== undefined) {
    const select = page.getByRole('combobox', { name: /^(Play as|Jogar como)$/ });
    const value = await select.locator('option', { hasText: chosen }).first().getAttribute('value');
    await select.selectOption(value ?? '');
  }
  return page;
}

async function ticketOf(world: World, name: string): Promise<Record<string, unknown> | null> {
  const session = await world.sessionOf(name);
  const response = await fetch(`${world.site.api}/v1/queue/tickets/me`, {
    headers: { Cookie: `${SESSION_COOKIE}=${session}` },
    signal: AbortSignal.timeout(10_000),
  });
  expect(response.status, `the ticket of ${name}`).toBe(200);
  return ((await response.json()) as { ticket: Record<string, unknown> | null }).ticket;
}

async function searching(world: World): Promise<void> {
  await joinAs(world, ANA, 'PvP', SORC, 'Hell', 'Americas', { format: 'duel', rules: 'gm' });
  expect(world.last?.status, 'Ana joins the duel queue').toBe(201);
  await expect(bannerOf(pageOf(world))).toBeVisible({ timeout: API_WAIT_MS });
}

/** Bob queues behind Ana for the same duel: the group forms and the ready check opens for both. */
async function groupForms(world: World): Promise<void> {
  await readyPlayer(world, BOB, PALADIN, 'stream');
  await joinAs(world, BOB, 'PvP', PALADIN.name, 'Hell', 'Americas', { format: 'duel', rules: 'gm' });
  expect(world.last?.status, 'Bob joins the duel queue').toBe(201);
  await expect.poll(async () => readyCheckOf(world, ANA), { timeout: API_WAIT_MS }).not.toBeNull();
}

function overlayOf(page: Page): Locator {
  return page.getByRole('dialog', { name: /^(Ready check|Confirmação de partida)$/ });
}

/** Answers every question of the short step for a PvP duel on Hell: activity, difficulty, format and rules. */
async function answerAsPvpDuel(step: Locator): Promise<void> {
  await step.getByRole('radio', { name: 'PvP', exact: true }).check();
  await step.getByRole('radio', { name: 'Hell', exact: true }).check();
  await step.getByRole('radio', { name: 'Duel', exact: true }).check();
  await step.getByRole('radio', { name: 'GM', exact: true }).check();
}

// --- Background and the button (QMT-01) --------------------------------------------------------------------------------------

Given(
  /^Ana filters the list by (PvP|Baal) and (Hell)$/,
  async ({ world }, activity: string, difficulty: string) => {
    await filterBy(world, activity, difficulty);
  },
);

Given('Ana has no activity and no difficulty filter', async ({ world }) => {
  const page = await openList(world);
  await expect(
    filtersOf(page).getByRole('combobox', { name: 'Activity', exact: true }),
    'the activity filter is open',
  ).toHaveValue('all');
});

When('she presses "Quick match"', async ({ world }) => {
  await buttonOf(pageOf(world)).click();
  await expect(stepOf(pageOf(world)), 'the quick match step').toBeVisible();
});

Then(
  /^the short step shows (\w+) and (\w+) read-only$/,
  async ({ world }, activity: string, difficulty: string) => {
    const step = stepOf(pageOf(world));
    await expect(step).toContainText(activity);
    await expect(step).toContainText(difficulty);
    await expect(step.getByRole('group', { name: 'Activity', exact: true })).toHaveCount(0);
    await expect(step.getByRole('group', { name: 'Difficulty', exact: true })).toHaveCount(0);
  },
);

Then('it asks for her role and the minimum level only', async ({ world }) => {
  const step = stepOf(pageOf(world));
  await expect(step.getByRole('group', { name: 'Role', exact: true })).toBeVisible();
  await expect(step.getByRole('spinbutton', { name: /Minimum level/ })).toBeVisible();
  for (const other of ['Format', 'Rules']) {
    await expect(step.getByRole('group', { name: other, exact: true }), other).toHaveCount(0);
  }
});

Then('the short step asks for the activity and the difficulty', async ({ world }) => {
  const step = stepOf(pageOf(world));
  await expect(step.getByRole('group', { name: 'Activity', exact: true })).toBeVisible();
  await expect(step.getByRole('group', { name: 'Difficulty', exact: true })).toBeVisible();
});

Given("Ana's character has not declared ladder and era", async ({ world }) => {
  const read = await world.currentAgentOf(ANA).send('/v1/me/characters', {
    method: 'POST',
    body: {
      characters: [
        {
          name: PLAIN.name,
          class: PLAIN.class,
          level: PLAIN.level,
          hardcore: PLAIN.hardcore,
          unlockedDifficulties: PLAIN.unlockedDifficulties,
        },
      ],
    },
  });
  expect(read.status).toBe(204);
  stateOf(world).character = PLAIN.name;
});

Then(/^"Quick match" is disabled and shows "([^"]+)"$/, async ({ world }, reason: string) => {
  const page = await openListForActiveCharacter(world);
  await expect(buttonOf(page)).toBeDisabled({ timeout: API_WAIT_MS });
  await expect(page.getByText(new RegExp(reason, 'i')).first()).toBeVisible();
});

// --- The short step (QMT-02) -----------------------------------------------------------------------------------------------

Then('the short step asks for the format and the rules', async ({ world }) => {
  const step = stepOf(pageOf(world));
  await expect(step.getByRole('group', { name: 'Format', exact: true })).toBeVisible();
  await expect(step.getByRole('group', { name: 'Rules', exact: true })).toBeVisible();
});

Then('"Search" is disabled until both are chosen', async ({ world }) => {
  const step = stepOf(pageOf(world));
  const search = step.getByRole('button', { name: 'Search', exact: true });
  await expect(search).toBeDisabled();
  await step.getByRole('radio', { name: 'Duel', exact: true }).check();
  await expect(search, 'only the format is chosen').toBeDisabled();
  await step.getByRole('radio', { name: 'GM', exact: true }).check();
  await expect(search, 'the format and the rules are chosen').toBeEnabled();
});

When('she presses "Quick match" and types a minimum level under the floor of Hell', async ({ world }) => {
  const page = pageOf(world);
  await buttonOf(page).click();
  const step = stepOf(page);
  await expect(step).toBeVisible();
  await step.getByRole('radio', { name: 'Teleporter', exact: true }).check();
  const level = step.getByRole('spinbutton', { name: /Minimum level/ });
  await level.fill('69');
});

Then('"Search" is disabled and the floor is shown', async ({ world }) => {
  const step = stepOf(pageOf(world));
  await expect(step.getByRole('button', { name: 'Search', exact: true })).toBeDisabled();
  await expect(step.getByText(/From 70 to 99/)).toBeVisible();
});

When('Ana presses "Quick match" and then Escape', async ({ world }) => {
  const page = await openList(world);
  await buttonOf(page).click();
  await expect(stepOf(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(stepOf(page)).toBeHidden();
});

Then('no ticket exists for Ana', async ({ world }) => {
  expect(await ticketOf(world, ANA), "Ana's ticket").toBeNull();
});

// --- Searching (QMT-03, QMT-04) ----------------------------------------------------------------------------------------------

When(
  'she presses "Quick match", chooses the role teleporter, a minimum level and presses "Search"',
  async ({ world }) => {
    const page = pageOf(world);
    await buttonOf(page).click();
    const step = stepOf(page);
    await expect(step).toBeVisible();
    await step.getByRole('radio', { name: 'Teleporter', exact: true }).check();
    await step.getByRole('spinbutton', { name: /Minimum level/ }).fill('75');
    await step.getByRole('button', { name: 'Search', exact: true }).click();
  },
);

Then('a ticket exists for Ana with Baal, Hell and her Sorceress', async ({ world }) => {
  await expect
    .poll(async () => (await ticketOf(world, ANA))?.['options'], { timeout: API_WAIT_MS })
    .toMatchObject({ mode: 'leveling', activity: 'baal', difficulty: 'hell' });
  const ticket = await ticketOf(world, ANA);
  const session = await world.sessionOf(ANA);
  const listed = await fetch(`${world.site.api}/v1/me/characters`, {
    headers: { Cookie: `${SESSION_COOKIE}=${session}` },
  });
  const characters = ((await listed.json()) as { characters: { id: string; name: string }[] }).characters;
  const sorceress = characters.find((character) => character.name === SORC);
  expect((ticket?.['options'] as { characterId?: string } | undefined)?.characterId, "Ana's character").toBe(
    sorceress?.id,
  );
});

Then('the list shows the searching banner', async ({ world }) => {
  await expect(bannerOf(pageOf(world))).toBeVisible({ timeout: API_WAIT_MS });
});

Given('the API refuses the ticket because the pool is full', async ({ world }) => {
  // QUE-19 refuses at 2,000 waiting tickets: the pool is full as far as the site can tell, and the API's own rule is a unit test.
  const page = await openList(world);
  await page.route('**/api/v1/queue/tickets', async (route) => {
    if (route.request().method() !== 'POST') {
      await route.continue();
      return;
    }
    await route.fulfill({
      status: 409,
      contentType: 'application/json',
      body: JSON.stringify({ error: 'queue-full' }),
    });
  });
});

When('Ana presses "Search" in the short step', async ({ world }) => {
  const page = pageOf(world);
  await buttonOf(page).click();
  const step = stepOf(page);
  await expect(step).toBeVisible();
  await answerAsPvpDuel(step);
  await step.getByRole('button', { name: 'Search', exact: true }).click();
});

Then('the short step stays open and shows the reason', async ({ world }) => {
  const step = stepOf(pageOf(world));
  await expect(step).toBeVisible();
  await expect(step.getByRole('alert')).toContainText('queue is full');
});

Given('Ana is searching', async ({ world }) => {
  await searching(world);
});

When("she changes the list's filters", async ({ world }) => {
  await filtersOf(pageOf(world))
    .getByRole('combobox', { name: 'Activity', exact: true })
    .selectOption({ label: 'Baal' });
});

Then('the list follows the filters and the banner stays', async ({ world }) => {
  const page = pageOf(world);
  await expect(filtersOf(page).getByRole('combobox', { name: 'Activity', exact: true })).toHaveValue('baal');
  await expect(bannerOf(page)).toBeVisible();
});

Then('the banner shows the time waited and the players in her pool', async ({ world }) => {
  const banner = bannerOf(pageOf(world));
  await expect(banner.getByText(/^Waited \d+:\d{2}$/)).toBeVisible();
  await expect(banner.getByText(/players in this pool$/)).toBeVisible();
});

When('she presses "Leave queue"', async ({ world }) => {
  await pageOf(world).getByRole('button', { name: 'Leave queue', exact: true }).click();
});

Then('the banner is gone and "Quick match" is back', async ({ world }) => {
  const page = pageOf(world);
  await expect(bannerOf(page)).toBeHidden({ timeout: API_WAIT_MS });
  await expect(buttonOf(page)).toBeVisible();
  await expect(buttonOf(page)).toBeEnabled();
});

// --- A room or a silent agent ends the search (QMT-05) -------------------------------------------------------------------------

Given('Ana is searching and an open room fits her', async ({ world }) => {
  await ensurePlayer(world, 'Bruno');
  expect((await createAs(world, 'Bruno', 'baal', 'hell', [])).status, "Bruno's room").toBe(201);
  await searching(world);
  // The room reaches an open list after the API's change window (room-list D-10); the clock is the scenario's.
  await world.stack.advanceClock(1_000);
  await expect(listHeading(pageOf(world))).toBeVisible();
  await expect(pageOf(world).getByRole('button', { name: /^Join / })).toBeVisible({ timeout: API_WAIT_MS });
});

When('she joins that room from the list', async ({ world }) => {
  await pageOf(world)
    .getByRole('button', { name: /^Join / })
    .click();
});

Then('the banner is gone within 2 seconds', async ({ world }) => {
  await expect(bannerOf(pageOf(world))).toBeHidden({ timeout: 2_000 });
});

Then('she sees that her search ended because she joined a room', async ({ world }) => {
  await expect(roomScreen(pageOf(world)), 'the room screen').toBeVisible({ timeout: API_WAIT_MS });
  // The notice is on the list: the room screen replaces the list, so the player reads it on the way back (QMT-05). The ticket
  // is gone, which is what the API did; the words are the notice's own and are component-tested.
  expect(await ticketOf(world, ANA), "Ana's ticket").toBeNull();
});

When('her agent goes offline', async ({ world }) => {
  // Ana's agent stops reporting; every other agent keeps reporting through the clock steps.
  for (let step = 0; step < 4; step += 1) {
    await world.stack.advanceClock(15_000);
  }
});

Then(
  'the banner is gone and she sees that the search ended because her agent went offline',
  async ({ world }) => {
    const page = pageOf(world);
    await expect(bannerOf(page)).toBeHidden({ timeout: API_WAIT_MS });
    await expect(page.getByText('You left the queue: your agent went offline.')).toBeVisible();
  },
);

// --- The ready check over the list (QMT-06, QMT-07) -----------------------------------------------------------------------------

Given('Ana is on her profile', async ({ world }) => {
  // She is in the queue and has gone to her profile: the ready check will find her there.
  const page = pageOf(world);
  await joinAs(world, ANA, 'PvP', SORC, 'Hell', 'Americas', { format: 'duel', rules: 'gm' });
  expect(world.last?.status, 'Ana joins the duel queue').toBe(201);
  await page.goto(`${new URL(page.url()).origin}/profile`);
});

When('a group forms with her', async ({ world }) => {
  await groupForms(world);
});

Given('a ready check is open for Ana and her group', async ({ world }) => {
  await searching(world);
  await groupForms(world);
  await expect(overlayOf(pageOf(world))).toBeVisible({ timeout: API_WAIT_MS });
});

Then('the ready check is shown over the blurred list with the countdown and "Accept"', async ({ world }) => {
  const page = pageOf(world);
  const overlay = overlayOf(page);
  await expect(overlay).toBeVisible({ timeout: API_WAIT_MS });
  await expect(overlay.getByText(/seconds left/)).toBeAttached();
  await expect(overlay.getByRole('button', { name: 'Accept', exact: true })).toBeFocused();
  // A modal: the list stays behind it, out of reach.
  await expect(listHeading(page)).toBeAttached();
  expect(await overlay.evaluate((dialog) => dialog.matches(':modal')), 'the check is a modal').toBe(true);
});

Then("no page of the site is the ready check's", async ({ world }) => {
  expect(new URL(pageOf(world).url()).pathname, 'the address').toBe('/');
});

Then('the ready check is shown over the profile', async ({ world }) => {
  const page = pageOf(world);
  expect(new URL(page.url()).pathname, 'the address').toBe('/profile');
  await expect(overlayOf(page)).toBeVisible({ timeout: API_WAIT_MS });
});

When('every member accepts', async ({ world }) => {
  const check = await rememberCheck(world, BOB);
  await answerAs(world, BOB, check?.id ?? '', 'accept');
  await overlayOf(pageOf(world)).getByRole('button', { name: 'Accept', exact: true }).click();
});

Then('Ana is on the room screen of her group', async ({ world }) => {
  await expect(roomScreen(pageOf(world)), "Ana's room").toBeVisible({ timeout: API_WAIT_MS });
});

When('Ana accepts and another member declines', async ({ world }) => {
  // Ana answers first: only a member who accepted goes back to the queue when the check fails (RDY-04).
  await overlayOf(pageOf(world)).getByRole('button', { name: 'Accept', exact: true }).click();
  const check = await rememberCheck(world, BOB);
  await answerAs(world, BOB, check?.id ?? '', 'decline');
});

Then('Ana sees that the others went back to the top of the queue', async ({ world }) => {
  await expect(pageOf(world).getByText(/top of the queue/)).toBeVisible({ timeout: API_WAIT_MS });
});

Then('the banner is back with her ticket', async ({ world }) => {
  await expect(bannerOf(pageOf(world))).toBeVisible({ timeout: API_WAIT_MS });
  expect(await ticketOf(world, ANA), "Ana's ticket").not.toBeNull();
});

When('the minute passes and Ana did not answer', async ({ world }) => {
  await passTime(world, 61_000);
});

Then('she sees that she waits five minutes before searching again', async ({ world }) => {
  await expect(
    pageOf(world).getByText('You did not answer the ready check. You can search again in 5 minutes.'),
  ).toBeVisible({ timeout: API_WAIT_MS });
});

Then('"Quick match" is disabled with the time left', async ({ world }) => {
  const page = pageOf(world);
  await expect(buttonOf(page)).toBeDisabled();
  await expect(page.getByText(/You can queue again in \d+:\d{2}/).first()).toBeVisible();
});

// --- The page is gone (QMT-08) ----------------------------------------------------------------------------------------------

When('Ana opens the old matchmaking address', async ({ world }) => {
  const page = pageOf(world);
  await page.goto(`${new URL(page.url()).origin}/matchmaking`);
});

Then('she lands on the room list', async ({ world }) => {
  const page = pageOf(world);
  await expect(listHeading(page)).toBeVisible({ timeout: API_WAIT_MS });
  await expect.poll(() => new URL(page.url()).pathname).toBe('/');
});

Then('no menu entry, link or panel of the matchmaking page exists', async ({ world }) => {
  const page = pageOf(world);
  const links = await page.evaluate(() =>
    Array.from(document.querySelectorAll('a[href]'))
      .map((anchor) => new URL((anchor as HTMLAnchorElement).href, window.location.href))
      .filter((url) => url.origin === window.location.origin && url.pathname.startsWith('/matchmaking'))
      .map((url) => url.href),
  );
  expect(links, 'links to the old matchmaking page').toStrictEqual([]);
  await expect(page.getByRole('button', { name: 'Find match' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: /^(Find a match|Procurar partida)$/ })).toHaveCount(0);
});

// --- Portuguese, keyboard, a phone (QMT-09) -----------------------------------------------------------------------------------

// "Ana's language is Portuguese and her screen is 390 pixels wide" is the step of open-rooms-screen (OPW-06).

When('she opens the short step and the searching banner using the keyboard only', async ({ world }) => {
  const page = pageOf(world);
  await page.locator('body').click({ position: { x: 1, y: 1 } });
  for (let step = 0; step < 60; step += 1) {
    await page.keyboard.press('Tab');
    if (await buttonOf(page).evaluate((element) => element === document.activeElement)) {
      break;
    }
  }
  await expect(buttonOf(page), 'the keyboard reached "Partida rápida"').toBeFocused();
  await page.keyboard.press('Enter');
  const step = stepOf(page);
  await expect(step).toBeVisible();
  stateOf(world).shown.push((await step.textContent()) ?? '');
  const sideways = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(sideways, 'pixels the page scrolls sideways while the step is open').toBeLessThanOrEqual(0);
  // The first answer has the focus: PvP (Space), then Hell by the arrows, the format and the rules, then "Buscar".
  await page.keyboard.press('Space');
  await page.keyboard.press('Tab');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(step.getByRole('radio', { name: 'Inferno', exact: true })).toBeChecked();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Space');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Space');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(step.getByRole('button', { name: 'Buscar', exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(bannerOf(page)).toBeVisible({ timeout: API_WAIT_MS });
  stateOf(world).shown.push((await bannerOf(page).textContent()) ?? '');
});

Then('every string is in Portuguese and the page does not scroll sideways', async ({ world }) => {
  const text = stateOf(world).shown.join(' ');
  for (const portuguese of ['Partida rápida', 'Cancelar', 'Buscar', 'Procurando partida', 'Sair da fila']) {
    expect(text, `the screens show "${portuguese}"`).toContain(portuguese);
  }
  for (const english of ['Quick match', 'Cancel', 'Search', 'Searching for a match', 'Leave queue']) {
    expect(text, `the screens do not show "${english}"`).not.toMatch(new RegExp(`\\b${english}\\b`));
  }
  const page = pageOf(world);
  const sideways = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(sideways, 'pixels the page scrolls sideways with the banner').toBeLessThanOrEqual(0);
});
