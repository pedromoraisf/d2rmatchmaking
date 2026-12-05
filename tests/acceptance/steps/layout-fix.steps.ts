// Steps of layout-fix (LYF-01 … LYF-07): the open rooms table and the landing hero fit the page as in the prototype. The
// browser measures boxes (bounding boxes, scrollWidth and clientWidth); no screenshot is taken or stored. The signed-in
// player, the seeded room and "a visitor opens the site" come from room-list-screen and site; the steps here are new.
import { expect, type Locator, type Page } from '@playwright/test';
import { Then, When } from '../fixtures.ts';
import { listHeading, openListFor, pageOf } from './room-list-screen.steps.ts';

const SCREEN_HEIGHT = 900;
/** Sub-pixel rounding the layout engine does not make us pay for. */
const TOLERANCE = 1;

function tableBox(page: Page): Locator {
  return page.getByRole('region', { name: /^(Room list|Lista de salas)$/ });
}

async function box(locator: Locator): Promise<{ x: number; y: number; width: number; height: number }> {
  const found = await locator.boundingBox();
  expect(found, 'the element has a box').not.toBeNull();
  return found ?? { x: 0, y: 0, width: 0, height: 0 };
}

// --- LYF-01, LYF-02: the open rooms table -------------------------------------------------------------------------------

When(/^Ana opens the room list in a window (\d+) px wide$/, async ({ world }, width: string) => {
  const page = await openListFor(world, { width: Number(width) });
  await expect(tableBox(page).getByRole('row').nth(1), 'a room row is on screen').toBeVisible();
});

Then('the room table shows its five columns including "Join"', async ({ world }) => {
  const page = pageOf(world);
  const headers = tableBox(page).getByRole('columnheader');
  await expect(headers, 'five column headers').toHaveCount(5);
  const region = await box(tableBox(page));
  const join = await box(headers.getByText('Join', { exact: true }));
  expect(join.x + join.width, 'the Join header ends inside the table box').toBeLessThanOrEqual(
    region.x + region.width + TOLERANCE,
  );
});

Then("the room table's box does not scroll sideways", async ({ world }) => {
  const sizes = await tableBox(pageOf(world)).evaluate((element) => ({
    scroll: element.scrollWidth,
    client: element.clientWidth,
  }));
  expect(sizes.scroll, `scrollWidth ${sizes.scroll} against clientWidth ${sizes.client}`).toBeLessThanOrEqual(
    sizes.client + TOLERANCE,
  );
});

Then('the agent status is not in a column beside the list', async ({ world }) => {
  const page = pageOf(world);
  await expect(listHeading(page)).toBeVisible();
  const status = await box(page.getByRole('complementary', { name: /^(Status|Estado)$/ }));
  const list = await box(listHeading(page));
  expect(status.y + status.height, 'the status row ends above the list heading').toBeLessThanOrEqual(
    list.y + TOLERANCE,
  );
});

// --- LYF-04 … LYF-07: the landing's hero ------------------------------------------------------------------------------------

When(/^a visitor opens the site in a window (\d+) px wide$/, async ({ world }, width: string) => {
  const visitor = await world.newVisitor();
  await visitor.page.setViewportSize({ width: Number(width), height: SCREEN_HEIGHT });
  await world.openSite(visitor);
  await expect(visitor.page.getByRole('heading', { level: 1 })).toBeVisible();
});

function hero(page: Page): Locator {
  return page.locator('section[aria-labelledby="home-headline"]');
}

Then('the hero spans the window from edge to edge', async ({ world }) => {
  const page = world.currentVisitor.page;
  const width = page.viewportSize()?.width ?? 0;
  const found = await box(hero(page));
  expect(found.x, 'the hero starts at the left edge').toBeLessThanOrEqual(TOLERANCE);
  expect(found.x + found.width, 'the hero ends at the right edge').toBeGreaterThanOrEqual(width - TOLERANCE);
});

Then("the hero's text starts where the header's content starts", async ({ world }) => {
  const page = world.currentVisitor.page;
  const logo = await box(page.getByRole('banner').locator('img').first());
  const headline = await box(page.getByRole('heading', { level: 1 }));
  expect(Math.abs(headline.x - logo.x), 'headline against logo, left edges').toBeLessThanOrEqual(TOLERANCE);
});

Then('the mascot is above the eyebrow in the text column', async ({ world }) => {
  const page = world.currentVisitor.page;
  const mascot = await box(hero(page).locator('img'));
  const headline = await box(page.getByRole('heading', { level: 1 }));
  const eyebrow = await box(hero(page).locator('p').first());
  expect(Math.abs(mascot.x - headline.x), 'mascot and headline share a left edge').toBeLessThanOrEqual(
    TOLERANCE,
  );
  expect(mascot.y + mascot.height, 'the mascot ends above the eyebrow').toBeLessThanOrEqual(
    eyebrow.y + TOLERANCE,
  );
  const width = page.viewportSize()?.width ?? 0;
  if (width > 640) {
    expect(Math.round(mascot.width), 'the mascot is 132 px wide').toBe(132);
  }
});

Then('the hero scene stays inside the content container', async ({ world }) => {
  const page = world.currentVisitor.page;
  const container = await page
    .getByRole('banner')
    .getByRole('button', { name: /./u })
    .or(page.getByRole('banner').getByRole('link').last())
    .last()
    .boundingBox();
  const ring = await box(page.getByTestId('hero-scene').locator('svg'));
  const right = (container?.x ?? 0) + (container?.width ?? 0);
  expect(ring.x + ring.width, 'the ring ends at the header content right edge').toBeLessThanOrEqual(
    right + TOLERANCE,
  );
  const headline = await box(page.getByRole('heading', { level: 1 }));
  expect(ring.x, 'the ring starts right of the headline column start').toBeGreaterThan(headline.x);
});
