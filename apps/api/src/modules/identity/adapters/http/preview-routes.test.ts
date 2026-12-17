import cookie from '@fastify/cookie';
import { trace } from '@opentelemetry/api';
import {
  BasicTracerProvider,
  InMemorySpanExporter,
  SimpleSpanProcessor,
} from '@opentelemetry/sdk-trace-base';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { FakeClock, SequentialIdGenerator } from '../../../../shared-kernel/index.ts';
import { SeededRandomSource } from '../../../../shared-kernel/random-source.ts';
import { createIdentityUseCases } from '../../application/identity-use-cases.ts';
import { FakeBattleNetOAuth } from '../../application/testing/fake-battle-net-oauth.ts';
import { FakeSecretHasher } from '../../application/testing/fake-secret-hasher.ts';
import { InMemoryAccountRepository } from '../../application/testing/in-memory-account-repository.ts';
import { InMemoryPreviewSignInStore } from '../../application/testing/in-memory-preview-sign-in-store.ts';
import { InMemorySessionRepository } from '../../application/testing/in-memory-session-repository.ts';
import {
  identityRoutes,
  OAUTH_COOKIE_NAME,
  PREVIEW_BINDER_COOKIE_NAME,
  SESSION_COOKIE_NAME,
} from './routes.ts';

const START = new Date('2026-11-29T12:00:00.000Z');
const SITE = 'https://staging.d2rmatchmaking.pages.dev';
const DOMAIN = 'd2rmatchmaking.pages.dev';
const PREVIEW = 'https://feat-f3-demo.d2rmatchmaking.pages.dev';
const CALLBACK_URI = `${SITE}/api/v1/auth/bnet/callback`;

const exporter = new InMemorySpanExporter();

beforeAll(() => {
  trace.setGlobalTracerProvider(
    new BasicTracerProvider({ spanProcessors: [new SimpleSpanProcessor(exporter)] }),
  );
});

beforeEach(() => {
  exporter.reset();
});

const apps: FastifyInstance[] = [];

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

interface Options {
  readonly previewOn?: boolean;
  /** The guards answer 429 from this call on (1 = the first call). */
  readonly limitAfter?: number;
}

async function setup({ previewOn = true, limitAfter = Infinity }: Options = {}) {
  const clock = new FakeClock(START);
  const random = new SeededRandomSource(11);
  const store = new InMemoryPreviewSignInStore();
  const sessions = new InMemorySessionRepository();
  const battleNet = new FakeBattleNetOAuth();
  battleNet.willSignIn('sub-alice', 'Alice#1234');
  const useCases = createIdentityUseCases({
    accounts: new InMemoryAccountRepository(),
    sessions,
    hasher: new FakeSecretHasher(),
    clock,
    random,
    ids: new SequentialIdGenerator('account'),
    battleNet,
    previewSignIn: previewOn ? { store, codeTtlSeconds: 30 } : undefined,
  });
  const calls = { start: 0, exchange: 0 };
  const guards = {
    requireSession: async (request: FastifyRequest, reply: FastifyReply) => {
      const token = request.cookies[SESSION_COOKIE_NAME];
      const session = token === undefined ? undefined : await useCases.authenticateSession(token);
      if (session === undefined || !session.ok) {
        return reply.code(401).send({ error: 'unauthenticated' });
      }
      request.accountId = session.value.accountId;
      return undefined;
    },
    requireSameOrigin: async () => undefined,
    limitPreviewStart: async (_request: FastifyRequest, reply: FastifyReply) => {
      calls.start += 1;
      return calls.start >= limitAfter
        ? reply.code(429).header('retry-after', '60').send({ error: 'rate-limited' })
        : undefined;
    },
    limitPreviewExchange: async (_request: FastifyRequest, reply: FastifyReply) => {
      calls.exchange += 1;
      return calls.exchange >= limitAfter
        ? reply.code(429).header('retry-after', '60').send({ error: 'rate-limited' })
        : undefined;
    },
  };
  const app = Fastify();
  apps.push(app);
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  await app.register(cookie);
  identityRoutes(app, {
    useCases,
    guards,
    stagingEndpoints: false,
    bnet: {
      enabled: true,
      oauth: battleNet,
      siteOrigin: SITE,
      previewDomain: previewOn ? DOMAIN : undefined,
    },
    clock,
    random,
  });
  await app.ready();
  return { app, clock, store, sessions, battleNet, calls };
}

type Fixture = Awaited<ReturnType<typeof setup>>;

function setCookieNamed(headers: Record<string, unknown>, name: string): string | undefined {
  const raw = headers['set-cookie'];
  const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? [raw] : [];
  return list.find((value) => value.startsWith(`${name}=`));
}

function valueOf(setCookie: string): string {
  return setCookie.split(';')[0]?.slice(setCookie.indexOf('=') + 1) ?? '';
}

async function login(fixture: Fixture, returnTo: string | undefined) {
  const url =
    returnTo === undefined
      ? '/v1/auth/bnet/login'
      : `/v1/auth/bnet/login?return=${encodeURIComponent(returnTo)}`;
  const response = await fixture.app.inject({ method: 'GET', url });
  const binder = setCookieNamed(response.headers, PREVIEW_BINDER_COOKIE_NAME);
  const location = response.headers['location'];
  const state = typeof location === 'string' ? (new URL(location).searchParams.get('state') ?? '') : '';
  return { response, binder, binderValue: binder === undefined ? '' : valueOf(binder), state };
}

/** A preview sign-in up to the redirect back with a code: returns the code and the binder. */
async function toCode(fixture: Fixture) {
  const started = await login(fixture, PREVIEW);
  const callback = await fixture.app.inject({
    method: 'GET',
    url: `/v1/auth/bnet/callback?code=bnet-code&state=${started.state}`,
  });
  const location = String(callback.headers['location']);
  return { started, callback, location, code: location.split('#preview-sign-in=')[1] ?? '' };
}

function exchange(
  fixture: Fixture,
  body: unknown,
  options: { origin?: string | undefined; binder?: string | undefined } = {},
) {
  const origin = 'origin' in options ? options.origin : PREVIEW;
  const binder = options.binder;
  return fixture.app.inject({
    method: 'POST',
    url: '/v1/auth/bnet/preview-exchange',
    headers: {
      'content-type': 'application/json',
      ...(origin === undefined ? {} : { origin }),
      ...(binder === undefined ? {} : { cookie: `${PREVIEW_BINDER_COOKIE_NAME}=${binder}` }),
    },
    payload: body as object,
  });
}

describe('GET /v1/auth/bnet/login with a return address (PSI-01, PSI-02, PSI-07, PSI-08)', () => {
  it('sends the browser to Battle.net with the staging callback and binds it with a binder cookie on the preview', async () => {
    const fixture = await setup();

    const { response, binder, state } = await login(fixture, PREVIEW);

    expect(response.statusCode).toBe(302);
    expect(response.headers['cache-control']).toBe('no-store');
    const location = new URL(String(response.headers['location']));
    expect(`${location.origin}${location.pathname}`).toBe('https://fake.battle.net/authorize');
    expect(location.searchParams.get('redirect_uri')).toBe(CALLBACK_URI);
    expect(location.searchParams.get('code_challenge_method')).toBe('S256');
    expect(state).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(binder).toMatch(/^__Host-d2rmm_psi=[A-Za-z0-9_-]{43};/);
    expect(binder).toMatch(/HttpOnly/);
    expect(binder).toMatch(/Secure/);
    expect(binder).toMatch(/SameSite=Lax/i);
    expect(binder).toMatch(/Path=\//);
    expect(binder).toMatch(/Max-Age=600/);
    expect(binder).not.toMatch(/domain=/i);
    expect(setCookieNamed(response.headers, OAUTH_COOKIE_NAME)).toBeUndefined();
    expect(fixture.store.attemptCount()).toBe(1);
  });

  it.each([
    'https://evil.example',
    'https://d2rmatchmaking.pages.dev.evil.example',
    'https://a.b.d2rmatchmaking.pages.dev',
    'https://user@feat-f3-demo.d2rmatchmaking.pages.dev',
    'https://feat-f3-demo.d2rmatchmaking.pages.dev:8443',
    'https://feat-f3-demo.d2rmatchmaking.pages.dev/path',
    'https://feat-f3-demo.d2rmatchmaking.pages.dev?x=1',
    'https://feat-f3-demo.d2rmatchmaking.pages.dev.',
    'http://feat-f3-demo.d2rmatchmaking.pages.dev',
    'https://FEAT-F3-DEMO.d2rmatchmaking.pages.dev',
    'https://d2rmatchmaking.pages.dev',
    '',
  ])('refuses %j with 400, no cookie, no redirect and no attempt', async (returnTo) => {
    const fixture = await setup();

    const { response } = await login(fixture, returnTo);

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: 'invalid-return' });
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(response.headers['location']).toBeUndefined();
    expect(fixture.store.attemptCount()).toBe(0);
  });

  it('refuses a return address that is not one text', async () => {
    const fixture = await setup();
    const response = await fixture.app.inject({
      method: 'GET',
      url: `/v1/auth/bnet/login?return=${encodeURIComponent(PREVIEW)}&return=${encodeURIComponent(PREVIEW)}`,
    });
    expect(response.statusCode).toBe(400);
    expect(response.headers['location']).toBeUndefined();
    expect(fixture.store.attemptCount()).toBe(0);
  });

  it('answers 404 with the mode off, sets no cookie and starts nothing', async () => {
    const fixture = await setup({ previewOn: false });

    const { response } = await login(fixture, PREVIEW);

    expect(response.statusCode).toBe(404);
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(response.headers['location']).toBeUndefined();
    expect(fixture.store.attemptCount()).toBe(0);
  });

  it.each([
    ['no return address', undefined],
    ["the site's own address", SITE],
  ])('takes the normal flow for %s, with the mode on or off', async (_name, returnTo) => {
    for (const previewOn of [true, false]) {
      const fixture = await setup({ previewOn });

      const { response, binder } = await login(fixture, returnTo);

      expect(response.statusCode).toBe(302);
      expect(setCookieNamed(response.headers, OAUTH_COOKIE_NAME)).toMatch(/^__Host-d2rmm_oauth=/);
      expect(binder).toBeUndefined();
      expect(fixture.store.attemptCount()).toBe(0);
      expect(fixture.calls.start).toBe(0);
    }
  });

  it('is limited per client address: from the limit on it answers 429 and starts nothing (spec threats)', async () => {
    const fixture = await setup({ limitAfter: 2 });

    expect((await login(fixture, PREVIEW)).response.statusCode).toBe(302);
    const refused = await login(fixture, PREVIEW);

    expect(refused.response.statusCode).toBe(429);
    expect(refused.response.json()).toEqual({ error: 'rate-limited' });
    expect(refused.response.headers['retry-after']).toBe('60');
    expect(refused.response.headers['set-cookie']).toBeUndefined();
    expect(fixture.store.attemptCount()).toBe(1);
  });

  it('does not count a normal sign-in against the preview limit', async () => {
    const fixture = await setup({ limitAfter: 1 });
    expect((await login(fixture, undefined)).response.statusCode).toBe(302);
    expect(fixture.calls.start).toBe(0);
  });
});

describe('GET /v1/auth/bnet/callback of a preview (PSI-03, PSI-05, PSI-06, PSI-08)', () => {
  it('redirects to the preview with the code in the fragment, uncacheable, and opens no session', async () => {
    const fixture = await setup();

    const { callback, location, code } = await toCode(fixture);

    expect(callback.statusCode).toBe(302);
    expect(callback.headers['cache-control']).toBe('no-store');
    expect(location).toBe(`${PREVIEW}/#preview-sign-in=${code}`);
    expect(code).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(new URL(location).search).toBe('');
    expect(new URL(location).pathname).toBe('/');
    expect(setCookieNamed(callback.headers, SESSION_COOKIE_NAME)).toBeUndefined();
    expect(callback.headers['set-cookie']).toBeUndefined();
    expect(fixture.sessions.storedHashes()).toHaveLength(0);
    expect(fixture.battleNet.exchanges[0]).toMatchObject({ code: 'bnet-code', redirectUri: CALLBACK_URI });
  });

  it('returns to the preview as failed, with no code, when Battle.net refuses or fails', async () => {
    for (const failure of ['refused', 'exchange-failed', 'userinfo-failed'] as const) {
      const fixture = await setup();
      const started = await login(fixture, PREVIEW);
      if (failure !== 'refused') fixture.battleNet.willFail(failure);
      const query = failure === 'refused' ? 'error=access_denied' : 'code=c';

      const callback = await fixture.app.inject({
        method: 'GET',
        url: `/v1/auth/bnet/callback?${query}&state=${started.state}`,
      });

      expect(callback.statusCode).toBe(302);
      expect(callback.headers['location']).toBe(`${PREVIEW}/?signin=failed`);
      expect(callback.headers['set-cookie']).toBeUndefined();
      expect(fixture.store.codeCount()).toBe(0);
    }
  });

  it('returns to the preview as failed once the attempt is ten minutes old', async () => {
    const fixture = await setup();
    const started = await login(fixture, PREVIEW);
    fixture.clock.advance(10 * 60 * 1000);

    const callback = await fixture.app.inject({
      method: 'GET',
      url: `/v1/auth/bnet/callback?code=c&state=${started.state}`,
    });

    expect(callback.headers['location']).toBe(`${PREVIEW}/?signin=failed`);
    expect(fixture.store.codeCount()).toBe(0);
  });

  it('opened twice creates one code: the second is the normal failure on the site', async () => {
    const fixture = await setup();
    const started = await login(fixture, PREVIEW);
    const url = `/v1/auth/bnet/callback?code=c&state=${started.state}`;

    await fixture.app.inject({ method: 'GET', url });
    const second = await fixture.app.inject({ method: 'GET', url });

    expect(second.headers['location']).toBe(`${SITE}/?signin=failed`);
    expect(fixture.store.codeCount()).toBe(1);
  });

  it('with the mode off checks only the browser cookie: a preview state is refused on the site', async () => {
    const fixture = await setup({ previewOn: false });

    const callback = await fixture.app.inject({
      method: 'GET',
      url: '/v1/auth/bnet/callback?code=c&state=whatever',
    });

    expect(callback.headers['location']).toBe(`${SITE}/?signin=failed`);
    expect(fixture.store.codeCount()).toBe(0);
  });

  it('with the mode on still checks the cookie of a state that names no preview attempt', async () => {
    const fixture = await setup();
    const normal = await login(fixture, undefined);
    const oauthCookie = setCookieNamed(normal.response.headers, OAUTH_COOKIE_NAME) ?? '';

    const callback = await fixture.app.inject({
      method: 'GET',
      url: `/v1/auth/bnet/callback?code=c&state=${normal.state}`,
      headers: { cookie: `${OAUTH_COOKIE_NAME}=${valueOf(oauthCookie)}` },
    });

    expect(callback.headers['location']).toBe(`${SITE}/`);
    expect(setCookieNamed(callback.headers, SESSION_COOKIE_NAME)).toMatch(/^__Host-d2rmm_session=/);
    expect(fixture.store.codeCount()).toBe(0);
  });

  it('never takes the return address from the callback request', async () => {
    const fixture = await setup();
    const started = await login(fixture, PREVIEW);

    const callback = await fixture.app.inject({
      method: 'GET',
      url: `/v1/auth/bnet/callback?code=c&state=${started.state}&return=https://evil.example`,
    });

    expect(callback.headers['location']).toContain(PREVIEW);
    expect(String(callback.headers['location'])).not.toContain('evil');
  });
});

describe('POST /v1/auth/bnet/preview-exchange (PSI-04, PSI-05, PSI-07)', () => {
  it('opens a new session on the preview with the normal cookie and clears the binder', async () => {
    const fixture = await setup();
    const { started, code } = await toCode(fixture);

    const response = await exchange(fixture, { code }, { binder: started.binderValue });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      accountId: expect.any(String),
      displayName: 'Alice',
      region: 'americas',
    });
    expect(response.headers['cache-control']).toBe('no-store');
    const session = setCookieNamed(response.headers, SESSION_COOKIE_NAME);
    expect(session).toMatch(/^__Host-d2rmm_session=d2rmm_s_[A-Za-z0-9_-]{43};/);
    expect(session).toMatch(/HttpOnly/);
    expect(session).toMatch(/Secure/);
    expect(session).toMatch(/SameSite=Lax/i);
    expect(session).toMatch(/Path=\//);
    expect(session).toMatch(/Max-Age=604800/);
    expect(session).not.toMatch(/domain=/i);
    expect(setCookieNamed(response.headers, PREVIEW_BINDER_COOKIE_NAME)).toMatch(/Expires=Thu, 01 Jan 1970/);

    const me = await fixture.app.inject({
      method: 'GET',
      url: '/v1/me',
      headers: { cookie: (session ?? '').split(';')[0] ?? '' },
    });
    expect(me.statusCode).toBe(200);
  });

  it('ignores a session cookie the request carries and opens a new one', async () => {
    const fixture = await setup();
    const { started, code } = await toCode(fixture);

    const response = await fixture.app.inject({
      method: 'POST',
      url: '/v1/auth/bnet/preview-exchange',
      headers: {
        'content-type': 'application/json',
        origin: PREVIEW,
        cookie: `${PREVIEW_BINDER_COOKIE_NAME}=${started.binderValue}; ${SESSION_COOKIE_NAME}=d2rmm_s_${'a'.repeat(43)}`,
      },
      payload: { code },
    });

    const session = setCookieNamed(response.headers, SESSION_COOKIE_NAME) ?? '';
    expect(session).not.toContain('a'.repeat(43));
    expect(fixture.sessions.storedHashes()).toHaveLength(1);
  });

  it.each([
    ['another origin', (b: string) => ({ origin: 'https://other.d2rmatchmaking.pages.dev', binder: b })],
    ['no origin', (b: string) => ({ origin: undefined, binder: b })],
    ['the site origin', (b: string) => ({ origin: SITE, binder: b })],
    ['no binder', () => ({ origin: PREVIEW, binder: undefined })],
    ['another binder', () => ({ origin: PREVIEW, binder: 'B'.repeat(43) })],
  ])('refuses %s with the one answer and opens no session', async (_name, make) => {
    const fixture = await setup();
    const { started, code } = await toCode(fixture);

    const response = await exchange(fixture, { code }, make(started.binderValue));

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: 'invalid-code' });
    expect(setCookieNamed(response.headers, SESSION_COOKIE_NAME)).toBeUndefined();
    expect(fixture.sessions.storedHashes()).toHaveLength(0);
    const again = await exchange(fixture, { code }, { binder: started.binderValue });
    expect(again.statusCode).toBe(400);
  });

  it.each([
    ['unknown', 'z'.repeat(43)],
    ['empty', ''],
    ['malformed', 'a b'],
    ['too long', 'x'.repeat(128)],
  ])('answers the same 400 for a code that is %s', async (_name, code) => {
    const fixture = await setup();
    const { started } = await toCode(fixture);

    const response = await exchange(fixture, { code }, { binder: started.binderValue });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: 'invalid-code' });
  });

  it('refuses a code after its lifetime, and a second use of a good code', async () => {
    const fixture = await setup();
    const late = await toCode(fixture);
    fixture.clock.advance(30_000);
    expect(
      (await exchange(fixture, { code: late.code }, { binder: late.started.binderValue })).statusCode,
    ).toBe(400);

    const once = await toCode(fixture);
    expect(
      (await exchange(fixture, { code: once.code }, { binder: once.started.binderValue })).statusCode,
    ).toBe(200);
    expect(
      (await exchange(fixture, { code: once.code }, { binder: once.started.binderValue })).statusCode,
    ).toBe(400);
  });

  it('answers 404 with the mode off', async () => {
    const fixture = await setup({ previewOn: false });

    const response = await exchange(fixture, { code: 'any-code-at-all' });

    expect(response.statusCode).toBe(404);
    expect(response.headers['set-cookie']).toBeUndefined();
  });

  it('is limited per client address: from the limit on it answers 429 and spends no code', async () => {
    const fixture = await setup({ limitAfter: 2 });
    const { started, code } = await toCode(fixture);
    await exchange(fixture, { code: 'z'.repeat(43) }, { binder: started.binderValue });

    const refused = await exchange(fixture, { code }, { binder: started.binderValue });

    expect(refused.statusCode).toBe(429);
    expect(refused.json()).toEqual({ error: 'rate-limited' });
    expect(refused.headers['retry-after']).toBe('60');
    expect(fixture.store.codeCount()).toBe(1);
  });
});

describe('preview sign-in spans (PSI-10, PSI-11)', () => {
  it('record mode and outcome only, and never a code, state, binder or return address', async () => {
    const fixture = await setup();
    const { started, code } = await toCode(fixture);
    await exchange(fixture, { code }, { binder: started.binderValue });
    await exchange(fixture, { code }, { binder: started.binderValue });

    const spans = exporter.getFinishedSpans().filter((span) => span.name.startsWith('identity.'));
    const names = spans.map((span) => span.name);
    expect(names).toEqual(
      expect.arrayContaining(['identity.bnet-login', 'identity.bnet-callback', 'identity.preview-exchange']),
    );
    const route = spans.filter((span) =>
      ['identity.bnet-login', 'identity.bnet-callback'].includes(span.name),
    );
    for (const span of route) {
      expect(Object.keys(span.attributes).sort()).toEqual(['mode', 'outcome']);
      expect(span.attributes['mode']).toBe('preview');
    }
    const outcomes = spans
      .filter((span) => span.name === 'identity.preview-exchange')
      .map((span) => span.attributes['outcome']);
    expect(outcomes).toEqual(['ok', 'unknown-code']);
    const all = JSON.stringify(spans.map((span) => [span.attributes, span.events]));
    for (const secret of [code, started.state, started.binderValue, PREVIEW, 'feat-f3-demo', 'bnet-code']) {
      expect(all).not.toContain(secret);
    }
  });

  it('records the outcome of a refused return address and of the mode off', async () => {
    const bad = await setup();
    await login(bad, 'https://evil.example');
    const off = await setup({ previewOn: false });
    await login(off, PREVIEW);
    await exchange(off, { code: 'x' });

    const outcomes = exporter
      .getFinishedSpans()
      .filter((span) => span.name === 'identity.bnet-login' || span.name === 'identity.preview-exchange')
      .map((span) => `${span.name}:${String(span.attributes['outcome'])}`);
    expect(outcomes).toEqual([
      'identity.bnet-login:invalid-return',
      'identity.bnet-login:not-configured',
      'identity.preview-exchange:not-configured',
    ]);
  });
});
