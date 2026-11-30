// Steps of preview-sign-in (PSI-01 to PSI-09): signing in with Battle.net on a feature preview through the staging
// callback. Black box: the @api scenarios speak HTTP to the staging API as the preview's browser would (the preview's
// Origin, the binder cookie the API set for it) and to the fake provider's own endpoints; the @web scenarios open the
// built site in a browser context that serves a preview address from the staging site (`previewVisitor`).
import { expect, type Route } from '@playwright/test';
import { Given, Then, When } from '../fixtures.ts';
import { PREVIEW_CODE_TTL_SECONDS, PREVIEW_DOMAIN } from '../support/stack.ts';
import { SESSION_COOKIE, type Visitor, type World } from '../support/world.ts';

const BINDER_COOKIE = '__Host-d2rmm_psi';
const OAUTH_COOKIE = '__Host-d2rmm_oauth';
const CODE_FRAGMENT = '#preview-sign-in=';
const CODE_SHAPE = /^[A-Za-z0-9_-]{43}$/;
/** The text a page shows while it waits for the first answer of the API. */
const LOADING_TEXT = /^(Loading…|Carregando…)$/;

/** What an API answered, read once: status, headers and the JSON body when there is one. */
interface Answer {
  readonly status: number;
  readonly headers: Headers;
  readonly body: unknown;
}

/** What one scenario's API-level browser holds and has been told (the cookies are the ones the API set for it). */
interface Journey {
  /** The preview address the visitor is on, when it is on one. */
  origin: string | undefined;
  /** The cookies the API set for the visitor, by name. */
  readonly cookies: Map<string, string>;
  start: Answer | undefined;
  /** The authorize URL of Battle.net the start redirected to. */
  authorizeUrl: string | undefined;
  callbackUrl: string | undefined;
  callback: Answer | undefined;
  /** The callbacks the visitor opened, oldest first (a callback opened twice, PSI-06). */
  readonly callbacks: Answer[];
  code: string | undefined;
  exchange: Answer | undefined;
  /** What the last exchange sent, to repeat it. */
  lastExchange: { readonly origin: string | undefined; readonly binder: string | undefined } | undefined;
  /** The API the journey talks to: the staging API, or the one with the mode off. */
  api: string;
  /** The site origin of that API (its callback and its failure page). */
  site: string;
}

function journeyOf(world: World, values: Map<string, unknown>): Journey {
  const existing = values.get('psi');
  if (existing !== undefined) {
    return existing as Journey;
  }
  const created: Journey = {
    origin: undefined,
    cookies: new Map(),
    start: undefined,
    authorizeUrl: undefined,
    callbackUrl: undefined,
    callback: undefined,
    callbacks: [],
    code: undefined,
    exchange: undefined,
    lastExchange: undefined,
    api: world.site.api,
    site: world.site.site,
  };
  values.set('psi', created);
  return created;
}

async function answerOf(response: Response): Promise<Answer> {
  return {
    status: response.status,
    headers: response.headers,
    body: await response.json().catch(() => undefined),
  };
}

/** The `name=value` of a cookie the answer sets, with its attributes, or undefined. */
function setCookieOf(answer: Answer, name: string): string | undefined {
  return answer.headers.getSetCookie().find((value) => value.startsWith(`${name}=`));
}

function valueOfSetCookie(setCookie: string): string {
  return setCookie.split(';')[0]?.slice(setCookie.indexOf('=') + 1) ?? '';
}

/** Keeps the cookies an answer sets (a cleared cookie is dropped). */
function keepCookies(journey: Journey, answer: Answer): void {
  for (const setCookie of answer.headers.getSetCookie()) {
    const name = setCookie.split('=')[0] ?? '';
    const value = valueOfSetCookie(setCookie);
    if (value === '' || /Expires=Thu, 01 Jan 1970/i.test(setCookie)) {
      journey.cookies.delete(name);
    } else {
      journey.cookies.set(name, value);
    }
  }
}

function cookieHeaderOf(cookies: ReadonlyMap<string, string>, only?: readonly string[]): string | undefined {
  const pairs = [...cookies].filter(([name]) => only === undefined || only.includes(name));
  return pairs.length === 0 ? undefined : pairs.map(([name, value]) => `${name}=${value}`).join('; ');
}

/** `GET /v1/auth/bnet/login`, with the return address when one is given. */
async function startSignIn(journey: Journey, returnTo: string | undefined): Promise<Answer> {
  const query = returnTo === undefined ? '' : `?return=${encodeURIComponent(returnTo)}`;
  const response = await fetch(`${journey.api}/v1/auth/bnet/login${query}`, {
    redirect: 'manual',
    signal: AbortSignal.timeout(10_000),
  });
  const answer = await answerOf(response);
  journey.start = answer;
  keepCookies(journey, answer);
  journey.authorizeUrl = answer.status === 302 ? (answer.headers.get('location') ?? undefined) : undefined;
  return answer;
}

/** The browser follows the redirect to Battle.net, which records the authorize request and answers with the callback URL. */
async function authorizeAtBattleNet(journey: Journey): Promise<void> {
  if (journey.authorizeUrl === undefined) {
    throw new Error('the sign-in was not sent to Battle.net in this scenario');
  }
  const authorized = await fetch(journey.authorizeUrl, {
    redirect: 'manual',
    signal: AbortSignal.timeout(10_000),
  });
  const callback = authorized.headers.get('location');
  if (authorized.status !== 302 || callback === null) {
    throw new Error(`the Battle.net authorize answered ${authorized.status}`);
  }
  journey.callbackUrl = callback;
}

/** The browser opens the callback URL Battle.net sent it to: on the API directly, with the cookies it holds for that address. */
async function openCallback(journey: Journey): Promise<Answer> {
  if (journey.callbackUrl === undefined) {
    throw new Error('Battle.net sent the visitor nowhere in this scenario');
  }
  const url = journey.callbackUrl.replace(`${journey.site}/api`, journey.api);
  // A preview's visitor holds no cookie of the staging address: its cookies are the preview's. A visitor of the staging
  // site holds the state cookie of its own sign-in.
  const cookie = journey.origin === undefined ? cookieHeaderOf(journey.cookies, [OAUTH_COOKIE]) : undefined;
  const response = await fetch(url, {
    redirect: 'manual',
    headers: cookie === undefined ? {} : { cookie },
    signal: AbortSignal.timeout(10_000),
  });
  const answer = await answerOf(response);
  journey.callback = answer;
  journey.callbacks.push(answer);
  return answer;
}

function codeOfLocation(origin: string, location: string | null): string | undefined {
  if (location === null || !location.startsWith(`${origin}/${CODE_FRAGMENT}`)) {
    return undefined;
  }
  return location.slice(`${origin}/${CODE_FRAGMENT}`.length);
}

/** A preview visitor that has signed in as far as the redirect back with a code: the code and the binder it holds. */
async function holdCode(journey: Journey, origin: string): Promise<void> {
  journey.origin = origin;
  const started = await startSignIn(journey, origin);
  expect(started.status, 'the preview sign-in starts').toBe(302);
  await authorizeAtBattleNet(journey);
  const callback = await openCallback(journey);
  const code = codeOfLocation(origin, callback.headers.get('location'));
  if (code === undefined) {
    throw new Error(
      `the callback gave no code: ${callback.status} ${callback.headers.get('location') ?? ''}`,
    );
  }
  journey.code = code;
}

/** `POST /v1/auth/bnet/preview-exchange` as the browser of a preview sends it. */
async function exchangeCode(
  journey: Journey,
  code: string,
  options: { readonly origin: string | undefined; readonly binder: string | undefined },
): Promise<Answer> {
  journey.lastExchange = options;
  const response = await fetch(`${journey.api}/v1/auth/bnet/preview-exchange`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(options.origin === undefined ? {} : { origin: options.origin }),
      ...(options.binder === undefined ? {} : { cookie: `${BINDER_COOKIE}=${options.binder}` }),
    },
    body: JSON.stringify({ code }),
    signal: AbortSignal.timeout(10_000),
  });
  const answer = await answerOf(response);
  journey.exchange = answer;
  return answer;
}

/**
 * Opens the callback the visitor was last sent to once more, when the scenario is an API-level preview sign-in (the step
 * "the visitor opens the same Battle.net callback again" is shared with identity-bnet, whose visitor is a browser).
 * Returns false when the scenario holds no such sign-in.
 */
export async function reopenPreviewCallback(values: Map<string, unknown>): Promise<boolean> {
  const journey = values.get('psi') as Journey | undefined;
  if (journey === undefined) {
    return false;
  }
  await openCallback(journey);
  return true;
}

function requireCode(journey: Journey): string {
  if (journey.code === undefined) {
    throw new Error('the visitor holds no sign-in code in this scenario');
  }
  return journey.code;
}

function requireOrigin(journey: Journey): string {
  if (journey.origin === undefined) {
    throw new Error('the visitor is on no preview in this scenario');
  }
  return journey.origin;
}

// ---- Background and the mode ---------------------------------------------------------------------------------------

Given(/^the preview sign-in mode is on for "(.+)"$/, ({ world }, domain: string) => {
  expect(world.stack.staging.api, 'the staging API').toBeDefined();
  expect(domain, 'the domain the stack configures the staging API with').toBe(PREVIEW_DOMAIN);
});

Given('the preview sign-in mode is off', async ({ world, scenario }) => {
  world.site = await world.stack.previewOff();
  scenario.values.delete('psi');
  journeyOf(world, scenario.values);
});

Given(/^the sign-in code lives (\d+) seconds$/, ({ world }, seconds: string) => {
  expect(world.stack.staging.api, 'the staging API the lifetime is configured on').toBeDefined();
  expect(Number(seconds), 'the lifetime the stack configures').toBe(PREVIEW_CODE_TTL_SECONDS);
});

// ---- Starting (PSI-01, PSI-02, PSI-07, PSI-08) ----------------------------------------------------------------------

When(/^a visitor on "(.+)" starts the Battle\.net sign-in$/, async ({ world, scenario }, origin: string) => {
  const journey = journeyOf(world, scenario.values);
  journey.origin = origin;
  await startSignIn(journey, origin);
});

When(
  /^a visitor starts the Battle\.net sign-in asking to return to "(.*)"$/,
  async ({ world, scenario }, returnTo: string) => {
    await startSignIn(journeyOf(world, scenario.values), returnTo);
  },
);

When(
  /^a visitor starts the Battle\.net sign-in (with no return address|asking to return to the staging site's own address)$/,
  async ({ world, scenario }, how: string) => {
    const journey = journeyOf(world, scenario.values);
    await startSignIn(journey, how === 'with no return address' ? undefined : journey.site);
  },
);

Then(
  "Battle.net receives an authorize request for the staging site's callback, never the preview's",
  async ({ world, scenario }) => {
    const journey = journeyOf(world, scenario.values);
    await authorizeAtBattleNet(journey);
    const request = world.stack.battleNet.lastAuthorize;
    expect(request?.redirectUri, 'the callback').toBe(`${journey.site}/api/v1/auth/bnet/callback`);
    expect(request?.redirectUri ?? '', 'not the preview').not.toContain(PREVIEW_DOMAIN);
  },
);

Then(
  "Battle.net receives an authorize request for the staging site's callback",
  async ({ world, scenario }) => {
    const journey = journeyOf(world, scenario.values);
    await authorizeAtBattleNet(journey);
    expect(world.stack.battleNet.lastAuthorize?.redirectUri, 'the callback').toBe(
      `${journey.site}/api/v1/auth/bnet/callback`,
    );
  },
);

Then('the authorize request has a state and an S256 code challenge', ({ world }) => {
  const request = world.stack.battleNet.lastAuthorize;
  expect(request?.state ?? '', 'a state').toMatch(/^[A-Za-z0-9_-]{16,}$/);
  expect(request?.codeChallengeMethod, 'the challenge method').toBe('S256');
  expect(request?.codeChallenge ?? '', 'an S256 code challenge').toMatch(CODE_SHAPE);
});

Then("the visitor holds a binder cookie for the preview's address", ({ world, scenario }) => {
  const start = journeyOf(world, scenario.values).start;
  const binder = start === undefined ? undefined : setCookieOf(start, BINDER_COOKIE);
  expect(binder, 'the binder cookie').toMatch(new RegExp(`^${BINDER_COOKIE}=[A-Za-z0-9_-]{43};`));
  expect(binder, 'HttpOnly').toMatch(/HttpOnly/);
  expect(binder, 'Secure').toMatch(/Secure/);
  expect(binder, 'SameSite').toMatch(/SameSite=Lax/i);
  expect(binder, 'no Domain, so the cookie belongs to the address that proxied').not.toMatch(/domain=/i);
});

Then('the visitor holds the normal sign-in state cookie and no binder cookie', ({ world, scenario }) => {
  const start = journeyOf(world, scenario.values).start;
  expect(
    start === undefined ? undefined : setCookieOf(start, OAUTH_COOKIE),
    'the state cookie',
  ).toBeDefined();
  expect(
    start === undefined ? undefined : setCookieOf(start, BINDER_COOKIE),
    'no binder cookie',
  ).toBeUndefined();
});

Then(
  /^the sign-in is (sent to Battle\.net|refused with no cookie set)$/,
  ({ world, scenario }, outcome: string) => {
    const journey = journeyOf(world, scenario.values);
    const start = journey.start;
    if (start === undefined) {
      throw new Error('no sign-in was started in this scenario');
    }
    if (outcome === 'sent to Battle.net') {
      expect(start.status, 'the sign-in answer').toBe(302);
      expect(start.headers.get('location') ?? '', 'sent to Battle.net').toContain(
        world.stack.battleNet.baseUrl,
      );
      expect(setCookieOf(start, BINDER_COOKIE), 'a binder cookie').toBeDefined();
    } else {
      expect(start.status, 'the sign-in answer').toBe(400);
      expect(start.headers.getSetCookie(), 'no cookie').toEqual([]);
      expect(start.headers.get('location'), 'no redirect').toBeNull();
    }
  },
);

Then('the sign-in answers 404 and sets no cookie', ({ world, scenario }) => {
  const start = journeyOf(world, scenario.values).start;
  expect(start?.status, 'the sign-in answer').toBe(404);
  expect(start?.headers.getSetCookie(), 'no cookie').toEqual([]);
  expect(start?.headers.get('location'), 'no redirect').toBeNull();
});

// ---- Coming back (PSI-03, PSI-05, PSI-06, PSI-07, PSI-08) ------------------------------------------------------------

Given(
  /^a visitor on "(.+)" has started the Battle\.net sign-in$/,
  async ({ world, scenario }, origin: string) => {
    const journey = journeyOf(world, scenario.values);
    journey.origin = origin;
    expect((await startSignIn(journey, origin)).status, 'the sign-in starts').toBe(302);
  },
);

Given('a visitor has started the Battle.net sign-in on the staging site', async ({ world, scenario }) => {
  const journey = journeyOf(world, scenario.values);
  expect((await startSignIn(journey, undefined)).status, 'the sign-in starts').toBe(302);
});

When('Battle.net sends the visitor back to the staging callback', async ({ world, scenario }) => {
  const journey = journeyOf(world, scenario.values);
  await authorizeAtBattleNet(journey);
  await openCallback(journey);
});

When('Battle.net sends the visitor back with a state that does not match', async ({ world, scenario }) => {
  const journey = journeyOf(world, scenario.values);
  world.stack.battleNet.willAnswer('state-mismatch');
  await authorizeAtBattleNet(journey);
  await openCallback(journey);
});

When(
  'a visitor opens a Battle.net callback whose state names no sign-in the visitor started',
  async ({ world, scenario }) => {
    const journey = journeyOf(world, scenario.values);
    journey.callbackUrl = `${journey.site}/api/v1/auth/bnet/callback?code=any-code&state=${'s'.repeat(43)}`;
    await openCallback(journey);
  },
);

Then(
  "the visitor is redirected to the preview's address with a sign-in code in the fragment",
  ({ world, scenario }) => {
    const journey = journeyOf(world, scenario.values);
    const callback = journey.callback;
    expect(callback?.status, 'the callback answer').toBe(302);
    const code = codeOfLocation(requireOrigin(journey), callback?.headers.get('location') ?? null);
    expect(code ?? '', 'a sign-in code in the fragment').toMatch(CODE_SHAPE);
  },
);

Then('the redirect is not cacheable', ({ world, scenario }) => {
  expect(journeyOf(world, scenario.values).callback?.headers.get('cache-control')).toBe('no-store');
});

Then('the staging address sets no session cookie', ({ world, scenario }) => {
  const callback = journeyOf(world, scenario.values).callback;
  expect(callback?.headers.getSetCookie().filter((value) => value.startsWith(`${SESSION_COOKIE}=`))).toEqual(
    [],
  );
});

Then("no sign-in code is in the redirect's path or query", ({ world, scenario }) => {
  const location = journeyOf(world, scenario.values).callback?.headers.get('location') ?? '';
  const url = new URL(location);
  expect(url.pathname, 'the path').toBe('/');
  expect(url.search, 'the query').toBe('');
});

Then(
  "the visitor is redirected to the preview's address with the sign-in failed marker",
  ({ world, scenario }) => {
    const journey = journeyOf(world, scenario.values);
    expect(journey.callback?.status, 'the callback answer').toBe(302);
    expect(journey.callback?.headers.get('location')).toBe(`${requireOrigin(journey)}/?signin=failed`);
  },
);

Then('the visitor is redirected to the site with the sign-in failed marker', ({ world, scenario }) => {
  const journey = journeyOf(world, scenario.values);
  expect(journey.callback?.status, 'the callback answer').toBe(302);
  expect(journey.callback?.headers.get('location')).toBe(`${journey.site}/?signin=failed`);
});

Then('no sign-in code is created', async ({ world }) => {
  expect((await world.stack.previewSignIns()).codes, 'sign-in codes waiting').toBe(0);
});

Then('the second callback does not create a second sign-in code', async ({ world, scenario }) => {
  const journey = journeyOf(world, scenario.values);
  expect(journey.callbacks, 'two callbacks').toHaveLength(2);
  expect(journey.callbacks[1]?.headers.get('location'), 'the second callback goes to the failure page').toBe(
    `${journey.site}/?signin=failed`,
  );
  expect((await world.stack.previewSignIns()).codes, 'one code waiting').toBe(1);
});

// ---- Exchanging (PSI-04, PSI-05, PSI-06, PSI-07) -----------------------------------------------------------------------

Given(
  /^a visitor on "(.+)" holds a sign-in code from Battle\.net$/,
  async ({ world, scenario }, origin: string) => {
    await holdCode(journeyOf(world, scenario.values), origin);
  },
);

When(
  'the visitor exchanges the code from the same address and the same browser',
  async ({ world, scenario }) => {
    const journey = journeyOf(world, scenario.values);
    await exchangeCode(journey, requireCode(journey), {
      origin: requireOrigin(journey),
      binder: journey.cookies.get(BINDER_COOKIE),
    });
  },
);

When('the visitor exchanges the same code again', async ({ world, scenario }) => {
  const journey = journeyOf(world, scenario.values);
  const last = journey.lastExchange ?? {
    origin: requireOrigin(journey),
    binder: journey.cookies.get(BINDER_COOKIE),
  };
  await exchangeCode(journey, requireCode(journey), last);
});

When(/^the code is exchanged from "(.+)"$/, async ({ world, scenario }, origin: string) => {
  const journey = journeyOf(world, scenario.values);
  await exchangeCode(journey, requireCode(journey), { origin, binder: journey.cookies.get(BINDER_COOKIE) });
});

When('the code is exchanged by a browser without the binder cookie', async ({ world, scenario }) => {
  const journey = journeyOf(world, scenario.values);
  await exchangeCode(journey, requireCode(journey), { origin: requireOrigin(journey), binder: undefined });
});

When('the code is exchanged by a browser with another binder cookie', async ({ world, scenario }) => {
  const journey = journeyOf(world, scenario.values);
  await exchangeCode(journey, requireCode(journey), {
    origin: requireOrigin(journey),
    binder: 'B'.repeat(43),
  });
});

When('the code is exchanged with a request that has no Origin', async ({ world, scenario }) => {
  const journey = journeyOf(world, scenario.values);
  await exchangeCode(journey, requireCode(journey), {
    origin: undefined,
    binder: journey.cookies.get(BINDER_COOKIE),
  });
});

When(/^a visitor on "(.+)" exchanges "(.*)"$/, async ({ world, scenario }, origin: string, code: string) => {
  const journey = journeyOf(world, scenario.values);
  journey.origin = origin;
  await exchangeCode(journey, code, { origin, binder: undefined });
});

When(/^the visitor exchanges "(.*)"$/, async ({ world, scenario }, code: string) => {
  const journey = journeyOf(world, scenario.values);
  await exchangeCode(journey, code, {
    origin: 'https://feat-f3-demo.d2rmatchmaking.pages.dev',
    binder: undefined,
  });
});

Then(/^the exchange answers 200 with the player "(.+)"$/, ({ world, scenario }, name: string) => {
  const exchange = journeyOf(world, scenario.values).exchange;
  expect(exchange?.status, 'the exchange answer').toBe(200);
  expect(exchange?.body, 'the player').toMatchObject({ displayName: name });
});

Then('the answer sets a new HttpOnly, Secure, SameSite=Lax session cookie', ({ world, scenario }) => {
  const exchange = journeyOf(world, scenario.values).exchange;
  const session = exchange === undefined ? undefined : setCookieOf(exchange, SESSION_COOKIE);
  expect(session, 'a session cookie').toMatch(new RegExp(`^${SESSION_COOKIE}=d2rmm_s_`));
  expect(session, 'HttpOnly').toMatch(/HttpOnly/);
  expect(session, 'Secure').toMatch(/Secure/);
  expect(session, 'SameSite').toMatch(/SameSite=Lax/i);
  expect(session, 'no Domain').not.toMatch(/domain=/i);
});

Then('the binder cookie is cleared', ({ world, scenario }) => {
  const exchange = journeyOf(world, scenario.values).exchange;
  expect(
    exchange === undefined ? undefined : setCookieOf(exchange, BINDER_COOKIE),
    'the cleared binder',
  ).toMatch(/Expires=Thu, 01 Jan 1970/i);
});

Then(/^the (?:second )?exchange answers 400 "invalid-code" and opens no session$/, ({ world, scenario }) => {
  const exchange = journeyOf(world, scenario.values).exchange;
  expect(exchange?.status, 'the exchange answer').toBe(400);
  expect(exchange?.body, 'the one answer').toEqual({ error: 'invalid-code' });
  expect(
    exchange === undefined ? undefined : setCookieOf(exchange, SESSION_COOKIE),
    'no session',
  ).toBeUndefined();
});

Then('the code cannot be exchanged afterwards by anyone', async ({ world, scenario }) => {
  const journey = journeyOf(world, scenario.values);
  const afterwards = await exchangeCode(journey, requireCode(journey), {
    origin: requireOrigin(journey),
    binder: journey.cookies.get(BINDER_COOKIE),
  });
  expect(afterwards.status, 'the right origin and binder, after the refusal').toBe(400);
  expect(afterwards.body).toEqual({ error: 'invalid-code' });
});

Then('the exchange answers 404', ({ world, scenario }) => {
  expect(journeyOf(world, scenario.values).exchange?.status, 'the exchange answer').toBe(404);
});

// ---- The preview's page (PSI-04, PSI-05, PSI-08, PSI-09) -----------------------------------------------------------------

/**
 * A browser visitor on a preview address. The address does not exist: the context answers every request to it from the
 * staging site (the site and its `/api` proxy), keeping the preview's own `Origin` and cookies, as Pages would serve a
 * preview that proxies to the staging API. The page therefore runs on an `https` origin of its own.
 */
async function previewVisitor(world: World, origin: string): Promise<Visitor> {
  const visitor = await world.newVisitor();
  const staging = world.site.site;
  // Playwright does not intercept the requests a redirect leads to (a redirect from one address to a routed one goes to the
  // network: ERR_TUNNEL_CONNECTION_FAILED). Every redirect a navigation meets is therefore answered with a page that
  // navigates to the same Location, so each hop is a navigation of its own, and the route serves the preview's address as
  // it would serve any navigation to it. The cookies, the headers and the statuses of the API are untouched: the @api
  // scenarios read the API's own redirects directly.
  const trampoline = (location: string) => ({
    status: 200,
    contentType: 'text/html',
    headers: { 'cache-control': 'no-store' },
    body: `<!doctype html><title>Signing in</title><script>location.replace(${JSON.stringify(location)});</script>`,
  });
  await visitor.context.route('**/*', async (route) => {
    try {
      await serve(route);
    } catch (error) {
      // A page closed while a request was in flight: the scenario is over, nothing is left to answer.
      if (!/disposed|closed|aborted/i.test(String(error))) {
        throw error;
      }
    }
  });
  const serve = async (route: Route): Promise<void> => {
    const request = route.request();
    const onPreview = request.url().startsWith(`${origin}/`);
    if (!onPreview && !request.isNavigationRequest()) {
      await route.continue();
      return;
    }
    const cookies = onPreview ? await visitor.context.cookies(origin) : [];
    const cookie = cookies.map((entry) => `${entry.name}=${entry.value}`).join('; ');
    const response = await route.fetch({
      ...(onPreview ? { url: `${staging}${request.url().slice(origin.length)}` } : {}),
      maxRedirects: 0,
      ...(onPreview
        ? { headers: { ...request.headers(), origin, ...(cookie === '' ? {} : { cookie }) } }
        : {}),
    });
    const location = response.headers()['location'];
    if (
      request.isNavigationRequest() &&
      response.status() >= 300 &&
      response.status() < 400 &&
      location !== undefined
    ) {
      // The cookies of a redirecting answer are the browser's to keep: they are passed on with the page that follows.
      const setCookie = response.headers()['set-cookie'];
      await route.fulfill({
        ...trampoline(location),
        ...(setCookie === undefined
          ? {}
          : { headers: { 'cache-control': 'no-store', 'set-cookie': setCookie } }),
      });
      return;
    }
    await route.fulfill({ response });
  };
  return visitor;
}

async function settle(visitor: Visitor): Promise<void> {
  await expect(visitor.page.getByText(LOADING_TEXT)).toHaveCount(0, { timeout: 15_000 });
}

Given(/^the visitor opens the preview "(.+)"$/, async ({ world, scenario }, origin: string) => {
  const journey = journeyOf(world, scenario.values);
  journey.origin = origin;
  const visitor = await previewVisitor(world, origin);
  await visitor.page.goto(`${origin}/`);
  await settle(visitor);
});

Given(
  /^a visitor holds a sign-in code from Battle\.net on the preview "(.+)"$/,
  async ({ world, scenario }, origin: string) => {
    const journey = journeyOf(world, scenario.values);
    await holdCode(journey, origin);
    const visitor = await previewVisitor(world, origin);
    // The page records, before any script of the site runs, whether the address still carried the code at each request.
    await visitor.page.addInitScript(() => {
      const seen: boolean[] = [];
      Object.defineProperty(window, '__psiAddressAtRequest', { value: seen });
      const original = window.fetch.bind(window);
      window.fetch = (...args: Parameters<typeof fetch>) => {
        seen.push(window.location.href.includes('preview-sign-in'));
        return original(...args);
      };
    });
    await visitor.page.goto(`${origin}/`);
    await settle(visitor);
    // The binder cookie the API set for this browser is the preview's: set it as the page would hold it (`__Host-`
    // cookies cannot carry the Domain attribute that addCookies always sets).
    const binder = journey.cookies.get(BINDER_COOKIE);
    await visitor.page.evaluate(
      ([name, value]: [string, string | undefined]) => {
        document.cookie = `${name}=${value ?? ''}; Path=/; Secure; SameSite=Lax`;
      },
      [BINDER_COOKIE, binder] as [string, string | undefined],
    );
  },
);

When('the preview opens with the code in its address', async ({ world, scenario }) => {
  const journey = journeyOf(world, scenario.values);
  const visitor = world.currentVisitor;
  await visitor.page.goto('about:blank');
  await visitor.page.goto(`${requireOrigin(journey)}/${CODE_FRAGMENT}${requireCode(journey)}`);
  await settle(visitor);
});

When('a visitor opens the site with a sign-in code in its address', async ({ world, scenario }) => {
  const journey = journeyOf(world, scenario.values);
  const visitor = await world.newVisitor();
  journey.origin = undefined;
  await visitor.page.goto(`${world.site.site}/${CODE_FRAGMENT}${'a'.repeat(43)}`);
  await settle(visitor);
});

Then('the address bar has no sign-in code', ({ world }) => {
  expect(world.currentVisitor.page.url(), 'the address').not.toContain('preview-sign-in');
});

Then('the address bar has no sign-in code before the first request of the page', async ({ world }) => {
  const page = world.currentVisitor.page;
  expect(page.url(), 'the address').not.toContain('preview-sign-in');
  const seen = await page.evaluate(
    () => (window as unknown as { __psiAddressAtRequest?: boolean[] }).__psiAddressAtRequest ?? [],
  );
  expect(seen.length, 'the page made requests').toBeGreaterThan(0);
  expect(seen, 'the address carried the code at no request').not.toContain(true);
});

Then('the code is sent to the exchange once', ({ world }) => {
  const exchanges = world.currentVisitor.requests.filter((request) =>
    request.url.endsWith('/api/v1/auth/bnet/preview-exchange'),
  );
  expect(exchanges, 'requests to the exchange').toHaveLength(1);
});

Then('no exchange request is made', ({ world }) => {
  const exchanges = world.currentVisitor.requests.filter((request) =>
    request.url.endsWith('/api/v1/auth/bnet/preview-exchange'),
  );
  expect(exchanges, 'requests to the exchange').toHaveLength(0);
});

Then(
  "the visitor holds an HttpOnly, Secure session cookie for the preview's address",
  async ({ world, scenario }) => {
    const origin = requireOrigin(journeyOf(world, scenario.values));
    const cookie = (await world.currentVisitor.context.cookies(origin)).find(
      (entry) => entry.name === SESSION_COOKIE,
    );
    expect(cookie, `a ${SESSION_COOKIE} cookie for ${origin}`).toBeDefined();
    expect(cookie?.httpOnly, 'HttpOnly').toBe(true);
    expect(cookie?.secure, 'Secure').toBe(true);
  },
);

Then('the request to start the sign-in carries no return address', ({ world }) => {
  const logins = world.currentVisitor.requests.filter((request) =>
    new URL(request.url).pathname.endsWith('/api/v1/auth/bnet/login'),
  );
  expect(logins.length, 'a request to start the sign-in').toBeGreaterThan(0);
  for (const login of logins) {
    expect(new URL(login.url).searchParams.has('return'), `${login.url} carries no return address`).toBe(
      false,
    );
  }
});
