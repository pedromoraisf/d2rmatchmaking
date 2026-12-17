// The write guards beside a feature preview (preview-writes PVW-01 to PVW-07): the second origin they trust comes from the
// composition root as a function, and every refusal leaves a reason code in the log and on the span, and nothing else.
import { context, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import {
  BasicTracerProvider,
  InMemorySpanExporter,
  SimpleSpanProcessor,
} from '@opentelemetry/sdk-trace-base';
import Fastify, { type FastifyInstance } from 'fastify';
import { Writable } from 'node:stream';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { AgentsPort } from '../../modules/agents/index.ts';
import { parseReturnOrigin, type IdentityPort } from '../../modules/identity/index.ts';
import { err, FakeClock, ok } from '../../shared-kernel/index.ts';
import { createGuards } from './guards.ts';

const SITE = 'https://staging.d2rmatchmaking.pages.dev';
const DOMAIN = 'd2rmatchmaking.pages.dev';
const PREVIEW = 'https://feat-f3-demo.d2rmatchmaking.pages.dev';
const SESSION = '__Host-d2rmm_session=d2rmm_s_good';
const JSON_TYPE = 'application/json';

const exporter = new InMemorySpanExporter();

beforeAll(() => {
  // Without a context manager the span a test starts is never the active span of the request it injects.
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  trace.setGlobalTracerProvider(
    new BasicTracerProvider({ spanProcessors: [new SimpleSpanProcessor(exporter)] }),
  );
});

const agents: AgentsPort = {
  async authenticateAgent(token) {
    return token === 'd2rmm_a_good'
      ? ok({ agentId: 'agent-1', accountId: 'account-1' })
      : err('unauthenticated');
  },
  async accountOfAgent() {
    return null;
  },
  async currentAgentOf() {
    return null;
  },
};

const identity: IdentityPort = {
  async authenticateSession(token) {
    return token === 'd2rmm_s_good'
      ? ok({ accountId: 'account-1', expiresAt: new Date('2026-12-30T10:00:00.000Z') })
      : err('unauthenticated');
  },
};

let logged = '';
const sink = new Writable({
  write(chunk: Buffer, _encoding, callback) {
    logged += chunk.toString('utf8');
    callback();
  },
});

const apps: FastifyInstance[] = [];

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

beforeEach(() => {
  logged = '';
  exporter.reset();
});

/** The guards over two routes: a write behind `requireSameOrigin` and the relay behind `requireAgentOrSite`. */
async function setup(allowsOrigin: ((origin: string) => boolean) | undefined) {
  const guards = createGuards({
    identity,
    agents,
    agentMinVersion: '0.0.1',
    siteOrigin: SITE,
    clock: new FakeClock(new Date('2026-12-01T12:00:00.000Z')),
    allowsOrigin,
  });
  const app = Fastify({ logger: { level: 'info', stream: sink } });
  apps.push(app);
  app.post('/write', { preHandler: [guards.requireSameOrigin, guards.requireSession] }, async () => ({
    ok: true,
  }));
  app.post('/relay', { preHandler: [guards.requireAgentOrSite] }, async () => ({ ok: true }));
  await app.ready();
  return app;
}

function write(app: FastifyInstance, headers: Record<string, string>) {
  return app.inject({ method: 'POST', url: '/write', headers, payload: {} });
}

function relay(app: FastifyInstance, headers: Record<string, string>) {
  return app.inject({ method: 'POST', url: '/relay', headers, payload: {} });
}

/** The rule `main/` builds from the mode's domain (main/preview-origin-rule.ts), written out: platform tests import no main. */
const ON = (origin: string): boolean => parseReturnOrigin(origin, DOMAIN).ok;

const REFUSED_ORIGINS: ReadonlyArray<readonly [string, string | undefined]> = [
  ['the apex', 'https://d2rmatchmaking.pages.dev'],
  ['two labels', 'https://a.b.d2rmatchmaking.pages.dev'],
  ['http', 'http://feat-f3-demo.d2rmatchmaking.pages.dev'],
  ['a port', 'https://feat-f3-demo.d2rmatchmaking.pages.dev:8443'],
  ['a path', 'https://feat-f3-demo.d2rmatchmaking.pages.dev/path'],
  ['a trailing slash', 'https://feat-f3-demo.d2rmatchmaking.pages.dev/'],
  ['user information', 'https://user@feat-f3-demo.d2rmatchmaking.pages.dev'],
  ['a query', 'https://feat-f3-demo.d2rmatchmaking.pages.dev?x=1'],
  ['capitals', 'https://FEAT-F3-DEMO.d2rmatchmaking.pages.dev'],
  ['a trailing dot', 'https://feat-f3-demo.d2rmatchmaking.pages.dev.'],
  ['the domain as a prefix', 'https://d2rmatchmaking.pages.dev.evil.example'],
  ['another domain', 'https://evil.example'],
  ['an empty origin', ''],
  ['no origin', undefined],
];

describe('requireSameOrigin with the preview rule (PVW-01, PVW-03, PVW-04)', () => {
  it.each([
    ['the site', SITE],
    ['a feature preview', PREVIEW],
    ['the phase preview', 'https://phase-preview.d2rmatchmaking.pages.dev'],
  ])('lets a write from %s through', async (_name, origin) => {
    const app = await setup(ON);
    expect((await write(app, { origin, 'content-type': JSON_TYPE, cookie: SESSION })).statusCode).toBe(200);
  });

  it.each(REFUSED_ORIGINS)('refuses %s with 403', async (_name, origin) => {
    const app = await setup(ON);
    const headers: Record<string, string> = { 'content-type': JSON_TYPE, cookie: SESSION };
    if (origin !== undefined) headers['origin'] = origin;
    const response = await write(app, headers);
    expect(response.statusCode).toBe(403);
    expect(response.json()).toEqual({ error: 'forbidden' });
  });

  it('accepts only the site when the mode is off, whatever the origin looks like', async () => {
    const app = await setup(undefined);
    expect((await write(app, { origin: SITE, 'content-type': JSON_TYPE, cookie: SESSION })).statusCode).toBe(
      200,
    );
    expect(
      (await write(app, { origin: PREVIEW, 'content-type': JSON_TYPE, cookie: SESSION })).statusCode,
    ).toBe(403);
  });

  it('still asks for a JSON body and a session from a preview (PVW-05)', async () => {
    const app = await setup(ON);
    expect(
      (await write(app, { origin: PREVIEW, 'content-type': 'text/plain', cookie: SESSION })).statusCode,
    ).toBe(403);
    const noSession = await write(app, { origin: PREVIEW, 'content-type': JSON_TYPE });
    expect(noSession.statusCode).toBe(401);
    expect(noSession.json()).toEqual({ error: 'unauthenticated' });
  });

  it('sends no CORS header to a preview', async () => {
    const app = await setup(ON);
    const response = await write(app, { origin: PREVIEW, 'content-type': JSON_TYPE, cookie: SESSION });
    expect(Object.keys(response.headers).filter((name) => name.startsWith('access-control-'))).toEqual([]);
  });
});

describe('requireAgentOrSite with the preview rule (PVW-02, PVW-03, PVW-04)', () => {
  it.each([
    ['the site', SITE],
    ['a feature preview', PREVIEW],
  ])('lets a session from %s through', async (_name, origin) => {
    const app = await setup(ON);
    expect((await relay(app, { origin, cookie: SESSION })).statusCode).toBe(200);
  });

  it.each(REFUSED_ORIGINS)('refuses a session from %s with 403', async (_name, origin) => {
    const app = await setup(ON);
    const headers: Record<string, string> = { cookie: SESSION };
    if (origin !== undefined) headers['origin'] = origin;
    expect((await relay(app, headers)).statusCode).toBe(403);
  });

  it('refuses a preview when the mode is off', async () => {
    const app = await setup(undefined);
    expect((await relay(app, { origin: PREVIEW, cookie: SESSION })).statusCode).toBe(403);
  });

  it('leaves the bearer path alone: the origin of an agent is not looked at', async () => {
    const app = await setup(ON);
    expect(
      (await relay(app, { authorization: 'Bearer d2rmm_a_good', origin: 'https://evil.example' })).statusCode,
    ).toBe(200);
    expect((await relay(app, { authorization: 'Bearer d2rmm_a_bad', origin: PREVIEW })).statusCode).toBe(401);
  });
});

describe('the reason of a refusal (PVW-06)', () => {
  const reasonsOfSpans = () =>
    exporter
      .getFinishedSpans()
      .map((span) => span.attributes['d2r.guard.reason'])
      .filter((reason) => reason !== undefined);

  async function inSpan<T>(run: () => Promise<T>): Promise<T> {
    return trace.getTracer('test').startActiveSpan('request', async (span) => {
      try {
        return await run();
      } finally {
        span.end();
      }
    });
  }

  it.each([
    [
      'origin-mismatch',
      (app: FastifyInstance) =>
        write(app, { origin: 'https://evil.example', 'content-type': JSON_TYPE, cookie: SESSION }),
    ],
    [
      'not-json',
      (app: FastifyInstance) => write(app, { origin: SITE, 'content-type': 'text/plain', cookie: SESSION }),
    ],
    ['no-credential', (app: FastifyInstance) => write(app, { origin: SITE, 'content-type': JSON_TYPE })],
    [
      'session-unknown',
      (app: FastifyInstance) =>
        write(app, { origin: SITE, 'content-type': JSON_TYPE, cookie: '__Host-d2rmm_session=d2rmm_s_other' }),
    ],
    ['bad-bearer', (app: FastifyInstance) => relay(app, { authorization: 'Basic abc' })],
    ['agent-unknown', (app: FastifyInstance) => relay(app, { authorization: 'Bearer d2rmm_a_other' })],
    [
      'origin-mismatch',
      (app: FastifyInstance) => relay(app, { cookie: SESSION, origin: 'https://evil.example' }),
    ],
    ['no-credential', (app: FastifyInstance) => relay(app, {})],
    [
      'session-unknown',
      (app: FastifyInstance) => relay(app, { cookie: '__Host-d2rmm_session=d2rmm_s_other' }),
    ],
  ])('records %s in the log and on the span', async (reason, send) => {
    const app = await setup(ON);

    const response = await inSpan(() => send(app));

    expect([401, 403]).toContain(response.statusCode);
    expect(reasonsOfSpans()).toContain(reason);
    expect(logged).toContain(`"reason":"${reason}"`);
  });

  it('records throttled when the relay lookup bucket is empty', async () => {
    const app = await setup(ON);
    const answers = [];
    for (let call = 0; call < 12; call += 1) {
      answers.push(await inSpan(() => relay(app, { cookie: SESSION, origin: SITE })));
    }
    expect(answers.some((answer) => answer.statusCode === 429)).toBe(true);
    expect(reasonsOfSpans()).toContain('throttled');
  });

  it('carries no header value, origin, token or cookie in the line or on the span', async () => {
    const app = await setup(ON);
    await inSpan(() =>
      write(app, { origin: 'https://secret-origin.example', 'content-type': JSON_TYPE, cookie: SESSION }),
    );
    await inSpan(() => relay(app, { authorization: 'Bearer d2rmm_a_secret-token' }));

    const everything = `${logged}${JSON.stringify(exporter.getFinishedSpans().map((span) => span.attributes))}`;
    for (const secret of ['secret-origin', 'd2rmm_s_good', 'd2rmm_a_secret-token', 'account-1']) {
      expect(everything).not.toContain(secret);
    }
  });

  it('records nothing for a request that is let through', async () => {
    const app = await setup(ON);
    await inSpan(() => write(app, { origin: PREVIEW, 'content-type': JSON_TYPE, cookie: SESSION }));
    expect(reasonsOfSpans()).toEqual([]);
    expect(logged).not.toContain('guard refused');
  });
});
