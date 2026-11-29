import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Writable } from 'node:stream';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createMigratedTestDatabase,
  type MigratedTestDatabase,
} from '../../../test/support/migrated-database.ts';
import { FakeClock, FakeScheduler } from '../../shared-kernel/index.ts';
import { buildApp, type AppConfig, type AppDatabase, type BuiltApp } from '../app.ts';
import { NodeRandomSource, RandomUuidGenerator } from '../runtime.ts';

const START = new Date('2026-11-29T12:00:00.000Z');
const SITE_ORIGIN = 'https://staging.d2rmatchmaking.pages.dev';
const PREVIEW = 'https://feat-f3-demo.d2rmatchmaking.pages.dev';
const DOMAIN = 'd2rmatchmaking.pages.dev';
const CLIENT_ID = 'public-client';
const CLIENT_SECRET = 'client-secret-value';
const BASIC = `Basic ${Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString('base64')}`;

let database: MigratedTestDatabase<AppDatabase>;
let fake: { readonly server: Server; readonly base: string };
let clock: FakeClock;
let logged = '';
const apps: BuiltApp[] = [];

const sink = new Writable({
  write(chunk: Buffer, _encoding, callback) {
    logged += chunk.toString('utf8');
    callback();
  },
});

/** A loopback Battle.net: the code `good-code` signs in Alice. */
function startFakeBattleNet(): Promise<{ readonly server: Server; readonly base: string }> {
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      const url = new URL(request.url ?? '/', 'http://127.0.0.1');
      response.setHeader('content-type', 'application/json');
      if (request.method === 'POST' && url.pathname === '/token') {
        const form = new URLSearchParams(Buffer.concat(chunks).toString());
        if (form.get('code') === 'good-code' && request.headers.authorization === BASIC) {
          response.end(JSON.stringify({ access_token: 'token-1' }));
          return;
        }
        response.statusCode = 400;
        response.end(JSON.stringify({ error: 'invalid_grant' }));
        return;
      }
      if (request.method === 'GET' && url.pathname === '/userinfo') {
        response.end(JSON.stringify({ sub: 'sub-alice', battletag: 'Alice#1234' }));
        return;
      }
      response.statusCode = 401;
      response.end('{}');
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address() as AddressInfo;
      resolve({ server, base: `http://127.0.0.1:${address.port}` });
    });
  });
}

async function build(extra: Partial<AppConfig>) {
  const built = await buildApp({
    db: database.db,
    config: {
      stagingEndpoints: false,
      minAgentVersion: '0.0.1',
      siteOrigin: SITE_ORIGIN,
      trustProxyHops: 1,
      bnet: { clientId: CLIENT_ID, clientSecret: CLIENT_SECRET, baseUrl: fake.base },
      ...extra,
    },
    clock,
    scheduler: new FakeScheduler(clock),
    random: new NodeRandomSource(),
    ids: new RandomUuidGenerator(),
    logSink: sink,
  });
  apps.push(built);
  return built;
}

beforeAll(async () => {
  database = await createMigratedTestDatabase<AppDatabase>();
  fake = await startFakeBattleNet();
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => {
    fake.server.close((error) => (error === undefined ? resolve() : reject(error)));
  });
  await database.close();
});

beforeEach(async () => {
  logged = '';
  clock = new FakeClock(START);
  await database.pool.query('delete from identity.preview_sign_ins');
});

afterEach(async () => {
  await Promise.all(apps.splice(0).map((built) => built.app.close()));
});

function cookieValue(headers: Record<string, unknown>, name: string): string {
  const raw = headers['set-cookie'];
  const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? [raw] : [];
  const found = list.find((value) => value.startsWith(`${name}=`));
  return found?.split(';')[0]?.slice(name.length + 1) ?? '';
}

async function signInOnPreview(built: BuiltApp) {
  const login = await built.app.inject({
    method: 'GET',
    url: `/v1/auth/bnet/login?return=${encodeURIComponent(PREVIEW)}`,
  });
  const state = new URL(String(login.headers['location'])).searchParams.get('state') ?? '';
  const binder = cookieValue(login.headers, '__Host-d2rmm_psi');
  const callback = await built.app.inject({
    method: 'GET',
    url: `/v1/auth/bnet/callback?code=good-code&state=${state}`,
  });
  const code = String(callback.headers['location']).split('#preview-sign-in=')[1] ?? '';
  return { login, callback, state, binder, code };
}

describe('preview sign-in through the whole app (PSI-01 to PSI-10)', () => {
  it('signs a preview in on its own address, through the real guards and database', async () => {
    const built = await build({ previewSignIn: { domain: DOMAIN, codeTtlSeconds: 30 } });

    const { callback, binder, code } = await signInOnPreview(built);

    expect(callback.statusCode).toBe(302);
    expect(callback.headers['location']).toBe(`${PREVIEW}/#preview-sign-in=${code}`);
    const exchanged = await built.app.inject({
      method: 'POST',
      url: '/v1/auth/bnet/preview-exchange',
      headers: {
        origin: PREVIEW,
        'content-type': 'application/json',
        cookie: `__Host-d2rmm_psi=${binder}`,
      },
      payload: { code },
    });
    expect(exchanged.statusCode).toBe(200);
    expect(exchanged.json()).toMatchObject({ displayName: 'Alice' });
    const session = cookieValue(exchanged.headers, '__Host-d2rmm_session');
    expect(session).toMatch(/^d2rmm_s_/);
    const me = await built.app.inject({
      method: 'GET',
      url: '/v1/me',
      headers: { cookie: `__Host-d2rmm_session=${session}` },
    });
    expect(me.statusCode).toBe(200);
    const left = await database.pool.query('select count(*)::int as n from identity.preview_sign_ins');
    expect(left.rows[0]?.n).toBe(0);
  });

  it('keeps the code, the state and the binder out of every log line', async () => {
    const built = await build({ previewSignIn: { domain: DOMAIN, codeTtlSeconds: 30 } });

    const { state, binder, code } = await signInOnPreview(built);
    await built.app.inject({
      method: 'POST',
      url: '/v1/auth/bnet/preview-exchange',
      headers: { origin: PREVIEW, 'content-type': 'application/json', cookie: `__Host-d2rmm_psi=${binder}` },
      payload: { code },
    });

    expect(logged).toContain('/v1/auth/bnet/callback');
    // The exchange's own request line is logged, and its body is not: no `code` field, no value (PSI-10).
    expect(logged).toContain('/v1/auth/bnet/preview-exchange');
    expect(logged).not.toMatch(/"code"\s*:/);
    expect(logged).not.toContain('preview-exchange?');
    for (const secret of [code, state, binder, 'good-code', 'preview-sign-in=']) {
      expect(logged).not.toContain(secret);
    }
  });

  it('refuses a code after its lifetime through the database clock of the app', async () => {
    const built = await build({ previewSignIn: { domain: DOMAIN, codeTtlSeconds: 30 } });
    const { binder, code } = await signInOnPreview(built);
    clock.advance(31_000);

    const exchanged = await built.app.inject({
      method: 'POST',
      url: '/v1/auth/bnet/preview-exchange',
      headers: { origin: PREVIEW, 'content-type': 'application/json', cookie: `__Host-d2rmm_psi=${binder}` },
      payload: { code },
    });

    expect(exchanged.statusCode).toBe(400);
    expect(exchanged.json()).toEqual({ error: 'invalid-code' });
  });

  it('limits the starts per client address: the 21st in a minute answers 429 and stores nothing', async () => {
    const built = await build({ previewSignIn: { domain: DOMAIN, codeTtlSeconds: 30 } });
    const url = `/v1/auth/bnet/login?return=${encodeURIComponent(PREVIEW)}`;
    for (let call = 0; call < 20; call += 1) {
      expect((await built.app.inject({ method: 'GET', url })).statusCode).toBe(302);
    }

    const refused = await built.app.inject({ method: 'GET', url });

    expect(refused.statusCode).toBe(429);
    const stored = await database.pool.query('select count(*)::int as n from identity.preview_sign_ins');
    expect(stored.rows[0]?.n).toBe(20);
  });

  it('limits the exchanges per client address: the 21st in a minute answers 429', async () => {
    const built = await build({ previewSignIn: { domain: DOMAIN, codeTtlSeconds: 30 } });
    const exchange = () =>
      built.app.inject({
        method: 'POST',
        url: '/v1/auth/bnet/preview-exchange',
        headers: { origin: PREVIEW, 'content-type': 'application/json' },
        payload: { code: 'z'.repeat(43) },
      });
    for (let call = 0; call < 20; call += 1) {
      expect((await exchange()).statusCode).toBe(400);
    }

    expect((await exchange()).statusCode).toBe(429);
  });
});

describe('the mode off, as in production (PSI-07)', () => {
  it('answers 404 on the preview login and exchange and ignores a preview state on the callback', async () => {
    const built = await build({});

    const login = await built.app.inject({
      method: 'GET',
      url: `/v1/auth/bnet/login?return=${encodeURIComponent(PREVIEW)}`,
    });
    const exchange = await built.app.inject({
      method: 'POST',
      url: '/v1/auth/bnet/preview-exchange',
      headers: { origin: PREVIEW, 'content-type': 'application/json' },
      payload: { code: 'z'.repeat(43) },
    });
    const callback = await built.app.inject({
      method: 'GET',
      url: '/v1/auth/bnet/callback?code=good-code&state=anything',
    });

    expect(login.statusCode).toBe(404);
    expect(login.headers['set-cookie']).toBeUndefined();
    expect(exchange.statusCode).toBe(404);
    expect(callback.headers['location']).toBe(`${SITE_ORIGIN}/?signin=failed`);
    const stored = await database.pool.query('select count(*)::int as n from identity.preview_sign_ins');
    expect(stored.rows[0]?.n).toBe(0);
  });

  it('keeps the normal sign-in working with the mode off', async () => {
    const built = await build({});

    const login = await built.app.inject({ method: 'GET', url: '/v1/auth/bnet/login' });

    expect(login.statusCode).toBe(302);
    expect(cookieValue(login.headers, '__Host-d2rmm_oauth')).not.toBe('');
  });
});
