// Steps of trace-roots (TRR-01, TRR-02) on the traced stack of observability-e2e: the site's spans reach the relay when the
// page is hidden or left, and the API's server spans are named by their route. Black box: the browser, HTTP to the traced
// API and the telemetry backend's query API.
import { randomBytes } from 'node:crypto';
import { expect } from '@playwright/test';
import { Then, When } from '../fixtures.ts';
import { readTrace } from '../support/trace-reader.ts';
import { SESSION_COOKIE, type Visitor, type World } from '../support/world.ts';
import { startedBackend } from './observability.steps.ts';

const RELAY_PATH = '/api/v1/telemetry/traces';
/** The longest the relay may take to be handed the spans of a page that was hidden or left (TRR-01). */
const HANDOFF_MS = 1_500;
/** The site's batch delay (packages/telemetry web-sdk): what a hide must not have to wait for. */
const BATCH_MS = 5_000;
const OTHER_ORIGIN = 'https://elsewhere.example';

/** What the page's `fetch` wrapper kept of each post to the relay: when, and the trace ids of the spans in it. */
interface RelayPost {
  readonly t: number;
  readonly ids: readonly string[];
}

interface Hide {
  readonly at: number;
  readonly visitor: Visitor;
}

const POSTS_KEY = 'trr-relay-posts';

function hideOf(values: Map<string, unknown>): Hide {
  const hide = values.get('trr-hide') as Hide | undefined;
  if (hide === undefined) {
    throw new Error('no page was hidden or left in this scenario');
  }
  return hide;
}

/**
 * Opens the profile of the signed-in player, then does what ends the visit before the next batch. A wrapper of `fetch`,
 * installed before any script of the page, keeps in `sessionStorage` each post to the relay (its time and the trace ids in
 * its body): a post made while the page is being left is then read back, which the browser's own request events do not show.
 */
async function visitAndEnd(
  world: World,
  values: Map<string, unknown>,
  name: string,
  end: (visitor: Visitor) => Promise<void>,
): Promise<void> {
  const visitor = world.player(name).visitor;
  if (visitor === undefined) {
    throw new Error(`"${name}" has not signed in on the site in this scenario`);
  }
  await visitor.page.addInitScript(
    ([path, key]: [string, string]) => {
      const original = window.fetch.bind(window);
      window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
        try {
          if (String(input).endsWith(path) && init?.body !== undefined && init.body !== null) {
            const body = init.body;
            const text = typeof body === 'string' ? body : new TextDecoder().decode(body as ArrayBuffer);
            const ids = [...text.matchAll(/"traceId":"([0-9a-f]{32})"/gu)].map((match) => match[1]);
            const kept = JSON.parse(window.sessionStorage.getItem(key) ?? '[]') as unknown[];
            kept.push({ t: Date.now(), ids });
            window.sessionStorage.setItem(key, JSON.stringify(kept));
          }
        } catch {
          // The page is only being observed.
        }
        return original(input, init);
      };
    },
    [RELAY_PATH, POSTS_KEY] as [string, string],
  );
  // The site reads the API's configuration twice at start: once to boot and once for the telemetry's tier. After the second,
  // the telemetry runs and its first span is queued, with the batch's 5 seconds still to wait.
  let configReads = 0;
  const started = new Promise<void>((resolve) => {
    visitor.page.on('response', (response) => {
      if (response.url().endsWith('/api/v1/config')) {
        configReads += 1;
        if (configReads === 2) resolve();
      }
    });
  });
  const opened = Date.now();
  await visitor.page.goto(`${world.site.site}/profile`, { waitUntil: 'domcontentloaded' });
  await started;
  await visitor.page.waitForTimeout(300);
  const at = Date.now();
  // Hidden within the first seconds of the visit, so the batch timer cannot be what sends the spans within the window below.
  expect(at - opened, 'the page started quickly enough for the scenario to prove the flush').toBeLessThan(
    BATCH_MS - HANDOFF_MS - 500,
  );
  await end(visitor);
  values.set('trr-hide', { at, visitor } satisfies Hide);
}

/** The posts to the relay the page made, read back from its session storage (after a leave, from the site's own address). */
async function postsOf(world: World, hide: Hide): Promise<RelayPost[]> {
  const page = hide.visitor.page;
  if (page.url() === 'about:blank') {
    await page.goto(`${world.site.site}/`);
  }
  return page.evaluate(
    (key) => JSON.parse(window.sessionStorage.getItem(key) ?? '[]') as RelayPost[],
    POSTS_KEY,
  );
}

When(
  /^"(.+)" opens the profile and the page is hidden at once$/,
  async ({ world, scenario }, name: string) => {
    await visitAndEnd(world, scenario.values, name, async (visitor) => {
      await visitor.page.evaluate(() => {
        Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
      });
    });
  },
);

When(/^"(.+)" opens the profile and leaves the page at once$/, async ({ world, scenario }, name: string) => {
  await visitAndEnd(world, scenario.values, name, async (visitor) => {
    await visitor.page.goto('about:blank');
  });
});

Then(
  "the telemetry backend holds the site's navigation span of that page within 3 seconds",
  async ({ world, scenario }) => {
    const hide = hideOf(scenario.values);
    const posts = await postsOf(world, hide);
    // The batch's own 5 seconds had not run before the hide, and the hand-off to the relay comes within 1.5 seconds of it (the scenario says 3, with a margin):
    // a post before the hide would mean the scenario proves nothing.
    expect(
      posts.filter((post) => post.t < hide.at),
      'the page posted nothing before it was hidden',
    ).toEqual([]);
    const handedOver = posts.filter((post) => post.t >= hide.at && post.t <= hide.at + HANDOFF_MS);
    expect(
      handedOver.length,
      'the page posts its spans to the relay within 1.5 seconds of being hidden or left',
    ).toBeGreaterThan(0);
    const backend = await startedBackend();
    if (backend === undefined) {
      throw new Error('the telemetry backend is not running');
    }
    // The span reached the backend: one of the traces handed over holds the navigation span.
    const ids = [...new Set(handedOver.flatMap((post) => post.ids))];
    await Promise.any(
      ids.map((id) =>
        readTrace(backend.queryUrl, id, (trace) =>
          trace.spans.some((span) => span.name === 'web.navigation'),
        ),
      ),
    );
  },
);

interface Sent {
  readonly traceId: string;
}

// TRR-02: a client's request to the traced API, with a traceparent of its own so the trace can be read back.
When(
  /^a client sends "(GET|PUT|PATCH|POST|DELETE) (\S+?)(?: (with the session|without a session|from another origin))?" to the traced API$/,
  async ({ world, scenario }, method: string, path: string, how: string | undefined) => {
    const traceId = randomBytes(16).toString('hex');
    const session =
      how === 'without a session' || how === undefined ? undefined : await world.sessionOf('PlayerOne');
    const response = await fetch(`${world.site.api}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        Origin: how === 'from another origin' ? OTHER_ORIGIN : world.site.site,
        traceparent: `00-${traceId}-${randomBytes(8).toString('hex')}-01`,
        ...(session === undefined ? {} : { Cookie: `${SESSION_COOKIE}=${session}` }),
      },
      ...(method === 'GET' ? {} : { body: '{}' }),
      signal: AbortSignal.timeout(10_000),
    });
    world.last = { status: response.status, body: await response.json().catch(() => undefined) };
    scenario.values.set('trr-sent', { traceId } satisfies Sent);
  },
);

async function serverSpan(scenario: { values: Map<string, unknown> }, name: string) {
  const sent = scenario.values.get('trr-sent') as Sent | undefined;
  if (sent === undefined) {
    throw new Error('no request was sent to the traced API in this scenario');
  }
  const backend = await startedBackend();
  if (backend === undefined) {
    throw new Error('the telemetry backend is not running');
  }
  const trace = await readTrace(backend.queryUrl, sent.traceId, (read) =>
    read.spans.some((span) => span.name === name),
  );
  return trace.spans.find((span) => span.name === name);
}

Then(
  /^the telemetry backend holds a server span named "([^"]+)" with the route "([^"]+)"$/,
  async ({ scenario }, name: string, route: string) => {
    const span = await serverSpan(scenario, name);
    expect(span?.attributes['http.route'], 'the route of the span').toBe(route);
    expect(
      JSON.stringify([span?.name, span?.attributes]),
      'no identifier in the name or the route',
    ).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/u);
  },
);

Then(
  /^the telemetry backend holds a server span named "([^"]+)" with no route$/,
  async ({ scenario }, name: string) => {
    const span = await serverSpan(scenario, name);
    expect(span, 'the server span').toBeDefined();
    expect(span?.attributes['http.route'], 'no route on the span').toBeUndefined();
  },
);
