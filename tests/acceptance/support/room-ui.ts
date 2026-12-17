// Where the room shows on the site (room-screens): the room screen before the game, the in-game screen and the ended card.
// Steps find the room through these helpers and not through markup of their own, so a restyle changes one file. Only roles,
// names and ARIA attributes are used, never a class (the design system's CSS modules hash them).
import { expect, type Locator, type Page } from '@playwright/test';

/** The room screen or the in-game screen: both are one section labelled by the screen's heading. */
export function roomScreen(page: Page): Locator {
  return page.locator('section[aria-labelledby="room-heading"]');
}

/** The game name of the run: the first `code` of the screen is the game name card's. */
export function gameNameOf(page: Page): Locator {
  return roomScreen(page).locator('code').first();
}

/** The label of the stepper's current step (the room screen only; the in-game screen has no stepper). */
export function currentStep(page: Page): Locator {
  return page
    .getByRole('list', { name: 'Room stages', exact: true })
    .locator('li[aria-current="step"] > span:nth-child(2)');
}

/** The four stage labels of the stepper, in order. */
export function stageLabels(page: Page): Locator {
  return page.getByRole('list', { name: 'Room stages', exact: true }).locator('li > span:nth-child(2)');
}

/** The tiles of the party, one per member in join order. */
export function partyTiles(page: Page): Locator {
  return page.getByRole('list', { name: 'Party', exact: true }).getByRole('listitem');
}

/** The tile of a player, found by the class and level of the player's character. */
export function partyTile(page: Page, character: RegExp): Locator {
  return partyTiles(page).filter({ hasText: character });
}

/** The tiles the members' own agents confirmed. */
export function confirmedTiles(page: Page): Locator {
  return page.locator('li[data-presence="in-game"]');
}

/** The row of a run in the run history (the in-game screen), and, when `current`, only while it is the run in progress. */
export function runRow(page: Page, run: number, gameName: string, current = true): Locator {
  const row = page
    .getByRole('region', { name: 'Run history', exact: true })
    .getByRole('row')
    .filter({ hasText: `Run ${run}` })
    .filter({ hasText: gameName });
  return current ? row.filter({ hasText: 'Now' }) : row;
}

/** Closes the room as the host does: "Close room", then the dialog's own "Close room" that confirms it (RSC-08). */
export async function closeRoomOnSite(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Close room', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Close the room?', exact: true })
    .getByRole('button', { name: 'Close room', exact: true })
    .click();
}

/** What the page shows of the room, as plain data: the current step, or the tiles of the in-game screen. */
export interface ShownRoom {
  readonly step: string | null;
  readonly tiles: readonly { readonly host: boolean; readonly presence: string }[];
}

/**
 * The stage the page shows. The room screen tells it by its stepper. The in-game screen has no stepper (a run after the first
 * comes back to Awaiting host and Created while the party rejoins): it is told by the tiles, as INV-06 makes them agree with
 * the stage: Active when every member is in game, Created when the host is and someone is not, Awaiting host when the host
 * is not.
 */
export function stageShown(shown: ShownRoom): string | null {
  if (shown.step !== null) return shown.step;
  if (shown.tiles.length === 0) return null;
  if (shown.tiles.every((tile) => tile.presence === 'in-game')) return 'Active';
  const host = shown.tiles.find((tile) => tile.host);
  return host?.presence === 'in-game' ? 'Created' : 'Awaiting host';
}

/** Reads the page for `stageShown`. The function runs in the browser, so it uses nothing outside itself. */
async function readShown(page: Page): Promise<ShownRoom> {
  return page.evaluate(() => {
    const step = document.querySelector('ol[aria-label="Room stages"] [aria-current="step"]');
    const tiles = Array.from(document.querySelectorAll('ul[aria-labelledby="room-party-heading"] > li'));
    return {
      step: step?.children[1]?.textContent ?? null,
      tiles: tiles.map((tile) => ({
        host: (tile.textContent ?? '').includes('Host'),
        presence: tile.getAttribute('data-presence') ?? '',
      })),
    };
  });
}

/** Waits until the page shows the room in the stage the label names, within `timeout` ms. */
export async function expectShownStage(
  page: Page,
  label: string,
  timeout: number,
  message?: string,
): Promise<void> {
  await expect
    .poll(async () => stageShown(await readShown(page)), {
      timeout,
      intervals: [50, 100, 200],
      message: message ?? `the room as ${label}`,
    })
    .toBe(label);
}
