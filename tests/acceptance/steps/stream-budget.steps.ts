// Steps of stream-budget (SBG-02, SBG-03, SBG-06): the stream carries what each side reads. Black box: the raw streams of
// the API, the simulated agents, and the room's own view for the room id and the game name.
import { expect } from '@playwright/test';
import { Given, Then, When } from '../fixtures.ts';
import type { StreamEvent } from '../support/sse.ts';
import { type World } from '../support/world.ts';
import { formRoom, roomViewOf } from './lobby-rooms.steps.ts';
import { ONLINE } from './queues.steps.ts';

const STREAM_WAIT_MS = 15_000;
const PLAYERS = ['Alice', 'Bob'] as const;

interface RoomMember {
  accountId?: string;
  joinOrder?: number;
  role?: string;
  confirmed?: boolean;
  characterId?: string;
  team?: string;
}
interface RoomData {
  roomId?: string;
  stage?: string;
  members?: RoomMember[];
}

const dataOf = (event: StreamEvent): RoomData => event.data as RoomData;
const isStage =
  (stage: string) =>
  (event: StreamEvent): boolean =>
    event.type === 'room.stage_changed' && dataOf(event).stage === stage;
const isMembers = (event: StreamEvent): boolean => event.type === 'room.member_changed';

/** What each player's site received for the step under test, by player. */
const received = new WeakMap<World, Map<string, StreamEvent>>();
const receivedOf = (world: World): Map<string, StreamEvent> => {
  const found = received.get(world) ?? new Map<string, StreamEvent>();
  received.set(world, found);
  return found;
};

async function everySite(world: World, matches: (event: StreamEvent) => boolean): Promise<void> {
  for (const name of PLAYERS) {
    const stream = await world.siteStreamOf(name);
    receivedOf(world).set(name, await stream.waitFor(matches, STREAM_WAIT_MS));
  }
}

async function observeRoomName(world: World, name: string): Promise<void> {
  const room = await roomViewOf(world, name);
  await world.observe(world.currentAgentOf(name), room.roomId, {
    type: 'GAME_NAME_SEEN',
    value: room.expectedGameName,
    run: room.run,
  });
  expect(world.last?.status, `the observation of ${name}'s agent`).toBe(202);
}

// --- SBG-02, SBG-03: the site's stage change lists no one, except where it changes a mark ---------------------------

Given('a room of two players whose sites and agents are watching', async ({ world }) => {
  await formRoom(world);
  for (const name of PLAYERS) {
    const agent = world.currentAgentOf(name);
    expect((await agent.heartbeat(ONLINE)).status, `${name}'s agent is online`).toBe(204);
    await world.siteStreamOf(name);
    await world.agentStreamOf(agent);
  }
});

When("the host's agent fetches the room assignment", async ({ world }) => {
  expect((await world.currentAgentOf('Alice').assignment()).status, "the host's fetch").toBe(200);
});

When("the host's agent has the assignment and sees the room's game name", async ({ world }) => {
  expect((await world.currentAgentOf('Alice').assignment()).status, "the host's fetch").toBe(200);
  await observeRoomName(world, 'Alice');
});

When("the other player's agent sees the room's game name", async ({ world }) => {
  await observeRoomName(world, 'Bob');
});

Then("each player's site is told the room and its new stage", async ({ world }) => {
  const room = (await roomViewOf(world, 'Alice')).roomId;
  await everySite(world, isStage('awaiting_host'));
  for (const name of PLAYERS) {
    expect(dataOf(receivedOf(world).get(name) as StreamEvent).roomId, `the room told to ${name}`).toBe(room);
  }
});

Then('that message carries an empty member list', ({ world }) => {
  for (const name of PLAYERS) {
    const members = dataOf(receivedOf(world).get(name) as StreamEvent).members;
    expect(members, `the member list told to ${name}`).toEqual([]);
  }
});

Then('the agents are told nothing about the stage', async ({ world }) => {
  // The site's copy has arrived: the agent's copy, if there were one, travels with it.
  await new Promise((resolve) => setTimeout(resolve, 1_000));
  for (const name of PLAYERS) {
    const stream = await world.agentStreamOf(world.currentAgentOf(name));
    expect(
      stream.events.filter((event) => event.type === 'room.stage_changed'),
      `the stage changes told to ${name}'s agent`,
    ).toEqual([]);
  }
});

Then("each player's site is told the room is created with both players listed", async ({ world }) => {
  await everySite(world, isStage('created'));
  for (const name of PLAYERS) {
    expect(
      dataOf(receivedOf(world).get(name) as StreamEvent).members?.length,
      `the players listed to ${name}`,
    ).toBe(2);
  }
});

Then('the host is confirmed in that list and the other player is not', ({ world }) => {
  for (const name of PLAYERS) {
    const members = dataOf(receivedOf(world).get(name) as StreamEvent).members ?? [];
    expect(
      members.filter((member) => member.confirmed === true).map((member) => member.role),
      `who is confirmed for ${name}`,
    ).toEqual(['host']);
  }
});

const bothConfirmed = (event: StreamEvent): boolean =>
  isMembers(event) &&
  (dataOf(event).members ?? []).length === 2 &&
  (dataOf(event).members ?? []).every((member) => member.confirmed === true);

Then("each player's site is told the room's members with both marks confirmed", async ({ world }) => {
  await everySite(world, bothConfirmed);
});

Then("each player's site is then told the room is active with an empty member list", async ({ world }) => {
  for (const name of PLAYERS) {
    const stream = await world.siteStreamOf(name);
    const active = await stream.waitFor(isStage('active'), STREAM_WAIT_MS);
    expect(dataOf(active).members, `the member list of the stage change told to ${name}`).toEqual([]);
    expect(
      stream.events.indexOf(active),
      `the stage change comes after the confirmation for ${name}`,
    ).toBeGreaterThan(stream.events.findIndex(bothConfirmed));
  }
});

Then('each listed member has an account, a join order, a role and a mark', async ({ world }) => {
  await everySite(world, bothConfirmed);
  for (const name of PLAYERS) {
    const members = dataOf(receivedOf(world).get(name) as StreamEvent).members ?? [];
    expect(members.length, `the players listed to ${name}`).toBe(2);
    for (const member of members) {
      expect(typeof member.accountId, 'account').toBe('string');
      expect(typeof member.joinOrder, 'join order').toBe('number');
      expect(typeof member.role, 'role').toBe('string');
      expect(typeof member.confirmed, 'mark').toBe('boolean');
    }
  }
});

Then('no listed member has a character id or a team', ({ world }) => {
  for (const name of PLAYERS) {
    for (const member of dataOf(receivedOf(world).get(name) as StreamEvent).members ?? []) {
      expect(Object.keys(member), `the fields told to ${name}`).not.toContain('characterId');
      expect(Object.keys(member), `the fields told to ${name}`).not.toContain('team');
    }
  }
});
