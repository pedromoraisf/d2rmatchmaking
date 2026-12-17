// Steps of site-home (SHM-01 … SHM-14): the landing page of a signed-out visitor, the pairing steps of a new player and the
// code signing policy page in the new identity. Black box: the browser only. The sign-in, the language, "a visitor opens the
// site", the quoted-text steps, "the page does not scroll sideways", the origin and font steps and the Battle.net steps are
// shared with other features and reused. A scenario in Portuguese never waits for English text: a visitor's page is read by
// role and by what both languages share.
import { expect, type Locator, type Page } from '@playwright/test';
import { Given, Then, When } from '../fixtures.ts';

const SCREEN_HEIGHT = 900;
/** The scenario value that keeps the stops of a visitor's Tab walk for the Then steps. */
const WALK = 'site-home.walk';
const TAB_LIMIT = 80;

/** Every quoted text of a step line, in order. */
function quoted(text: string): string[] {
  return [...text.matchAll(/"([^"]*)"/g)].map((match) => match[1] ?? '');
}

/** The links of a name (exact) on the page. */
function link(page: Page, name: string): Locator {
  return page.getByRole('link', { name, exact: true });
}

/** A level 2 or 3 heading's section: the nearest region or list item holding the heading. */
function sectionOf(page: Page, heading: string, level: number): Locator {
  return page
    .getByRole('heading', { level, name: heading, exact: true })
    .locator('xpath=ancestor::*[self::section or self::li][1]');
}

// SHM-01: the one level 1 heading, the brand as a link.
Then(/^the page's only level 1 heading is "(.+)"$/, async ({ world }, headline: string) => {
  const headings = world.currentVisitor.page.getByRole('heading', { level: 1 });
  await expect(headings, 'the page has one level 1 heading').toHaveCount(1);
  await expect(headings, 'its text').toHaveText(headline);
});

Then('the brand in the header is a link and not a heading', async ({ world }) => {
  const banner = world.currentVisitor.page.getByRole('banner');
  await expect(banner.getByRole('link', { name: 'D2R Match Making', exact: true })).toHaveAttribute(
    'href',
    '/',
  );
  await expect(banner.getByRole('heading'), 'no heading in the header').toHaveCount(0);
});

Then(/^the page has exactly one level 1 heading$/, async ({ world }) => {
  await expect(world.currentVisitor.page.getByRole('heading', { level: 1 })).toHaveCount(1);
});

// SHM-02: the hero is drawn in the page.
Then("the hero shows the mascot from the site's own origin", async ({ world }) => {
  const page = world.currentVisitor.page;
  const site = new URL(world.site.site).origin;
  const mascot = page.getByTestId('hero-scene').locator('img');
  await expect(mascot, 'one mascot image in the hero').toHaveCount(1);
  const source = await mascot.getAttribute('src');
  expect(new URL(source ?? '', world.site.site).origin, 'the origin of the mascot').toBe(site);
  expect(source, 'the mascot is the project own file').toMatch(/^\/brand\/d2rmm-mascot-primary\.svg$/u);
  await expect
    .poll(() => mascot.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0), {
      message: 'the mascot loaded',
    })
    .toBe(true);
});

Then("the hero's scene is made of vector shapes and hidden from assistive technology", async ({ world }) => {
  const scene = world.currentVisitor.page.getByTestId('hero-scene');
  await expect(scene).toHaveAttribute('aria-hidden', 'true');
  const shapes = await scene.locator('svg circle').count();
  expect(shapes, 'the scene draws circles').toBeGreaterThan(10);
  await expect(scene.locator('video, canvas, picture, image'), 'no media element').toHaveCount(0);
});

Then("the hero loads no raster image, video or font beyond the site's three families", async ({ world }) => {
  const visitor = world.currentVisitor;
  const rasters = visitor.requests
    .filter((request) => request.resourceType === 'image' || request.resourceType === 'media')
    .map((request) => new URL(request.url).pathname)
    .filter((path) => !/\.svg$/u.test(path));
  expect(rasters, 'raster images and videos requested').toEqual([]);
  const families = await visitor.page.evaluate(async () => {
    await document.fonts.ready;
    const found: string[] = [];
    document.fonts.forEach((face) => found.push(face.family.replace(/["']/g, '')));
    return found;
  });
  for (const family of families) {
    expect(['Cinzel', 'Alegreya Sans', 'Saira Condensed'], `the font "${family}"`).toContain(family);
  }
});

// SHM-03: a visitor who asks for less motion gets a still hero. "nothing on the page is animated or transitions" is the
// design system's step.
Given("the visitor's system asks for reduced motion", ({ world }) => {
  world.reducedMotion = true;
});

Then('the hero still shows the mascot', async ({ world }) => {
  const mascot = world.currentVisitor.page.getByTestId('hero-scene').locator('img');
  await expect(mascot).toBeVisible();
});

// SHM-04: the only images are the project's own.
Then("every image on the page is a drawing of the project's own, served by the site", async ({ world }) => {
  const page = world.currentVisitor.page;
  const site = new URL(world.site.site).origin;
  const sources = await page.evaluate(() => [
    ...Array.from(document.images).map((image) => image.currentSrc || image.src),
    ...Array.from(document.querySelectorAll('*'))
      .map((element) => getComputedStyle(element).backgroundImage)
      .flatMap((value) => [...value.matchAll(/url\("?([^")]+)"?\)/g)].map((match) => match[1] ?? ''))
      .filter((value) => value !== ''),
  ]);
  expect(sources.length, 'the page shows at least the mascot').toBeGreaterThan(0);
  for (const source of sources) {
    const url = new URL(source, site);
    expect(url.origin, `the origin of ${source}`).toBe(site);
    expect(url.pathname, `${source} is one of the project's brand drawings`).toMatch(
      /^\/brand\/d2rmm-mascot-(primary|wink)\.svg$/u,
    );
  }
});

// SHM-05: the calls lead to the sign-in address of the header's link.
Then(/^"(.+)" and "(.+)" lead to the same address$/, async ({ world }, first: string, second: string) => {
  const page = world.currentVisitor.page;
  const one = await link(page, first).getAttribute('href');
  const two = await link(page, second).getAttribute('href');
  expect(one, `the address of "${first}"`).not.toBeNull();
  expect(one, `"${first}" and "${second}"`).toBe(two);
});

// SHM-06: the sections, the features, the agent's lists.
Then(/^the page has the sections ((?:"[^"]*"(?:, | and )?)+)$/, async ({ world }, list: string) => {
  const page = world.currentVisitor.page;
  for (const title of quoted(list)) {
    await expect(
      page.getByRole('heading', { level: 2, name: title, exact: true }),
      `the section "${title}"`,
    ).toBeVisible();
  }
});

Then(/^the features are ((?:"[^"]*"(?:, | and )?)+)$/, async ({ world }, list: string) => {
  const cards = sectionOf(world.currentVisitor.page, 'Features', 2).getByRole('heading', { level: 3 });
  await expect(cards).toHaveText(quoted(list));
});

Then(/^the agent section lists "(.+)"$/, async ({ world }, line: string) => {
  const items = sectionOf(world.currentVisitor.page, 'A read-only agent', 2).getByRole('listitem');
  await expect(items.filter({ hasText: line }), `"${line}"`).toHaveCount(1);
});

Then('the page shows no ranking, rating or season claim', async ({ world }) => {
  const text = await world.currentVisitor.page.locator('main').innerText();
  expect(text, 'the page speaks of no ELO, rating, season or ranking').not.toMatch(
    /\b(ELO|rating|ratings|season|seasons|ranking|rankings)\b/iu,
  );
});

// SHM-07: one download link, the section's links, the steps of J4.
Then(/^the page has exactly one link "(.+)"$/, async ({ world }, name: string) => {
  await expect(link(world.currentVisitor.page, name), `links named "${name}"`).toHaveCount(1);
});

Then('the download section links to the code signing policy and to the source code', async ({ world }) => {
  const section = world.currentVisitor.page.locator('#download');
  await expect(section.getByRole('link', { name: 'Code signing policy', exact: true })).toHaveAttribute(
    'href',
    '/code-signing',
  );
  await expect(section.getByRole('link', { name: 'Source code · MIT', exact: true })).toHaveAttribute(
    'href',
    'https://github.com/pedromoraisf/d2rmatchmaking',
  );
});

Then(
  /^the steps of "How it starts" are, in order, ((?:"[^"]*"(?:, | and )?)+)$/,
  async ({ world }, list: string) => {
    const steps = world.currentVisitor.page
      .locator('#how-it-works')
      .getByRole('listitem')
      .getByRole('heading');
    await expect(steps).toHaveText(quoted(list));
  },
);

// SHM-08: the pairing steps of a signed-in player with no agent, in either language.
Then(
  /^the pairing steps ((?:"[^"]*"(?:, | and )?)+) are shown in order$/,
  async ({ world }, list: string) => {
    const steps = world.currentVisitor.page
      .getByRole('heading', { level: 2 })
      .filter({ hasText: /^(Connect your agent|Conecte o seu agente)$/u })
      .locator('xpath=ancestor::section[1]')
      .getByRole('listitem')
      .getByRole('heading', { level: 3 });
    await expect(steps).toHaveText(quoted(list));
  },
);

Then('the pairing steps are gone', async ({ world }) => {
  await expect(
    world.currentVisitor.page.getByRole('heading', { name: /^(Connect your agent|Conecte o seu agente)$/u }),
  ).toHaveCount(0);
});

// SHM-09: a signed-in player is not shown the landing.
Then(/^the home page's headline "(.+)" is not shown$/, async ({ world }, headline: string) => {
  await expect(world.currentVisitor.page.getByText(headline, { exact: true })).toHaveCount(0);
});

// SHM-10: capitals come from the style.
Then('the headline is shown in capitals by the style, not typed in capitals', async ({ world }) => {
  const headline = world.currentVisitor.page.getByRole('heading', { level: 1 });
  const typed = (await headline.textContent()) ?? '';
  const shown = await headline.evaluate((element: HTMLElement) => ({
    transform: getComputedStyle(element).textTransform,
    family: getComputedStyle(element).fontFamily,
  }));
  expect(typed, 'the headline is typed in sentence case').not.toBe(typed.toUpperCase());
  expect(shown.transform, 'the style shows it in capitals').toBe('uppercase');
  expect(shown.family, 'in the display family').toMatch(/^"?Cinzel/u);
});

// SHM-11: the keyboard walk of a visitor.
When('a visitor presses Tab through the whole home page', async ({ world, scenario }) => {
  const visitor = await world.newVisitor();
  await world.openSite(visitor);
  await expect(visitor.page.getByRole('heading', { level: 1 })).toBeVisible();
  const stops: { index: number; name: string; outlineStyle: string; outlineWidth: string }[] = [];
  for (let press = 0; press < TAB_LIMIT; press += 1) {
    await visitor.page.keyboard.press('Tab');
    const focused = await visitor.page.evaluate(() => {
      const element = document.activeElement;
      if (element === null || element === document.body) return null;
      const style = getComputedStyle(element);
      return {
        index: Array.from(document.querySelectorAll('*')).indexOf(element),
        name: (element.textContent ?? '').trim(),
        outlineStyle: style.outlineStyle,
        outlineWidth: style.outlineWidth,
      };
    });
    if (focused === null || stops.some((seen) => seen.index === focused.index)) break;
    stops.push(focused);
  }
  scenario.values.set(WALK, stops);
});

Then('the skip link is the first stop', ({ scenario }) => {
  const stops = (scenario.values.get(WALK) ?? []) as { name: string }[];
  expect(stops[0]?.name, 'the first stop').toMatch(/^(Skip to content|Pular para o conteúdo)$/u);
});

Then(
  'every link and button of the page receives focus in reading order with a visible outline',
  async ({ world, scenario }) => {
    const stops = (scenario.values.get(WALK) ?? []) as {
      index: number;
      outlineStyle: string;
      outlineWidth: string;
    }[];
    const interactive = await world.currentVisitor.page.evaluate(() =>
      Array.from(document.querySelectorAll('*'))
        .map((element, index) => ({ element, index }))
        .filter(
          ({ element }) => element.matches('a[href], button') && !(element as HTMLButtonElement).disabled,
        )
        .map(({ index }) => index),
    );
    const reached = new Set(stops.map((stop) => stop.index));
    expect(
      interactive.filter((index) => !reached.has(index)),
      'the links and buttons the Tab walk did not reach',
    ).toEqual([]);
    const order = stops.map((stop) => stop.index);
    expect(order, 'the focus order is the reading order').toEqual([...order].sort((a, b) => a - b));
    expect(
      stops.filter((stop) => stop.outlineStyle !== 'solid' || parseFloat(stop.outlineWidth) < 1),
      'the focused elements without a visible outline',
    ).toEqual([]);
  },
);

Then(/^pressing Enter on "(.+)" moves the focus to the steps section$/, async ({ world }, name: string) => {
  const page = world.currentVisitor.page;
  await link(page, name).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#how-it-works'), 'the steps section has the focus').toBeFocused();
});

// SHM-12: a phone.
When(/^a visitor opens the site on a screen (\d+) pixels wide$/, async ({ world }, width: string) => {
  const visitor = await world.newVisitor();
  await visitor.page.setViewportSize({ width: Number(width), height: SCREEN_HEIGHT });
  await world.openSite(visitor);
  await expect(visitor.page.getByRole('heading', { level: 1 })).toBeVisible();
});

Then('the headline and the call to download are fully visible', async ({ world }) => {
  const page = world.currentVisitor.page;
  const width = page.viewportSize()?.width ?? 0;
  for (const locator of [page.getByRole('heading', { level: 1 }), link(page, 'Download the agent')]) {
    await locator.scrollIntoViewIfNeeded();
    const box = await locator.boundingBox();
    expect(box, 'the element has a box').not.toBeNull();
    expect(box?.x ?? -1, 'starts inside the screen').toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0), 'ends inside the screen').toBeLessThanOrEqual(width + 0.5);
  }
});

When(
  /^a visitor opens the code signing policy page on a screen (\d+) pixels wide$/,
  async ({ world }, width: string) => {
    const visitor = await world.newVisitor();
    await visitor.page.setViewportSize({ width: Number(width), height: SCREEN_HEIGHT });
    await visitor.page.goto(`${world.site.site}/code-signing`);
    await expect(visitor.page.getByRole('heading', { level: 2 })).toBeVisible();
  },
);

// SHM-14: the policy page wears the shell.
Then("the page has the site's header with the brand and the site's footer notice", async ({ world }) => {
  const page = world.currentVisitor.page;
  await expect(page.getByRole('banner').getByText('D2R Match Making', { exact: true })).toBeVisible();
  await expect(
    page
      .getByRole('contentinfo')
      .getByText(
        'D2R Match Making is a community project and is not affiliated with Blizzard Entertainment.',
        {
          exact: true,
        },
      ),
  ).toBeVisible();
});

Then(/^the page keeps its title "(.+)" as a level 2 heading$/, async ({ world }, title: string) => {
  await expect(world.currentVisitor.page.getByRole('heading', { level: 2, name: title })).toBeVisible();
});
