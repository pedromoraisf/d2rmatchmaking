// Steps of agent-rejoin-fix (ARJ-01 to ARJ-03): the agent of a player who leaves a room drops it, and the player who joins the
// same room again from the room list is confirmed again. Black box: the headless agent (the real core, reading a drawn Party
// fixture) holds the room, the browser shows the site. The steps the scenarios share with agent-room-lifecycle (the host with a
// confirmed presence, the Party panel, "Bob's site shows Alice", "shows the room as presence confirmed") are reused as written.
import { expect } from '@playwright/test';
import { Given, Then, When, test } from '../fixtures.ts';
import { headlessOf, pageOf, roomViewOf } from './lobby-rooms.steps.ts';
import { sessionHeader } from './queues.steps.ts';
import type { World } from '../support/world.ts';

/** How long the agent has to hear the leave and the API to take the join. */
const DROP_WAIT_MS = 30_000;
const SCENARIO_TIMEOUT_MS = 600_000;

/** What Alice needs to come back to the room she left: its id and the character she joined it with. */
const left = new WeakMap<World, { roomId: string; characterId: string }>();

async function dropOf(world: World, name: string): Promise<void> {
  const dropped = await headlessOf(world, name).agent.waitFor('room-dropped', DROP_WAIT_MS);
  expect(dropped.event, `${name}'s agent dropped the room`).toBe('room-dropped');
}

Then("Alice's agent no longer holds a room", async ({ world }) => {
  await dropOf(world, 'Alice');
});

Given('Alice left the room on the site and her agent no longer holds a room', async ({ world }) => {
  test.setTimeout(SCENARIO_TIMEOUT_MS);
  const room = await roomViewOf(world, 'Alice');
  const alice = room.members.find((member) => member.accountId === room.you);
  expect(alice?.characterId, 'the character Alice joined the room with').toBeTruthy();
  left.set(world, { roomId: room.roomId, characterId: String(alice?.characterId) });
  await pageOf(world, 'Alice').getByRole('button', { name: 'Leave room', exact: true }).click();
  await dropOf(world, 'Alice');
});

When('Alice joins the room again from the room list', async ({ world }) => {
  const before = left.get(world);
  if (before === undefined) {
    throw new Error('Alice left no room in this scenario');
  }
  const headers = { ...(await sessionHeader(world, 'Alice')), 'Content-Type': 'application/json' };
  const origin = world.site.site;
  // The room is in the list the site shows (the list is the open rooms of her region), and it takes her back.
  const listed = await fetch(`${world.site.api}/v1/rooms`, {
    headers,
    signal: AbortSignal.timeout(15_000),
  });
  expect(listed.status, 'Alice reads the room list').toBe(200);
  const rooms = ((await listed.json()) as { rooms: { id: string }[] }).rooms;
  expect(
    rooms.map((row) => row.id),
    'the room Alice left is in the room list',
  ).toContain(before.roomId);
  const joined = await fetch(`${world.site.api}/v1/rooms/${before.roomId}/join`, {
    method: 'POST',
    headers: { ...headers, Origin: origin },
    body: JSON.stringify({ characterId: before.characterId }),
    signal: AbortSignal.timeout(15_000),
  });
  expect(joined.status, 'Alice joins the room again').toBe(200);
});
