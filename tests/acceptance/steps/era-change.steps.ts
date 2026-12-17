// Steps of era-change (ERC-01 … ERC-09): the player changes the era of a declared character, over HTTP as the site does and
// from the profile by keyboard. The ladder stays declared once. Black box: the browser and HTTP only. Characters are
// registered and declared with the steps of `characters`, a signed-in player and a paired agent come from `agents`.
import { MyCharactersResponse } from '@d2rmm/contracts';
import { expect, type Locator, type Page } from '@playwright/test';
import { Given, Then, When } from '../fixtures.ts';
import { SESSION_COOKIE, type World } from '../support/world.ts';
import { card, openProfile, pageOf, tabTo } from './profile.steps.ts';
import { ONLINE, joinAs, readyCheckOf, readyPlayer, type QueueCharacter } from './queues.steps.ts';

/** The origin of a request the site does not own (the same origin the declaration scenarios use). */
const OTHER_ORIGIN = 'https://elsewhere.example';
const OPTION_STEPS = 4;
const API_WAIT_MS = 15_000;
/** The width of the phone a scenario opens the profile on, and the form text it read while the form was open. */
const states = new WeakMap<World, { width?: number; formText?: string }>();
function stateOf(world: World): { width?: number; formText?: string } {
  const found = states.get(world) ?? {};
  states.set(world, found);
  return found;
}

const ERA_VALUE: Readonly<Record<string, string>> = {
  classic: 'classic',
  expansion: 'lod',
  'reign of the warlock': 'rotw',
};
const ERA_TEXT: Readonly<Record<string, string>> = {
  classic: 'Classic',
  expansion: 'Expansion',
  'reign of the warlock': 'Reign of the Warlock',
};
const ERA_TEXT_PT: Readonly<Record<string, string>> = {
  classic: 'Clássico',
  expansion: 'Expansão',
  'reign of the warlock': 'Reign of the Warlock',
};
const LADDER_TEXT: Readonly<Record<string, string>> = { ladder: 'Ladder', 'non-ladder': 'Non-ladder' };
const LADDER_VALUE: Readonly<Record<string, string>> = { ladder: 'ladder', 'non-ladder': 'non-ladder' };

function wordValue<T>(table: Readonly<Record<string, T>>, word: string, what: string): T {
  const value = table[word];
  if (value === undefined) {
    throw new Error(`the scenarios use no ${what} "${word}"`);
  }
  return value;
}

/** The character of a player by name, as the API lists it for the session of one of the candidate owners. */
async function findCharacter(world: World, owners: readonly string[], characterName: string) {
  for (const owner of new Set(owners)) {
    const response = await fetch(`${world.site.api}/v1/me/characters`, {
      headers: { Cookie: `${SESSION_COOKIE}=${await world.sessionOf(owner)}` },
      signal: AbortSignal.timeout(10_000),
    });
    expect(response.status, `${owner}'s character list`).toBe(200);
    const found = MyCharactersResponse.parse(await response.json()).characters.find(
      (character) => character.name.toLowerCase() === characterName.toLowerCase(),
    );
    if (found !== undefined) {
      return found;
    }
  }
  throw new Error(`no player of the scenario holds a character named "${characterName}"`);
}

const PLAYERS = ['Alice', 'Bob'];

// --- Changing the era over HTTP (ERC-01 … ERC-06) ------------------------------------------------------------------------------

When(
  /^(\w+) changes the era of "([^"]+)" to (?:"([^"]+)"|([A-Za-z ]+?))(?: (and also sends a ladder|from the site|without a session|from another origin))?$/,
  async (
    { world },
    actor: string,
    characterName: string,
    quotedEra: string | undefined,
    eraWords: string | undefined,
    how: string | undefined,
  ) => {
    const target = await findCharacter(world, [actor, ...PLAYERS], characterName);
    const era = quotedEra ?? wordValue(ERA_VALUE, (eraWords ?? '').toLowerCase(), 'era');
    const withSession = how !== 'without a session';
    const response = await fetch(`${world.site.api}/v1/me/characters/${target.id}/era`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Origin: how === 'from another origin' ? OTHER_ORIGIN : world.site.site,
        ...(withSession ? { Cookie: `${SESSION_COOKIE}=${await world.sessionOf(actor)}` } : {}),
      },
      body: JSON.stringify(how === 'and also sends a ladder' ? { era, ladder: 'non-ladder' } : { era }),
      signal: AbortSignal.timeout(10_000),
    });
    world.last = { status: response.status, body: await response.json().catch(() => undefined) };
  },
);

Then(
  /^"([^"]+)" is (ladder|non-ladder), ([A-Za-z ]+)$/,
  async ({ world }, characterName: string, ladder: string, era: string) => {
    const character = await findCharacter(world, PLAYERS, characterName);
    expect(character.ladder, 'the declared ladder').toBe(wordValue(LADDER_VALUE, ladder, 'ladder'));
    expect(character.era, 'the declared era').toBe(wordValue(ERA_VALUE, era.toLowerCase(), 'era'));
  },
);

// --- A character in use (ERC-04) ----------------------------------------------------------------------------------------------

/** The rival a ready check needs: a softcore ladder Sorceress of the same era, in the same queue. */
const RIVAL: QueueCharacter = {
  name: 'Rival',
  class: 'sorceress',
  level: 85,
  hardcore: false,
  unlockedDifficulties: ['normal', 'nightmare'],
  ladder: 'ladder',
  era: 'lod',
};

/** The player's agent reports online and the player's site stream is open, as a queue or room entry needs (INV-03). */
async function beOnline(world: World, name: string): Promise<void> {
  const answer = await world.currentAgentOf(name).heartbeat(ONLINE);
  expect(answer.status, `${name}'s heartbeat`).toBe(204);
  await world.siteStreamOf(name);
}

async function joinDuelQueue(world: World, name: string, characterName: string): Promise<void> {
  await beOnline(world, name);
  await joinAs(world, name, 'PvP', characterName, 'Nightmare', 'Americas', { format: 'duel', rules: 'gm' });
  expect(world.last?.status, `${name} queues with "${characterName}"`).toBe(201);
}

Given(/^(\w+) waits in the queue with "([^"]+)"$/, async ({ world }, name: string, characterName: string) => {
  await joinDuelQueue(world, name, characterName);
});

Given(
  /^(\w+) is in a ready check with "([^"]+)"$/,
  async ({ world }, name: string, characterName: string) => {
    await readyPlayer(world, 'Rita', RIVAL, 'stream');
    await joinDuelQueue(world, 'Rita', RIVAL.name);
    await joinDuelQueue(world, name, characterName);
    await expect
      .poll(async () => (await readyCheckOf(world, name)) !== null, {
        timeout: API_WAIT_MS,
        message: `${name} is in a ready check`,
      })
      .toBe(true);
  },
);

Given(/^(\w+) is in an open room with "([^"]+)"$/, async ({ world }, name: string, characterName: string) => {
  await beOnline(world, name);
  const character = await findCharacter(world, [name], characterName);
  const response = await fetch(`${world.site.api}/v1/rooms`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: world.site.site,
      Cookie: `${SESSION_COOKIE}=${await world.sessionOf(name)}`,
    },
    body: JSON.stringify({
      activity: 'duel1v1',
      difficulty: 'nightmare',
      tags: [],
      characterId: character.id,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  expect(response.status, `${name} opens a room with "${characterName}"`).toBe(201);
});

// --- The profile (ERC-07, ERC-09) ---------------------------------------------------------------------------------------------

/** The card of a character in the characters region, in English or in Portuguese. */
function cardIn(page: Page, characterName: string): Locator {
  return page
    .getByRole('region', { name: /^(Your characters|Seus personagens)$/u })
    .getByRole('listitem')
    .filter({ has: page.getByText(characterName, { exact: true }) });
}

/** The labels of the control in a language: the button that opens it, the radio of each era, Save and Cancel. */
interface ControlLabels {
  readonly change: (characterName: string) => string;
  readonly era: Readonly<Record<string, string>>;
  readonly save: string;
}
const ENGLISH: ControlLabels = {
  change: (characterName) => `Change the era of ${characterName}`,
  era: ERA_TEXT,
  save: 'Save',
};
const PORTUGUESE: ControlLabels = {
  change: (characterName) => `Alterar a era de ${characterName}`,
  era: ERA_TEXT_PT,
  save: 'Salvar',
};

/** Tab to "Change", open it, arrow to the era wanted, Tab to Save and press Enter (ERC-07). Keeps the form's text. */
async function changeEraByKeyboard(
  world: World,
  page: Page,
  characterName: string,
  eraWords: string,
  labels: ControlLabels,
): Promise<void> {
  const cardOf = cardIn(page, characterName);
  await tabTo(page, cardOf.getByRole('button', { name: labels.change(characterName), exact: true }));
  await page.keyboard.press('Enter');
  const wanted = cardOf.getByRole('radio', { name: wordValue(labels.era, eraWords, 'era'), exact: true });
  for (let press = 0; press < OPTION_STEPS && !(await wanted.isChecked()); press += 1) {
    await page.keyboard.press('ArrowDown');
  }
  await expect(wanted, 'the era is chosen').toBeChecked();
  await page.keyboard.press('Tab');
  const save = cardOf.getByRole('button', { name: labels.save, exact: true });
  await expect(save, 'Save has the keyboard focus').toBeFocused();
  stateOf(world).formText = (await cardOf.getByRole('form').textContent()) ?? '';
  await page.keyboard.press('Enter');
}

When(
  /^(\w+) opens the profile and, using only the keyboard, changes the era of "([^"]+)" to ([A-Za-z ]+)$/,
  async ({ world }, name: string, characterName: string, era: string) => {
    const page = await openProfile(world, name);
    await changeEraByKeyboard(world, page, characterName, era.toLowerCase(), ENGLISH);
  },
);

Then(/^"([^"]+)" offers no control to change the ladder$/, async ({ world }, characterName: string) => {
  const cardOf = card(pageOf(world), characterName);
  await expect(cardOf.getByRole('radio'), 'no radio while the era control is closed').toHaveCount(0);
  await expect(cardOf.getByRole('button', { name: /ladder/iu }), 'no button for the ladder').toHaveCount(0);
});

// The declared line of the card ("Ladder · Expansion"): while the era form is open the radio also says "Expansion".
Then(
  /^the declaration of "([^"]+)" still reads (ladder|non-ladder), ([A-Za-z ]+)$/,
  async ({ world }, characterName: string, ladder: string, era: string) => {
    const declared = `${wordValue(LADDER_TEXT, ladder, 'ladder')} · ${wordValue(ERA_TEXT, era.toLowerCase(), 'era')}`;
    await expect(
      cardIn(pageOf(world), characterName).locator('p').filter({ hasText: declared }),
      'the declared line',
    ).toBeVisible();
  },
);

When(
  /^(\w+) opens the profile and chooses "Change" for "([^"]+)"$/,
  async ({ world }, name: string, characterName: string) => {
    const page = await openProfile(world, name);
    await cardIn(page, characterName)
      .getByRole('button', { name: ENGLISH.change(characterName), exact: true })
      .click();
  },
);

Then(
  /^the era chosen for "([^"]+)" is ([A-Za-z ]+)$/,
  async ({ world }, characterName: string, era: string) => {
    await expect(
      cardIn(pageOf(world), characterName).getByRole('radio', {
        name: wordValue(ERA_TEXT, era.toLowerCase(), 'era'),
        exact: true,
      }),
      'the era chosen',
    ).toBeChecked();
  },
);

When(
  /^(\w+) opens the profile and tries to change the era of "([^"]+)" to ([A-Za-z ]+)$/,
  async ({ world }, name: string, characterName: string, era: string) => {
    const page = await openProfile(world, name);
    const cardOf = cardIn(page, characterName);
    await cardOf.getByRole('button', { name: ENGLISH.change(characterName), exact: true }).click();
    await cardOf
      .getByRole('radio', { name: wordValue(ERA_TEXT, era.toLowerCase(), 'era'), exact: true })
      .check();
    await cardOf.getByRole('button', { name: 'Save', exact: true }).click();
  },
);

Given("Alice's language is Portuguese and her screen is 390 pixels wide", ({ world }) => {
  world.locale = 'pt-BR';
  stateOf(world).width = 390;
});

/** Opens the profile of a player whose browser speaks Portuguese: the shared opener waits for the English header. */
async function openProfileInPortuguese(world: World, name: string, width: number | undefined): Promise<Page> {
  const session = await world.sessionOf(name);
  const visitor = await world.newVisitor();
  if (width !== undefined) {
    await visitor.page.setViewportSize({ width, height: 800 });
  }
  const previous = world.pendingSessionCookie;
  world.pendingSessionCookie = session;
  try {
    await world.openSite(visitor);
  } finally {
    world.pendingSessionCookie = previous;
  }
  await expect(
    visitor.page.getByText(`Conectado como ${name}`, { exact: true }),
    `"${name}" is signed in`,
  ).toBeVisible();
  world.player(name).visitor = visitor;
  await visitor.page.goto(`${world.site.site}/profile`);
  await expect(visitor.page.getByRole('region', { name: 'Seus personagens', exact: true })).toBeVisible({
    timeout: API_WAIT_MS,
  });
  return visitor.page;
}

When(
  /^(\w+) opens the profile and changes the era of "([^"]+)" using only the keyboard$/,
  async ({ world }, name: string, characterName: string) => {
    const page = await openProfileInPortuguese(world, name, stateOf(world).width);
    await changeEraByKeyboard(world, page, characterName, 'classic', PORTUGUESE);
  },
);

Then('every label of the control is in Portuguese', ({ world }) => {
  const text = stateOf(world).formText ?? '';
  for (const shown of ['Era', 'Clássico', 'Expansão', 'Salvar', 'Cancelar']) {
    expect(text, `the control shows "${shown}"`).toContain(shown);
  }
  for (const english of ['Classic', 'Expansion', 'Save', 'Cancel']) {
    expect(text, `the control does not show "${english}"`).not.toMatch(new RegExp(`\\b${english}\\b`));
  }
});

// "the page does not scroll sideways" is the step of `site-shell`: it reads the visitor's page, which is the profile here.
