// The agent reads the game-search screen (game-search-reading, GSR-01 to GSR-08, GSR-12). The agent is the headless example: the
// real core and screen loop, with a game-search reader, reading the drawn fixtures of `apps/agent/fixtures/game-search` (a picture
// and a sidecar with the text of each line). Nothing of the reading is sent, so the example prints one `reading` line per look at
// the screen, with counts and fixed words only; the steps read that line and the API, never the agent's internals. The consent
// and "the game shows the fixture" steps are characters-reading's.
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect } from '@playwright/test';
import { After, Then, When } from '../fixtures.ts';
import { type AgentEvent, characterFixture } from '../support/headless-agent.ts';
import type { World } from '../support/world.ts';
import { agentOf, stateOf, stopHeadless } from './characters-reading.steps.ts';

/** How long a scenario waits for a look to print its reading: a look every second, a start of the example's search each other. */
const READING_TIMEOUT_MS = 20_000;
/** Looks to wait before saying the agent read no game-search screen: more than the search rests between two reads. */
const QUIET_MS = 4_000;

interface Line {
  readonly text: string;
  readonly y: number;
}

/** The sidecar of the fixture a scenario showed, as lines, and the fixture's name. */
const shown = new WeakMap<World, { fixture: string; lines: Line[] }>();

function linesOf(sidecar: string): Line[] {
  const value = JSON.parse(readFileSync(sidecar, 'utf8')) as { lines?: { text: string; y: number }[] };
  return (value.lines ?? []).map((line) => ({ text: line.text, y: line.y }));
}

/** The drawn rows of a sidecar: the lines named `Drawn NN`. */
function rowNames(lines: readonly Line[]): string[] {
  return lines.filter((line) => /^Drawn \d\d$/.test(line.text)).map((line) => line.text);
}

function showGameSearch(world: World, fixture: string, withoutCountOf?: string): void {
  const state = stateOf(world);
  if (state.dir === undefined)
    throw new Error('the headless agent has no fixture directory in this scenario');
  const source = characterFixture(fixture);
  const suffix = withoutCountOf === undefined ? '' : `-no-count-${withoutCountOf.replace(/\W/g, '')}`;
  const png = path.join(state.dir, `${fixture}${suffix}.png`);
  copyFileSync(source.png, png);
  if (withoutCountOf === undefined) {
    copyFileSync(source.sidecar, `${png}.json`);
  } else {
    // The row's count cell is drawn as a mark no count is (`#`): the cell is there and cannot be read, so the reader refuses
    // that row (GSR-02). A row with no count cell at all is a name read alone, as the real prints mostly show it.
    const value = JSON.parse(readFileSync(source.sidecar, 'utf8')) as {
      lines: { text: string; x: number; y: number }[];
    };
    const row = value.lines.find((line) => line.text === withoutCountOf);
    if (row === undefined) throw new Error(`the fixture ${fixture} has no row named ${withoutCountOf}`);
    for (const line of value.lines) {
      if (line.y === row.y && line.x > 1300 && /^\d(\/8)?$/.test(line.text)) line.text = '#';
    }
    writeFileSync(`${png}.json`, `${JSON.stringify(value, null, 2)}\n`);
  }
  shown.set(world, { fixture, lines: linesOf(`${png}.json`) });
  agentOf(world).show(png);
}

function shownOf(world: World): { fixture: string; lines: Line[] } {
  const value = shown.get(world);
  if (value === undefined) throw new Error('the scenario showed no game-search fixture');
  return value;
}

/** Waits for a reading line that satisfies `matches`; the failure message lists what the agent printed. */
async function reading(world: World, matches: (line: AgentEvent) => boolean): Promise<AgentEvent> {
  return agentOf(world).waitFor('reading', READING_TIMEOUT_MS, matches);
}

// GSR-01, GSR-07, GSR-08: the screen is read, in each language and window mode.
When(/^the game shows the game-search fixture "([^"]+)"$/, ({ world }, fixture: string) => {
  showGameSearch(world, fixture);
});

When(
  /^the game shows the game-search fixture "([^"]+)" with one row's count unreadable$/,
  ({ world }, fixture: string) => {
    showGameSearch(world, fixture, 'Drawn 02');
  },
);

Then('the agent reads the game-search screen', async ({ world }) => {
  await reading(world, () => true);
});

// GSR-01: the other screens, and a frame with only shared words, are not the game-search screen. The example prints a reading
// only for a game-search frame; a quiet period longer than the search's rest says none came.
Then('the agent does not read the game-search screen', async ({ world }) => {
  await new Promise((resolve) => setTimeout(resolve, QUIET_MS));
  const lines = agentOf(world).events.filter((event) => event.event === 'reading');
  expect(lines, 'the reading lines the agent printed').toEqual([]);
});

// GSR-02: every complete row is read; a refused row leaves the others read.
Then('the agent reads every row of that fixture with its name and its player count', async ({ world }) => {
  const expected = rowNames(shownOf(world).lines).length;
  expect(expected, 'the fixture draws rows').toBeGreaterThan(0);
  await reading(world, (line) => line['rows'] === expected && line['refused'] === 0);
});

Then('the agent reads every other row of that fixture', async ({ world }) => {
  const expected = rowNames(shownOf(world).lines).length;
  await reading(world, (line) => line['rows'] === expected - 1);
});

Then('the agent refuses the row whose count was unreadable', async ({ world }) => {
  await reading(world, (line) => line['refused'] === 1);
});

Then('the agent refuses the row with the impossible count', async ({ world }) => {
  await reading(world, (line) => line['refused'] === 1);
});

// GSR-03: the details are read when one row is selected and the panel shows the fields of a game, or not read.
Then('the agent reads the details of the selected game', async ({ world }) => {
  await reading(world, (line) => line['selected'] === true && line['details'] === true);
});

Then('the details belong to the selected row of that fixture', ({ world }) => {
  // The line carries counts only; the tie is proved on the fixture (GSR-03, as the prints show the panel): exactly one row carries
  // the selection's mark, the panel shows the fields of a game (its labels) and names no game.
  const { fixture } = shownOf(world);
  const sidecar = JSON.parse(readFileSync(characterFixture(fixture).sidecar, 'utf8')) as {
    gold?: { y: number };
    lines: { text: string; x: number; y: number }[];
  };
  const mark = sidecar.gold;
  if (mark === undefined || Array.isArray(mark)) throw new Error('the fixture marks one selected row');
  const marked = sidecar.lines.filter(
    (line) => /^Drawn \d\d$/.test(line.text) && line.x < 1500 && line.y <= mark.y && mark.y <= line.y + 10,
  );
  expect(marked, 'exactly one row of the list carries the mark').toHaveLength(1);
  const panel = sidecar.lines.filter((line) => line.x >= 1500).map((line) => line.text);
  const labels = ['Elapsed Time', 'Level Restrictions', 'Item Spacing', 'Description'];
  expect(
    labels.filter((label) => panel.includes(label)).length,
    'the details panel shows the fields of a game',
  ).toBeGreaterThanOrEqual(2);
  expect(
    panel.filter((text) => /^Drawn \d\d$/.test(text)),
    'the details panel names no game',
  ).toEqual([]);
});

Then('the agent reads no details', async ({ world }) => {
  await reading(world, (line) => line['details'] === false && line['selected'] === false);
});

// GSR-04: the answer is an outcome, or none.
Then(/^the agent reads the answer "([^"]+)"$/, async ({ world }, outcome: string) => {
  const word = { 'does not exist': 'missing', full: 'full', other: 'other' }[outcome];
  if (word === undefined) throw new Error(`no answer is named "${outcome}"`);
  await reading(world, (line) => line['answer'] === word);
});

Then('the agent reads no answer', async ({ world }) => {
  await reading(world, (line) => line['answer'] === 'none');
  const answers = agentOf(world)
    .events.filter((event) => event.event === 'reading')
    .map((event) => event['answer']);
  expect(
    answers.every((answer) => answer === 'none'),
    `the answers read: ${answers.join(', ')}`,
  ).toBe(true);
});

// GSR-05: a frame read badly reads as no rows.
Then('the agent reads no rows', async ({ world }) => {
  if (shownOf(world).fixture === 'game-search-unsupported-size') {
    // An unsupported size is no game-search screen at all: no reading line is printed (GSR-08).
    await new Promise((resolve) => setTimeout(resolve, QUIET_MS));
    expect(agentOf(world).events.filter((event) => event.event === 'reading')).toEqual([]);
    return;
  }
  await reading(world, (line) => line['rows'] === 0);
});

// GSR-06: nothing is sent.
Then('the agent has posted no observation', ({ world }) => {
  const sent = agentOf(world).events.filter((event) =>
    ['observed', 'chat-observed', 'elsewhere-observed'].includes(event.event),
  );
  expect(sent, 'the observations the agent posted').toEqual([]);
});

// GSR-12: the line holds counts and fixed words only; no name is in the output.
Then("the agent's reading line holds only counts and fixed words", async ({ world }) => {
  const line = await reading(world, () => true);
  expect(Object.keys(line).sort()).toEqual(
    ['answer', 'details', 'event', 'refused', 'rows', 'screen', 'selected'].sort(),
  );
  expect(typeof line['rows']).toBe('number');
  expect(typeof line['refused']).toBe('number');
  expect(typeof line['selected']).toBe('boolean');
  expect(typeof line['details']).toBe('boolean');
  expect(['none', 'missing', 'full', 'other']).toContain(line['answer']);
  expect(line['screen']).toBe('game_search');
});

Then("no game name of that fixture is in the agent's output", ({ world }) => {
  const agent = agentOf(world);
  const output = `${JSON.stringify(agent.events)}\n${agent.stderrTail(200)}`;
  for (const name of rowNames(shownOf(world).lines)) {
    expect(output, `the agent's output holds "${name}"`).not.toContain(name);
  }
});

// Closes the example after each game-search scenario.
After({ tags: '@FR-33' }, async ({ world }) => {
  shown.delete(world);
  await stopHeadless(world);
});
