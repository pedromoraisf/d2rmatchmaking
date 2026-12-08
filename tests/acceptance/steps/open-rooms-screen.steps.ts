// Steps of open-rooms-screen (OPW-01 … OPW-06): the form that opens a room and the Join action of a row, as a player uses them on
// the site. Black box: the stack's staging API (rooms are seeded through its test control or opened by a real player), its clock and
// the browser. The rules behind them (what a room is, who may enter, the refusals) are open-rooms'; these steps read what the screen
// shows and drive the controls on it. The Background (the platform, Ana with her Sorceress, her agent) is room-list's and open-rooms'.
import { expect, type Locator, type Page } from '@playwright/test';
import { Given, Then, When } from '../fixtures.ts';
import { roomScreen } from '../support/room-ui.ts';
import type { SeededRoom } from '../support/stack.ts';
import type { World } from '../support/world.ts';
import { chosenCharacterOf, createAs, ensurePlayer, thatRoom } from './open-rooms.steps.ts';
import { registerCharacter, roomOf, type QueueCharacter } from './queues.steps.ts';
import { API_WAIT_MS, listHeading, openListFor, pageOf, rowsShown } from './room-list-screen.steps.ts';

const ANA = 'Ana';
/** What the form and the row show for each tag the scenarios name. */
const TAG_LABELS: Readonly<Record<string, string>> = {
  teleporter: 'Teleporter',
  'leechers-welcome': 'Leechers welcome',
  'no-leechers': 'No leechers',
  'beginners-welcome': 'Beginners welcome',
  'fast-runs': 'Fast runs',
  chill: 'Chill',
};
/** The site words the eras with the glossary's names; the scenarios use the game's expansion name. */
const ERA_LABELS: Readonly<Record<string, string>> = { 'Lord of Destruction': 'Expansion' };
/** The rooms a scenario row seeds, by what the row says. */
const SEEDED_ROWS: Readonly<Record<string, SeededRoom>> = {
  'a PvP room that already started': { members: 1, activity: 'duel1v1', stage: 'active' },
  'a room of another ladder': { members: 3, ladder: 'sc-nonladder' },
};

interface ScreenState {
  /** The width of the phone the scenario opens the site on, when it says so. */
  width?: number;
  /** The text of the form while it was open, read before it closed. */
  formText?: string;
  /** The character a step of this feature put first for Ana; the list's "Play as" selects it. */
  character?: string;
  /** The room a step seeded or a player opened for Ana to join. */
  roomId?: string;
}

const states = new WeakMap<World, ScreenState>();
function stateOf(world: World): ScreenState {
  let state = states.get(world);
  if (state === undefined) {
    state = {};
    states.set(world, state);
  }
  return state;
}

async function openList(world: World): Promise<Page> {
  const { width } = stateOf(world);
  return openListFor(world, width === undefined ? {} : { width });
}

/** The room list with Ana's active character set to the one the scenario chose, when it chose one. */
async function openListForActiveCharacter(world: World): Promise<Page> {
  const page = await openList(world);
  const chosen = stateOf(world).character ?? chosenCharacterOf(world, ANA);
  if (chosen !== undefined) {
    const select = page.getByRole('combobox', { name: /^(Play as|Jogar como)$/ });
    const value = await select.locator('option', { hasText: chosen }).first().getAttribute('value');
    await select.selectOption(value ?? '');
  }
  return page;
}

function formOf(page: Page): Locator {
  return page.getByRole('dialog', { name: /^(Create a room|Criar uma sala)$/ });
}

function callOf(page: Page): Locator {
  return page.getByRole('button', { name: /^(Create a room|Criar sala)$/ }).first();
}

async function openForm(page: Page): Promise<Locator> {
  await callOf(page).click();
  const form = formOf(page);
  await expect(form, 'the create form').toBeVisible();
  return form;
}

/** The row Ana joins or reads: the only one the scenario lists. */
function thatRow(world: World): Locator {
  return rowsShown(pageOf(world)).first();
}

async function waitForRows(world: World, count: number): Promise<Page> {
  const page = await openList(world);
  await expect(rowsShown(page)).toHaveCount(count, { timeout: API_WAIT_MS });
  return page;
}

function tagLabel(id: string): string {
  const label = TAG_LABELS[id];
  if (label === undefined) {
    throw new Error(`no label is known for the tag "${id}"`);
  }
  return label;
}

/** The text a button is described by (its reason when it is off). */
async function reasonOf(page: Page, button: Locator): Promise<string> {
  const id = await button.getAttribute('aria-describedby');
  expect(id, 'the reason the button is described by').not.toBeNull();
  return (await page.locator(`[id="${id ?? ''}"]`).textContent()) ?? '';
}

// --- OPW-01: creating a room -------------------------------------------------------------------------------------------------

Given('Ana is on the room list', async ({ world }) => {
  await openList(world);
});

When('Ana presses "Create a room"', async ({ world }) => {
  await openForm(pageOf(world));
});

When(
  /^she chooses (\w+), (\w+) and the tags "([a-z-]+)" and "([a-z-]+)"$/,
  async ({ world }, activity: string, difficulty: string, first: string, second: string) => {
    const form = formOf(pageOf(world));
    stateOf(world).formText = (await form.textContent()) ?? '';
    await form.getByRole('radio', { name: activity, exact: true }).check();
    await form.getByRole('radio', { name: difficulty, exact: true }).check();
    await form.getByRole('checkbox', { name: tagLabel(first), exact: true }).check();
    await form.getByRole('checkbox', { name: tagLabel(second), exact: true }).check();
  },
);

When('she presses "Create"', async ({ world }) => {
  const form = formOf(pageOf(world));
  // A scenario that chose nothing takes the form's plainest room, the one the Then step reads: Baal on Hell (ended-room-list).
  if ((await form.getByRole('radio', { checked: true }).count()) === 0) {
    await form.getByRole('radio', { name: 'Baal', exact: true }).check();
    await form.getByRole('radio', { name: 'Hell', exact: true }).check();
  }
  await form.getByRole('button', { name: 'Create', exact: true }).click();
});

Then('she is on the room screen of her new room', async ({ world }) => {
  const page = pageOf(world);
  await expect(roomScreen(page), 'the room screen').toBeVisible({ timeout: API_WAIT_MS });
  await expect(listHeading(page), 'the list is gone').toBeHidden();
  const room = await roomOf(world, ANA);
  expect(room?.activity, "the activity of Ana's room").toBe('baal');
  expect(room?.difficulty, "the difficulty of Ana's room").toBe('hell');
});

Then(
  /^the form showed her character's ladder, core and (Lord of Destruction) era read-only$/,
  async ({ world }, era: string) => {
    const text = stateOf(world).formText ?? '';
    for (const shown of ['Ladder', 'Softcore', ERA_LABELS[era] ?? era]) {
      expect(text, `the form shows "${shown}"`).toContain(shown);
    }
  },
);

// --- OPW-02: what the form offers and when Create is off ---------------------------------------------------------------------

Given("Ana's character has unlocked Normal and Nightmare", async ({ world }) => {
  const rookie: QueueCharacter = {
    name: 'Rookie',
    class: 'sorceress',
    level: 80,
    hardcore: false,
    unlockedDifficulties: ['normal', 'nightmare'],
    ladder: 'ladder',
    era: 'lod',
  };
  await registerCharacter(world, ANA, rookie);
  stateOf(world).character = rookie.name;
});

When('Ana opens the create form', async ({ world }) => {
  await openForm(await openListForActiveCharacter(world));
});

Then(/^the difficulties offered are (.+)$/, async ({ world }, words: string) => {
  const offered = formOf(pageOf(world)).getByRole('group', { name: 'Difficulty', exact: true });
  const wanted = words.split(/, | and /).filter((word) => word !== '');
  await expect(offered.getByRole('radio')).toHaveCount(wanted.length);
  for (const name of wanted) {
    await expect(offered.getByRole('radio', { name, exact: true }), name).toBeVisible();
  }
});

Then(/^the activities offered are (.+)$/, async ({ world }, words: string) => {
  const offered = formOf(pageOf(world)).getByRole('group', { name: 'Activity', exact: true });
  const wanted = words.split(/, | and /).filter((word) => word !== '');
  await expect(offered.getByRole('radio')).toHaveCount(wanted.length);
  for (const name of wanted) {
    await expect(offered.getByRole('radio', { name, exact: true }), name).toBeVisible();
  }
});

Then('she cannot choose a fourth tag after three', async ({ world }) => {
  const tags = formOf(pageOf(world)).getByRole('group', { name: /^Tags/ });
  for (const id of ['teleporter', 'chill', 'fast-runs']) {
    await tags.getByRole('checkbox', { name: tagLabel(id), exact: true }).check();
  }
  const left = tags.getByRole('checkbox', { name: 'No leechers', exact: true });
  await expect(left, 'a fourth tag').toBeDisabled();
});

Then(/^"Create" is disabled and says "([^"]+)"$/, async ({ world }, reason: string) => {
  const page = pageOf(world);
  const create = formOf(page).getByRole('button', { name: 'Create', exact: true });
  await expect(create).toBeDisabled();
  expect(await reasonOf(page, create)).toBe(reason);
});

// --- OPW-03: Join on a row --------------------------------------------------------------------------------------------------

Given(
  'Ana is on the room list with an open Baal room of Bruno that her character fits',
  async ({ world }) => {
    await ensurePlayer(world, 'Bruno');
    expect((await createAs(world, 'Bruno', 'baal', 'hell', [])).status, "Bruno's room").toBe(201);
    stateOf(world).roomId = thatRoom(world);
    await waitForRows(world, 1);
  },
);

When('Ana presses "Join" on that row', async ({ world }) => {
  await thatRow(world)
    .getByRole('button', { name: /^Join / })
    .click();
});

Then('she is on the room screen of that room', async ({ world }) => {
  const page = pageOf(world);
  await expect(roomScreen(page), 'the room screen').toBeVisible({ timeout: API_WAIT_MS });
  const room = await roomOf(world, ANA);
  expect(room?.roomId, "Ana's room").toBe(stateOf(world).roomId);
});

Given(
  /^Ana is on the room list with (a PvP room that already started|a room of another ladder)$/,
  async ({ world }, row: string) => {
    const kind = SEEDED_ROWS[row];
    if (kind === undefined) {
      throw new Error(`no room is known for "${row}"`);
    }
    await world.stack.seedRoom(kind);
    await waitForRows(world, 1);
  },
);

Then(/^the "Join" of that row is disabled and says "([^"]+)"$/, async ({ world }, reason: string) => {
  const page = pageOf(world);
  const join = thatRow(world).getByRole('button', { name: /^Join / });
  await expect(join).toBeDisabled();
  expect(await reasonOf(page, join)).toBe(reason);
});

Given('Ana is on the room list with a room that fills up just before she joins', async ({ world }) => {
  const made = await world.stack.seedRoom({ members: 7 });
  stateOf(world).roomId = made.roomId;
  const page = await waitForRows(world, 1);
  // The room takes its last player after the click leaves the page and before the API reads it: the list still shows a free slot.
  await page.route('**/api/v1/rooms/*/join', async (route) => {
    await world.stack.changeRoom(made.roomId, { members: 8 });
    await route.continue();
  });
});

Then(/^she sees "([^"]+)" and stays on the list$/, async ({ world }, message: string) => {
  const page = pageOf(world);
  await expect(thatRow(world).getByRole('alert')).toContainText(message, { timeout: API_WAIT_MS });
  await expect(listHeading(page)).toBeVisible();
  await expect(roomScreen(page)).toBeHidden();
});

// --- OPW-04: tags on a row ---------------------------------------------------------------------------------------------------

Given(
  /^Ana is on the room list with a room tagged "([a-z-]+)" and "([a-z-]+)"$/,
  async ({ world }, first: string, second: string) => {
    await ensurePlayer(world, 'Bruno');
    expect((await createAs(world, 'Bruno', 'baal', 'hell', [first, second])).status, "Bruno's room").toBe(
      201,
    );
    await waitForRows(world, 1);
  },
);

Then(
  /^that row shows the tags "([^"]+)" and "([^"]+)"$/,
  async ({ world }, first: string, second: string) => {
    const shown = thatRow(world).getByRole('list', { name: 'Tags', exact: true }).getByRole('listitem');
    await expect(shown).toHaveText([first, second]);
  },
);

// --- OPW-05: the empty state's call ------------------------------------------------------------------------------------------

Given('Ana is on the room list and no room is open', async ({ world }) => {
  // The stack is reset before each scenario: nothing is listed until a step opens or seeds a room.
  const page = await openList(world);
  await expect(page.getByText('No room matches these filters')).toBeVisible({ timeout: API_WAIT_MS });
});

When('Ana presses "Create a room" in the empty state', async ({ world }) => {
  await pageOf(world).getByRole('button', { name: 'Create a room', exact: true }).click();
});

Then('the create form is open', async ({ world }) => {
  await expect(formOf(pageOf(world))).toBeVisible();
});

// --- OPW-06: Portuguese, keyboard, a phone -----------------------------------------------------------------------------------

/** The width of the phone a scenario of this feature or of quick-match opened the site on, when it says so. */
export function phoneWidthOf(world: World): number | undefined {
  return stateOf(world).width;
}

// Shared with quick-match (QMT-09): a Background that already opened her site in English on a desktop screen is replaced by a new
// visit in her language and on a phone.
Given("Ana's language is Portuguese and her screen is 390 pixels wide", async ({ world }) => {
  world.locale = 'pt-BR';
  stateOf(world).width = 390;
  const player = world.player(ANA);
  await player.visitor?.context.close();
  delete player.visitor;
  await openList(world);
});

When('she creates a room using only the keyboard', async ({ world }) => {
  const page = await openList(world);
  await expect(page.getByText('Nenhuma sala combina com estes filtros')).toBeVisible({
    timeout: API_WAIT_MS,
  });
  // Tab from the top of the page to "Criar sala", then Enter.
  await page.locator('body').click({ position: { x: 1, y: 1 } });
  for (let step = 0; step < 60; step += 1) {
    await page.keyboard.press('Tab');
    if (await callOf(page).evaluate((element) => element === document.activeElement)) {
      break;
    }
  }
  await expect(callOf(page), 'the keyboard reached "Criar sala"').toBeFocused();
  await page.keyboard.press('Enter');
  const form = formOf(page);
  await expect(form).toBeVisible();
  stateOf(world).formText = (await form.textContent()) ?? '';
  const sideways = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(sideways, 'pixels the page scrolls sideways while the form is open').toBeLessThanOrEqual(0);
  // The step opens on the first activity (Baal); the arrows move inside a group and Tab between groups.
  await page.keyboard.press('Space');
  await page.keyboard.press('Tab');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(form.getByRole('radio', { name: 'Inferno', exact: true })).toBeChecked();
  // Six tags and "Cancelar", then "Criar".
  for (let stop = 0; stop < 8; stop += 1) {
    await page.keyboard.press('Tab');
  }
  await expect(form.getByRole('button', { name: 'Criar', exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(roomScreen(page), 'the room screen').toBeVisible({ timeout: API_WAIT_MS });
});

Then('every label of the form is in Portuguese', ({ world }) => {
  const text = stateOf(world).formText ?? '';
  for (const shown of ['Criar uma sala', 'Atividade', 'Dificuldade', 'Etiquetas', 'Cancelar', 'Criar']) {
    expect(text, `the form shows "${shown}"`).toContain(shown);
  }
  // Whole words only: "Cancelar" is not "Cancel".
  for (const english of ['Create a room', 'Activity', 'Difficulty', 'Cancel', 'Tags']) {
    expect(text, `the form does not show "${english}"`).not.toMatch(new RegExp(`\\b${english}\\b`));
  }
});

// "the page does not scroll sideways" is the step of `site-shell`: it reads the visitor's page, which is the room screen here.
