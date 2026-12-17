// Steps of design-system (DSY-01, DSY-02, DSY-06, DSY-08, DSY-09, DSY-16): what a player sees once the site is built on the
// design system's page shell: motion, fonts and origins, the keyboard walk of the header, the header in two languages and
// on a phone. Black box: the browser only. The sign-in, the agent, "opens the site" and "the page does not scroll
// sideways" steps are shared with the other site features and reused (site-shell, characters).
import { expect, type Page } from '@playwright/test';
import { Given, Then, When } from '../fixtures.ts';

/** The scenario value that keeps the first stops of the Tab walk for the Then steps. */
const STOPS = 'design-system.stops';

/** How many controls the header walk records: the skip link, the Open rooms entry and the first account control. */
const WALK_LENGTH = 4;

const LANGUAGES: Record<string, string> = { English: 'en-US', Portuguese: 'pt-BR' };

interface Stop {
  role: string | null;
  name: string;
  inHeader: boolean;
  outlineStyle: string;
  outlineWidth: string;
}

/** The page's header: the banner landmark. */
function header(page: Page) {
  return page.getByRole('banner');
}

// DSY-01: a system that asks for reduced motion gets none.
Given(/^\w+'s system asks for reduced motion$/, ({ world }) => {
  world.reducedMotion = true;
});

Then('nothing on the page is animated or transitions', async ({ world }) => {
  const page = world.currentVisitor.page;
  const moving = await page.evaluate(() => {
    const isZero = (list: string): boolean => list.split(',').every((part) => parseFloat(part) === 0);
    return Array.from(document.querySelectorAll('*'))
      .filter((element) => {
        const style = getComputedStyle(element);
        return (
          !isZero(style.transitionDuration) ||
          (style.animationName !== 'none' && !isZero(style.animationDuration))
        );
      })
      .map(
        (element) =>
          element.tagName.toLowerCase() + (element.className ? `.${String(element.className)}` : ''),
      );
  });
  expect(moving, 'the elements that still transition or animate').toEqual([]);
});

// DSY-02: three families, served by the site itself.
Then('the headings, the body text and the numbers use the three official families', async ({ world }) => {
  const page = world.currentVisitor.page;
  const families = await page.evaluate(async () => {
    await document.fonts.ready;
    const first = (css: string): string => (css.split(',')[0] ?? '').replace(/["']/g, '').trim();
    const heading = document.querySelector('h1');
    const body = document.querySelector('main');
    const declared: string[] = [];
    document.fonts.forEach((face) => declared.push(face.family.replace(/["']/g, '')));
    return {
      heading: heading === null ? '' : first(getComputedStyle(heading).fontFamily),
      body: body === null ? '' : first(getComputedStyle(body).fontFamily),
      numeric: first(getComputedStyle(document.documentElement).getPropertyValue('--font-numeric')),
      declared,
    };
  });
  expect(families.heading, 'the font of the page heading').toBe('Cinzel');
  expect(families.body, 'the font of the main column').toBe('Alegreya Sans');
  expect(families.numeric, 'the font for numbers and tags').toBe('Saira Condensed');
  for (const family of ['Cinzel', 'Alegreya Sans', 'Saira Condensed']) {
    expect(families.declared, `${family} is declared by the site`).toContain(family);
  }
});

Then("every font file was served by the site's own origin", ({ world }) => {
  const visitor = world.currentVisitor;
  const site = new URL(world.site.site).origin;
  const fonts = visitor.requests.filter((request) => request.resourceType === 'font');
  expect(fonts.length, 'the page asked for at least one font file').toBeGreaterThan(0);
  expect(
    fonts.filter((request) => new URL(request.url).origin !== site).map((request) => request.url),
    'the font files served from another origin',
  ).toEqual([]);
});

Then('no request went to another origin', ({ world }) => {
  const site = new URL(world.site.site).origin;
  const other = world.currentVisitor.requests
    .map((request) => request.url)
    .filter((url) => /^https?:/.test(url) && new URL(url).origin !== site);
  expect(other, 'the requests to another origin').toEqual([]);
});

// DSY-06: the header works from the keyboard.
When(/^(\w+) opens the site and presses Tab repeatedly$/, async ({ world, scenario }, name: string) => {
  const session = await world.sessionOf(name);
  const visitor = await world.newVisitor();
  const previous = world.pendingSessionCookie;
  world.pendingSessionCookie = session;
  try {
    await world.openSite(visitor);
  } finally {
    world.pendingSessionCookie = previous;
  }
  const page = visitor.page;
  await expect(page.getByText(`Signed in as ${name}`, { exact: true })).toBeVisible();
  const stops: Stop[] = [];
  for (let press = 0; press < WALK_LENGTH; press += 1) {
    await page.keyboard.press('Tab');
    stops.push(
      await page.evaluate((): Stop => {
        const element = document.activeElement as HTMLElement;
        const style = getComputedStyle(element);
        return {
          role: element.tagName === 'A' ? 'link' : element.tagName === 'BUTTON' ? 'button' : null,
          name: (element.textContent ?? '').trim(),
          inHeader: element.closest('header') !== null,
          outlineStyle: style.outlineStyle,
          outlineWidth: style.outlineWidth,
        };
      }),
    );
  }
  scenario.values.set(STOPS, stops);
});

Then(
  'the focus visits the skip link, the Open rooms entry and the account controls, in that order',
  ({ scenario }) => {
    const [skip, entry, account, signOut] = (scenario.values.get(STOPS) ?? []) as Stop[];
    expect(skip, 'the first stop is the skip link').toMatchObject({ role: 'link', name: 'Skip to content' });
    expect(entry, 'the second stop is the Open rooms entry').toMatchObject({
      role: 'link',
      name: 'Open rooms',
      inHeader: true,
    });
    // The account controls are the profile chip (PRF-01) and then Sign out.
    expect(account, 'the third stop is the profile chip in the header').toMatchObject({
      role: 'link',
      inHeader: true,
    });
    expect(account?.name, 'the profile chip names the player').toMatch(/Signed in as Alice$/);
    expect(signOut, 'the fourth stop is Sign out in the header').toMatchObject({
      role: 'button',
      name: 'Sign out',
      inHeader: true,
    });
  },
);

Then('each focused control shows a focus ring', ({ scenario }) => {
  const stops = (scenario.values.get(STOPS) ?? []) as Stop[];
  expect(stops).toHaveLength(WALK_LENGTH);
  expect(
    stops
      .filter((stop) => stop.outlineStyle !== 'solid' || parseFloat(stop.outlineWidth) < 2)
      .map((s) => s.name),
    'the focused controls without a focus ring of at least 2 px',
  ).toEqual([]);
});

Then("pressing Enter on the skip link moves the focus to the page's main content", async ({ world }) => {
  const page = world.currentVisitor.page;
  await page.getByRole('link', { name: 'Skip to content' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main'), 'the main content has the focus').toBeFocused();
});

// DSY-08: the header in the player's language. The shared "opens the site" step waits for the English "Signed in as ..."; the
// site speaks Portuguese here, so this step opens it with the browser's language set and waits for the signed-in state
// by what is the same in both languages: the sign-out control in the header (role button, "Sign out" or "Sair").
When(/^(\w+) opens the site in (English|Portuguese)$/, async ({ world }, name: string, language: string) => {
  world.locale = LANGUAGES[language];
  const session = await world.sessionOf(name);
  const visitor = await world.newVisitor();
  const previous = world.pendingSessionCookie;
  world.pendingSessionCookie = session;
  try {
    await world.openSite(visitor);
  } finally {
    world.pendingSessionCookie = previous;
  }
  await expect(
    visitor.page.getByRole('banner').getByRole('button', { name: /^(Sign out|Sair)$/u }),
    `"${name}" is signed in`,
  ).toBeVisible();
  await expect(visitor.page.locator('html'), 'the page language').toHaveAttribute(
    'lang',
    language === 'English' ? /^en/u : /^pt/u,
  );
  world.player(name).visitor = visitor;
});

Then(
  /^the header shows "(.+)", the agent state and (\w+)'s account$/,
  async ({ world }, entry: string, name: string) => {
    const banner = header(world.currentVisitor.page);
    await expect(
      banner.getByRole('link', { name: entry, exact: true }),
      `the entry "${entry}"`,
    ).toBeVisible();
    await expect(banner.getByRole('img', { name: /^(Agent|Agente) /u }), 'the agent state').toBeVisible();
    await expect(banner.getByText(name), `${name}'s account`).toBeVisible();
    await expect(
      banner.getByRole('button', { name: /^(Sign out|Sair)$/u }),
      'the sign-out control',
    ).toBeVisible();
  },
);

Then('the header has no Ranking entry', async ({ world }) => {
  await expect(
    header(world.currentVisitor.page).getByRole('link', { name: /ranking/i }),
    'a Ranking entry in the header',
  ).toHaveCount(0);
});

// DSY-09: on a phone the header fits.
Then('the header is fully visible', async ({ world }) => {
  const page = world.currentVisitor.page;
  const outside = await page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    return Array.from(document.querySelectorAll('header *'))
      .filter((element) => {
        const box = element.getBoundingClientRect();
        return box.width > 0 && (box.left < -0.5 || box.right > width + 0.5);
      })
      .map((element) => element.tagName.toLowerCase());
  });
  expect(outside, "the header's elements outside the screen").toEqual([]);
});

// DSY-16: the page's content sits in the main area.
Then("the page's content sits in the main area", async ({ world }) => {
  const main = world.currentVisitor.page.getByRole('main');
  await expect(
    main.getByRole('link', { name: 'Download the agent' }),
    'the agent download in main',
  ).toBeVisible();
});
