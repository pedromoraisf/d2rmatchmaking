// Steps of room-list-screen (RLU-01 … RLU-08): the room list as a player sees it on the site. Black box: the stack's staging API
// (rooms are seeded through its test control, as in room-list), its clock and the browser. The rooms themselves, their filters
// and their stream are room-list's business; these steps read what the screen shows and drive the controls on it.
// The Background (the platform with a fake clock, and Ana with her Sorceress) is room-list's.
import { expect, type Locator, type Page } from '@playwright/test';
import { Given, Then, When } from '../fixtures.ts';
import { flatten, siteCatalogues } from '../support/journey-text.ts';
import type { SeededRoom } from '../support/stack.ts';
import type { Visitor, World } from '../support/world.ts';

/** The window the API holds a change before it leaves (room-list D-10). */
const WINDOW_MS = 1000;
/** NFR-01: a change reaches the site within 2 seconds. */
const NFR_01_MS = 2000;
/** What the site and the API need to settle on a first view or a reconnect. */
export const API_WAIT_MS = 15_000;
const ANA = 'Ana';

interface ScreenState {
  /** The rooms a step seeded, by label. */
  readonly rooms: Map<string, { roomId: string; gameName: string }>;
  /** The last sequence number a step sent through the held stream. */
  lastSeq?: number;
}

const states = new WeakMap<World, ScreenState>();
function stateOf(world: World): ScreenState {
  let state = states.get(world);
  if (state === undefined) {
    state = { rooms: new Map() };
    states.set(world, state);
  }
  return state;
}

async function seed(world: World, label: string, kind: SeededRoom): Promise<void> {
  const made = await world.stack.seedRoom({ region: 'americas', ...kind });
  stateOf(world).rooms.set(label, made);
}

// --- Where the list shows ---------------------------------------------------------------------------------------------------

export function listHeading(page: Page): Locator {
  return page.getByRole('heading', { level: 2, name: /^(Open rooms|Salas abertas)$/ });
}

function tableBox(page: Page): Locator {
  return page.getByRole('region', { name: /^(Room list|Lista de salas)$/ });
}

function filtersBox(page: Page): Locator {
  return page.getByRole('region', { name: /^(Filters|Filtros)$/ });
}

function rowOf(page: Page, gameName: string): Locator {
  return tableBox(page).getByRole('row').filter({ hasText: gameName });
}

export function rowsShown(page: Page): Locator {
  return tableBox(page)
    .getByRole('row')
    .filter({ has: page.getByRole('rowheader') });
}

/** The page Ana is looking at, opened by an earlier step. */
export function pageOf(world: World): Page {
  const visitor = world.player(ANA).visitor;
  if (visitor === undefined) {
    throw new Error('Ana has no site open in this scenario');
  }
  return visitor.page;
}

/**
 * Opens the site for Ana once, signed in, and waits until the list heading shows. A second call reuses the page. `before` runs on
 * the page before it opens (the init script of the held stream, a viewport); `width` sets a phone's width.
 */
export async function openListFor(
  world: World,
  options: { width?: number; before?: (visitor: Visitor) => Promise<void> } = {},
): Promise<Page> {
  const known = world.player(ANA).visitor;
  if (known !== undefined) {
    return known.page;
  }
  const session = await world.sessionOf(ANA);
  const visitor = await world.newVisitor();
  if (options.width !== undefined) {
    await visitor.page.setViewportSize({ width: options.width, height: 800 });
  }
  await options.before?.(visitor);
  const previous = world.pendingSessionCookie;
  world.pendingSessionCookie = session;
  try {
    await world.openSite(visitor);
  } finally {
    world.pendingSessionCookie = previous;
  }
  world.player(ANA).visitor = visitor;
  await expect(listHeading(visitor.page), 'the room list is on screen').toBeVisible({ timeout: API_WAIT_MS });
  return visitor.page;
}

// --- RLU-01: where a signed-in player lands --------------------------------------------------------------------------------

Given('Ana is signed in', async ({ world }) => {
  expect(await world.sessionOf(ANA), "Ana's session").toBeTruthy();
});

When('she opens the site', async ({ world }) => {
  await openListFor(world);
});

Then("she sees the room list with her agent's status and her profile chip", async ({ world }) => {
  const page = pageOf(world);
  await expect(listHeading(page)).toBeVisible();
  const header = page.getByRole('banner');
  await expect(header.getByText('Agent online', { exact: false }).first()).toBeVisible();
  await expect(header.getByText(`Signed in as ${ANA}`, { exact: true })).toBeVisible();
});

// --- RLU-02: a row ----------------------------------------------------------------------------------------------------------

Given('a Baal room on Hell with 3 of 8 players is listed', async ({ world }) => {
  await seed(world, 'baal', { members: 3, activity: 'baal', difficulty: 'hell' });
});

Given('a PvP duel that is active with a free slot is listed', async ({ world }) => {
  await seed(world, 'duel', { members: 1, activity: 'duel1v1', stage: 'active' });
});

When(/^(?:Ana|she) looks at the list$/, async ({ world }) => {
  await openListFor(world);
});

Then(
  /^she sees its origin mark, its game name, Baal, Hell, ladder, softcore, its era, its stage and "3 \/ 8"$/,
  async ({ world }) => {
    const page = pageOf(world);
    const baal = stateOf(world).rooms.get('baal');
    const row = rowOf(page, baal?.gameName ?? '');
    await expect(row).toBeVisible({ timeout: API_WAIT_MS });
    for (const text of [
      'D2RMM room',
      baal?.gameName ?? '',
      'Baal',
      'Hell',
      'Ladder',
      'Softcore',
      'Expansion',
      'Created',
      '3 / 8',
    ]) {
      await expect(row, `the row shows "${text}"`).toContainText(text);
    }
  },
);

Then('its row says it does not accept a join now', async ({ world }) => {
  const page = pageOf(world);
  const duel = stateOf(world).rooms.get('duel');
  const row = rowOf(page, duel?.gameName ?? '');
  await expect(row).toBeVisible({ timeout: API_WAIT_MS });
  await expect(row).toContainText('Not joinable now');
});

// --- RLU-03: filters --------------------------------------------------------------------------------------------------------

Given('rooms of several activities and difficulties are listed', async ({ world }) => {
  await seed(world, 'baalHell', { members: 3, activity: 'baal', difficulty: 'hell' });
  await seed(world, 'baalNormal', { members: 3, activity: 'baal', difficulty: 'normal' });
  await seed(world, 'chaosHell', { members: 3, activity: 'chaos', difficulty: 'hell' });
  await seed(world, 'cowsNightmare', { members: 3, activity: 'cows', difficulty: 'nightmare' });
});

When('Ana chooses the activity Baal and the difficulty Hell', async ({ world }) => {
  const page = await openListFor(world);
  await expect(rowsShown(page)).toHaveCount(4, { timeout: API_WAIT_MS });
  const filters = filtersBox(page);
  await filters.getByRole('combobox', { name: 'Activity', exact: true }).selectOption({ label: 'Baal' });
  await filters.getByRole('combobox', { name: 'Difficulty', exact: true }).selectOption({ label: 'Hell' });
});

Then('only the Hell Baal rooms are shown', async ({ world }) => {
  const page = pageOf(world);
  const hell = stateOf(world).rooms.get('baalHell');
  await expect(rowsShown(page)).toHaveCount(1);
  await expect(rowOf(page, hell?.gameName ?? '')).toBeVisible();
});

Given('a Baal room she fits and a Chaos room she does not fit are listed', async ({ world }) => {
  await seed(world, 'baal', { members: 3, activity: 'baal', difficulty: 'hell', era: 'lod' });
  // Ana's Sorceress is Lord of Destruction: a Reign of the Warlock room does not fit her.
  await seed(world, 'chaos', { members: 3, activity: 'chaos', difficulty: 'hell', era: 'rotw' });
});

When('Ana chooses only rooms my character can join', async ({ world }) => {
  const page = await openListFor(world);
  await expect(rowsShown(page)).toHaveCount(2, { timeout: API_WAIT_MS });
  await filtersBox(page).getByRole('switch', { name: 'Only rooms my character can join' }).click();
});

Then('only the Baal room is shown', async ({ world }) => {
  const page = pageOf(world);
  const baal = stateOf(world).rooms.get('baal');
  await expect(rowsShown(page)).toHaveCount(1);
  await expect(rowOf(page, baal?.gameName ?? '')).toBeVisible();
});

// --- RLU-04: the fit --------------------------------------------------------------------------------------------------------

Given("a room on hardcore ladder is listed and Ana's active character is softcore", async ({ world }) => {
  await seed(world, 'hardcore', { members: 3, activity: 'baal', difficulty: 'hell', ladder: 'hc-ladder' });
});

Then('the row says her character does not fit, and why', async ({ world }) => {
  const page = pageOf(world);
  const hardcore = stateOf(world).rooms.get('hardcore');
  const row = rowOf(page, hardcore?.gameName ?? '');
  await expect(row).toBeVisible({ timeout: API_WAIT_MS });
  await expect(row).toContainText('Your character does not fit: another ladder or mode');
});

// --- RLU-05: nothing matches ------------------------------------------------------------------------------------------------

Given('no room is listed', () => {
  // The stack is reset before each scenario: nothing is listed until a step seeds a room.
});

Then('she sees the empty state with "Create a room" and "Quick match"', async ({ world }) => {
  const page = pageOf(world);
  await expect(page.getByText('No room matches these filters')).toBeVisible({ timeout: API_WAIT_MS });
  await expect(page.getByRole('button', { name: 'Create a room', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Quick match', exact: true })).toBeVisible();
});

Then('"Create a room" is enabled and opens the room form', async ({ world }) => {
  const page = pageOf(world);
  const create = page.getByRole('button', { name: 'Create a room', exact: true });
  await expect(create).toBeEnabled();
  await create.click();
  await expect(page.getByRole('dialog', { name: 'Create a room', exact: true })).toBeVisible();
  // The form is a modal: close it so the rest of the page is what the next step reads.
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
});

Then('"Quick match" is enabled and opens the quick match step', async ({ world }) => {
  const page = pageOf(world);
  const quick = page.getByRole('button', { name: 'Quick match', exact: true });
  await expect(quick).toBeEnabled();
  await quick.click();
  await expect(page.getByRole('dialog', { name: 'Quick match', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
});
// --- RLU-06: the stream -----------------------------------------------------------------------------------------------------

Given('Ana is looking at the list with a Baal room of 3 of 8 players', async ({ world }) => {
  await seed(world, 'baal', { members: 3, activity: 'baal' });
  const page = await openListFor(world);
  const baal = stateOf(world).rooms.get('baal');
  await expect(rowOf(page, baal?.gameName ?? '')).toContainText('3 / 8', { timeout: API_WAIT_MS });
});

When('a fourth player joins that room', async ({ world }) => {
  const baal = stateOf(world).rooms.get('baal');
  await world.stack.changeRoom(baal?.roomId ?? '', { members: 4 });
  await world.stack.advanceClock(WINDOW_MS);
});

Then('within 2 seconds her list shows {string}', async ({ world }, count: string) => {
  const baal = stateOf(world).rooms.get('baal');
  await expect(rowOf(pageOf(world), baal?.gameName ?? '')).toContainText(count, { timeout: NFR_01_MS });
});

Given('Ana is looking at the list', async ({ world }) => {
  await openListFor(world);
});

When("her site's stream is cut and comes back", async ({ world }) => {
  const page = pageOf(world);
  const accountId = world.player(ANA).accountId ?? '';
  await world.stack.closeSiteStreams(accountId);
  // A room opens while the stream is down: only a new snapshot can bring it.
  await seed(world, 'whileCut', { members: 2, activity: 'chaos' });
  await world.stack.advanceClock(WINDOW_MS);
  await expect
    .poll(() => world.stack.siteStreamCount(accountId), { timeout: API_WAIT_MS })
    .toBeGreaterThan(0);
  await expect(page.getByRole('region', { name: 'Room list' })).toBeVisible();
});

Then("her list is the server's list as it stands", async ({ world }) => {
  const page = pageOf(world);
  const room = stateOf(world).rooms.get('whileCut');
  await expect(rowOf(page, room?.gameName ?? '')).toBeVisible({ timeout: API_WAIT_MS });
  await expect(rowsShown(page)).toHaveCount(1);
});

// --- RLU-06: the sequence number of a change --------------------------------------------------------------------------------
// The held stream: the page keeps its real connection to the API (so the site counts as open) but takes the room list events
// from the step, one at a time, so the order and the sequence numbers are the scenario's.

interface Held {
  __emitRooms?: (type: string, data: unknown) => void;
}

async function holdRoomStream(visitor: Visitor): Promise<void> {
  await visitor.page.addInitScript(() => {
    const Real = window.EventSource;
    const held = new Map<string, (message: { data: string }) => void>();
    const proto = Real.prototype as unknown as {
      addEventListener: (
        this: { holds?: boolean },
        type: string,
        listener: unknown,
        options?: unknown,
      ) => void;
    };
    const original = proto.addEventListener;
    // Only the room list events of a stream opened with `rooms=1` are taken; every other event reaches the page as it came.
    proto.addEventListener = function (type, listener, options) {
      if (this.holds === true && (type === 'rooms.snapshot' || type === 'rooms.changed')) {
        held.set(type, listener as (message: { data: string }) => void);
        return;
      }
      original.call(this, type, listener, options);
    };
    const Source = function (this: { holds?: boolean }, url: string | URL, init?: EventSourceInit) {
      const source = new Real(url, init) as unknown as { holds?: boolean };
      source.holds = String(url).includes('rooms=1');
      return source;
    };
    window.EventSource = Source as unknown as typeof EventSource;
    (window as unknown as Held).__emitRooms = (type, data) => {
      held.get(type)?.({ data: JSON.stringify(data) });
    };
  });
}

async function emitRooms(page: Page, type: string, data: unknown): Promise<void> {
  await expect
    .poll(() => page.evaluate(() => typeof (window as unknown as Held).__emitRooms === 'function'))
    .toBe(true);
  await page.evaluate(
    ([kind, payload]) => {
      (window as unknown as Held).__emitRooms?.(kind as string, payload);
    },
    [type, data] as const,
  );
}

const HELD_ROOM = {
  id: '00000000-0000-4000-8000-000000000042',
  origin: 'platform',
  gameName: 'mmbaalhell-42',
  activity: 'baal',
  difficulty: 'hell',
  ladder: 'ladder',
  core: 'softcore',
  era: 'lod',
  stage: 'created',
  members: 3,
  capacity: 8,
  tags: [],
} as const;

Given('a client holds a list with sequence number {int}', async ({ world }, seq: number) => {
  const page = await openListFor(world, { before: holdRoomStream });
  await emitRooms(page, 'rooms.snapshot', { region: 'americas', seq, rooms: [HELD_ROOM] });
  await expect(rowOf(page, HELD_ROOM.gameName)).toContainText('3 / 8');
  stateOf(world).lastSeq = seq;
});

When('it receives a change with sequence number {int}', async ({ world }, seq: number) => {
  const page = pageOf(world);
  // A change with a number at or below the list's would show 4 players, a newer one 5: the count tells which was applied.
  const members = seq === stateOf(world).lastSeq ? 4 : 5;
  await emitRooms(page, 'rooms.changed', {
    seq,
    added: [],
    changed: [{ id: HELD_ROOM.id, members, stage: 'created' }],
    removed: [],
  });
});

Then('it ignores that change', async ({ world }) => {
  const page = pageOf(world);
  // The event has been delivered: let the page draw it, then it must still show the snapshot's count.
  await page.evaluate(
    () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
  );
  await expect(rowOf(page, HELD_ROOM.gameName)).toContainText('3 / 8');
  await expect(rowOf(page, HELD_ROOM.gameName)).not.toContainText('4 / 8');
});

Then('it applies that change', async ({ world }) => {
  await expect(rowOf(pageOf(world), HELD_ROOM.gameName)).toContainText('5 / 8', { timeout: NFR_01_MS });
});

// --- RLU-07: Portuguese -----------------------------------------------------------------------------------------------------

Given("Ana's language is Brazilian Portuguese", ({ world }) => {
  world.locale = 'pt-BR';
});

Then('every label, filter and message is in Portuguese', async ({ world }) => {
  const page = pageOf(world);
  await expect(page.getByRole('heading', { level: 2, name: 'Salas abertas', exact: true })).toBeVisible();
  const filters = filtersBox(page);
  await expect(filters).toBeVisible();
  for (const label of ['Origem', 'Atividade', 'Dificuldade', 'Ladder', 'Modo']) {
    await expect(filters.getByRole('combobox', { name: label, exact: true }), label).toBeVisible();
  }
  await expect(filters.getByRole('switch', { name: 'Só salas com vaga livre' })).toBeVisible();
  await expect(
    filters.getByRole('switch', { name: 'Só salas em que meu personagem pode entrar' }),
  ).toBeVisible();
  await expect(page.getByText('Nenhuma sala combina com estes filtros')).toBeVisible({
    timeout: API_WAIT_MS,
  });
  await expect(page.getByRole('button', { name: 'Criar sala', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Partida rápida', exact: true })).toBeVisible();
  // No English source string of the screen is left on the page where Portuguese differs.
  const { en, ptBR } = siteCatalogues();
  const portuguese = flatten(ptBR);
  const body = (await page.locator('main').innerText()).toLowerCase();
  for (const [key, text] of flatten(en)) {
    if (!key.startsWith('roomList.') || text.includes('{{') || portuguese.get(key) === text) continue;
    expect(body, `the English text of ${key} is not on the page`).not.toContain(text.toLowerCase());
  }
});

// --- RLU-08: keyboard and phone ---------------------------------------------------------------------------------------------

Given(/^(?:a list with several rooms|Ana has a list with several rooms)$/, async ({ world }) => {
  for (const [label, activity] of [
    ['one', 'baal'],
    ['two', 'chaos'],
    ['three', 'cows'],
    ['four', 'tz'],
  ] as const) {
    await seed(world, label, { members: 3, activity });
  }
});

/** The accessible name of the focused element, and whether the page shows where the focus is. */
async function focusedNow(page: Page): Promise<{ name: string; shown: boolean }> {
  return page.evaluate(() => {
    const element = document.activeElement;
    if (element === null || element === document.body) return { name: 'nothing', shown: false };
    const labelled =
      element.getAttribute('aria-label') ??
      (element as HTMLInputElement).labels?.[0]?.textContent ??
      element.textContent ??
      '';
    const rings = [element, element.parentElement].map((candidate) => {
      if (candidate === null) return false;
      const style = getComputedStyle(candidate);
      const outline = style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0;
      return outline || style.boxShadow !== 'none';
    });
    return { name: labelled.trim(), shown: rings.some(Boolean) };
  });
}

When('Ana uses only the keyboard', async ({ world }) => {
  const page = await openListFor(world);
  await expect(rowsShown(page)).toHaveCount(4, { timeout: API_WAIT_MS });
  // Tab from the top of the page until the focus enters the filters; the walk then goes control by control.
  await page.locator('body').click({ position: { x: 1, y: 1 } });
  for (let step = 0; step < 60; step += 1) {
    await page.keyboard.press('Tab');
    if ((await focusedNow(page)).name.startsWith('Play as')) return;
  }
  throw new Error('the keyboard never reached the first filter');
});

Then('she can reach every filter and every row, and see where she is', async ({ world }) => {
  const page = pageOf(world);
  const filters = ['Play as', 'Origin', 'Activity', 'Difficulty', 'Ladder', 'Mode'];
  const switches = ['Only rooms with a free slot', 'Only rooms my character can join'];
  const stops: { name: string; shown: boolean }[] = [await focusedNow(page)];
  for (let step = 1; step < filters.length + switches.length + 1; step += 1) {
    await page.keyboard.press('Tab');
    stops.push(await focusedNow(page));
  }
  const expected = [...filters, ...switches, 'Clear'];
  stops.forEach((stop, index) => {
    expect(stop.name, `stop ${index + 1} of the filters`).toContain(expected[index] ?? '');
    expect(stop.shown, `the focus shows on "${stop.name}"`).toBe(true);
  });
  // The next stop is the table, a labelled box the keyboard scrolls: its last row is reached from there.
  await page.keyboard.press('Tab');
  await expect(tableBox(page)).toBeFocused();
  expect((await focusedNow(page)).shown, 'the focus shows on the table').toBe(true);
  await page.keyboard.press('End');
  await expect(rowsShown(page).last()).toBeInViewport();
});

When('she opens it on a 390 pixel wide screen', async ({ world }) => {
  const page = await openListFor(world, { width: 390 });
  await expect(rowsShown(page)).toHaveCount(4, { timeout: API_WAIT_MS });
});

Then('only the room table scrolls inside its own box', async ({ world }) => {
  const page = pageOf(world);
  const box = tableBox(page);
  expect(await box.evaluate((element) => getComputedStyle(element).overflowX), 'the table box').toMatch(
    /auto|scroll/u,
  );
  // Nothing outside the box reaches past the width of the screen.
  const outside = await page.evaluate((boxLabel) => {
    const region = Array.from(document.querySelectorAll('[role="region"]')).find(
      (element) => element.getAttribute('aria-label') === boxLabel,
    );
    const width = document.documentElement.clientWidth;
    return Array.from(document.querySelectorAll('main *'))
      .filter((element) => region === undefined || !region.contains(element))
      .filter((element) => element.getBoundingClientRect().right > width + 1)
      .map((element) => element.tagName.toLowerCase());
  }, 'Room list');
  expect(outside, 'elements outside the table box wider than the screen').toEqual([]);
});
