// Steps of ended-room-list (ERL-01 … ERL-06): the room list of a player whose last room ended, and the lookup behind it.
// Black box: the stack's staging API (an ended room is seeded through its test control, Ana added as its member, as the
// room-screens steps do for a third member), its controllable clock and the browser. The list, the form and the quick match
// step are room-list-screen's and open-rooms-screen's; these steps only set the state and read the notice.
import { expect, type Page } from '@playwright/test';
import { Given, Then, When } from '../fixtures.ts';
import type { World } from '../support/world.ts';
import { createAs } from './open-rooms.steps.ts';
import { roomOf } from './queues.steps.ts';
import { API_WAIT_MS, listHeading, pageOf } from './room-list-screen.steps.ts';

const ANA = 'Ana';
const NOTICE_EN = /^You have no open room: your last room has ended\./;
const NOTICE_PT = /^Você não tem sala aberta: sua última sala foi encerrada\./;
/** The time between two rooms, so their creation instants differ as the game numbers do in production (ERL-05, D3). */
const BETWEEN_ROOMS_MS = 60_000;

/** The ids of the rooms a scenario made for Ana, oldest first. */
const made = new WeakMap<World, string[]>();

function noticeOf(page: Page, text: RegExp) {
  return page.getByRole('status').filter({ hasText: text });
}

// --- ERL-01 … ERL-04: the site ------------------------------------------------------------------------------------------

Given(/^Ana's last room is (closed|expired)$/, async ({ world }, stage: string) => {
  await world.sessionOf(ANA);
  const accountId = world.player(ANA).accountId;
  expect(accountId, 'Ana has an account').toBeDefined();
  const room = await world.stack.seedRoom({ region: 'americas', members: 1, stage });
  await world.stack.seedRoomMember(room.roomId, accountId ?? '');
});

Given('Ana chose Portuguese', ({ world }) => {
  world.locale = 'pt-BR';
});

Then(
  /^she sees the room list with its filters, "([^"]+)" and "([^"]+)"$/,
  async ({ world }, create: string, quick: string) => {
    const page = pageOf(world);
    await expect(listHeading(page)).toBeVisible({ timeout: API_WAIT_MS });
    await expect(page.getByRole('region', { name: /^(Filters|Filtros)$/ })).toBeVisible();
    await expect(page.getByRole('button', { name: create, exact: true }).first()).toBeVisible({
      timeout: API_WAIT_MS,
    });
    await expect(page.getByRole('button', { name: quick, exact: true }).first()).toBeVisible();
  },
);

Then('she sees the notice that she has no open room, only ended ones', async ({ world }) => {
  const notice = noticeOf(pageOf(world), NOTICE_EN);
  await expect(notice).toBeVisible({ timeout: API_WAIT_MS });
  await expect(notice).toContainText('create one or use quick match');
});

Then('the notice that she has no open room is in Portuguese', async ({ world }) => {
  const notice = noticeOf(pageOf(world), NOTICE_PT);
  await expect(notice).toBeVisible({ timeout: API_WAIT_MS });
  await expect(notice).toContainText('crie uma ou use a partida rápida');
});

When('she puts the ended room away', async ({ world }) => {
  await pageOf(world).getByRole('button', { name: 'Back to open rooms', exact: true }).click();
});

When('she reloads the page', async ({ world }) => {
  const page = pageOf(world);
  await page.reload();
  await expect(listHeading(page)).toBeVisible({ timeout: API_WAIT_MS });
});

Then('she does not see the notice that she has no open room', async ({ world }) => {
  const page = pageOf(world);
  await expect(noticeOf(page, NOTICE_EN)).toHaveCount(0);
  await expect(noticeOf(page, NOTICE_PT)).toHaveCount(0);
});

// --- ERL-05, ERL-06: the lookup -----------------------------------------------------------------------------------------

Given('Ana was in three rooms that ended, one after the other', async ({ world }) => {
  const ids: string[] = [];
  for (let round = 0; round < 3; round += 1) {
    await world.stack.advanceClock(BETWEEN_ROOMS_MS);
    const answer = await createAs(world, ANA, 'Baal', 'Hell', []);
    expect(answer.status, `the ${round + 1}. room opens`).toBe(201);
    const roomId = String(answer.body['roomId']);
    await world.stack.changeRoom(roomId, { stage: 'closed' });
    ids.push(roomId);
  }
  made.set(world, ids);
});

Given('she then created a fourth room from the list', async ({ world }) => {
  await world.stack.advanceClock(BETWEEN_ROOMS_MS);
  const answer = await createAs(world, ANA, 'Baal', 'Hell', []);
  expect(answer.status, 'the fourth room opens').toBe(201);
  made.set(world, [...(made.get(world) ?? []), String(answer.body['roomId'])]);
});

When("the site reads Ana's room", async ({ world }) => {
  const room = await roomOf(world, ANA);
  expect(room, "Ana's room").not.toBeNull();
  world.player(ANA).room = { roomId: room?.roomId ?? '', gameName: room?.expectedGameName ?? '' };
});

Then('it is the fourth room', ({ world }) => {
  const rooms = made.get(world) ?? [];
  expect(rooms, 'four rooms were made').toHaveLength(4);
  expect(world.player(ANA).room?.roomId, 'the room the site reads').toBe(rooms[3]);
});
