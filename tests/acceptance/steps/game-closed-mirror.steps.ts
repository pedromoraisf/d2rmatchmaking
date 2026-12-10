// Steps of game-closed-mirror (GCM-01 to GCM-03): a player who closes the game is shown as "Game closed" on every site, and the
// agent confirms them again when it reads the room's game name. Black box: the headless agent (the real core, reading a drawn Party
// fixture) tells the game process is gone through its heartbeat, the browser shows the site. The steps the scenarios share with
// agent-room-lifecycle ("Alice hosts a room … confirmed her presence", the Party panel, "Bob's site shows Alice") are reused as
// written; only the game process and Alice's own site are new here.
import { expect } from '@playwright/test';
import { Given, Then, When } from '../fixtures.ts';
import { headlessOf, memberRow, pageOf } from './lobby-rooms.steps.ts';
import type { World } from '../support/world.ts';

/** How long the heartbeat (every 15 seconds), the API and the site have to show the change. */
const MIRROR_WAIT_MS = 60_000;

/** The game process closes or opens: the agent's next heartbeat reports it (GCM-01). */
function gameProcess(world: World, running: boolean): void {
  headlessOf(world, 'Alice').agent.send(`game ${running ? 'open' : 'closed'}`);
}

When("Alice's agent reports that the game is not running", ({ world }) => {
  gameProcess(world, false);
});

Given("Alice's agent reported that the game is not running", async ({ world }) => {
  gameProcess(world, false);
  // The mark is on the room once Bob's site shows it: the next steps start from a room that is marked.
  await expect(memberRow(pageOf(world, 'Bob'), 'Alice'), "Alice's presence on Bob's site").toContainText(
    'Game closed',
    { timeout: MIRROR_WAIT_MS },
  );
});

When("Alice's agent reports that the game is running", ({ world }) => {
  gameProcess(world, true);
});

Then("Alice's site shows herself {string}", async ({ world }, text: string) => {
  await expect(memberRow(pageOf(world, 'Alice'), 'Alice'), "Alice's presence on her own site").toContainText(
    text,
    { timeout: MIRROR_WAIT_MS },
  );
});
