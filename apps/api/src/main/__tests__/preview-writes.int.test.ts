import { Writable } from 'node:stream';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createMigratedTestDatabase,
  type MigratedTestDatabase,
} from '../../../test/support/migrated-database.ts';
import { FakeClock, FakeScheduler } from '../../shared-kernel/index.ts';
import { buildApp, type AppConfig, type AppDatabase, type BuiltApp } from '../app.ts';
import { NodeRandomSource, RandomUuidGenerator } from '../runtime.ts';

const START = new Date('2026-12-01T12:00:00.000Z');
const SITE = 'https://staging.d2rmatchmaking.pages.dev';
const PREVIEW = 'https://feat-f3-demo.d2rmatchmaking.pages.dev';
const DOMAIN = 'd2rmatchmaking.pages.dev';

let database: MigratedTestDatabase<AppDatabase>;
const apps: BuiltApp[] = [];
let logged = '';
const sink = new Writable({
  write(chunk: Buffer, _encoding, callback) {
    logged += chunk.toString('utf8');
    callback();
  },
});

beforeAll(async () => {
  database = await createMigratedTestDatabase<AppDatabase>();
});

afterAll(async () => {
  await database.close();
});

beforeEach(async () => {
  logged = '';
  await database.pool.query('delete from identity.sessions');
  await database.pool.query('delete from identity.accounts');
});

afterEach(async () => {
  await Promise.all(apps.splice(0).map((built) => built.app.close()));
});

async function build(extra: Partial<AppConfig>) {
  const clock = new FakeClock(START);
  const built = await buildApp({
    db: database.db,
    config: {
      stagingEndpoints: true,
      minAgentVersion: '0.0.1',
      siteOrigin: SITE,
      trustProxyHops: 1,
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

/** A test sign-in from the site's own origin: the cookie `name=value` of the session. */
async function signIn(built: BuiltApp, name: string): Promise<string> {
  const response = await built.app.inject({
    method: 'POST',
    url: '/v1/auth/test-login',
    headers: { origin: SITE, 'content-type': 'application/json' },
    payload: { name },
  });
  const raw = response.headers['set-cookie'];
  const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? [raw] : [];
  return list.find((value) => value.startsWith('__Host-d2rmm_session='))?.split(';')[0] ?? '';
}

function putRegion(
  built: BuiltApp,
  session: string,
  origin: string | undefined,
  contentType = 'application/json',
) {
  return built.app.inject({
    method: 'PUT',
    url: '/v1/me/region',
    headers: {
      'content-type': contentType,
      cookie: session,
      ...(origin === undefined ? {} : { origin }),
    },
    payload: { region: 'europe' },
  });
}

describe('writes from a feature preview through the real guards (PVW-01 to PVW-05)', () => {
  it('accepts a write from a preview and from the site when the mode is on', async () => {
    const built = await build({ previewSignIn: { domain: DOMAIN, codeTtlSeconds: 30 } });
    const session = await signIn(built, 'PlayerOne');

    expect((await putRegion(built, session, PREVIEW)).statusCode).toBe(204);
    expect((await putRegion(built, session, SITE)).statusCode).toBe(204);
    const me = await built.app.inject({ method: 'GET', url: '/v1/me', headers: { cookie: session } });
    expect(me.json()).toMatchObject({ region: 'europe' });
  });

  it.each([
    'https://d2rmatchmaking.pages.dev',
    'https://a.b.d2rmatchmaking.pages.dev',
    'http://feat-f3-demo.d2rmatchmaking.pages.dev',
    'https://feat-f3-demo.d2rmatchmaking.pages.dev:8443',
    'https://evil.example',
  ])('refuses %s, and changes nothing', async (origin) => {
    const built = await build({ previewSignIn: { domain: DOMAIN, codeTtlSeconds: 30 } });
    const session = await signIn(built, 'PlayerOne');

    expect((await putRegion(built, session, origin)).statusCode).toBe(403);
    expect((await putRegion(built, session, undefined)).statusCode).toBe(403);
    const me = await built.app.inject({ method: 'GET', url: '/v1/me', headers: { cookie: session } });
    expect(me.json()).toMatchObject({ region: 'americas' });
  });

  it('still asks a preview for a JSON body and a session', async () => {
    const built = await build({ previewSignIn: { domain: DOMAIN, codeTtlSeconds: 30 } });
    const session = await signIn(built, 'PlayerOne');

    // A body that is not JSON is refused before the handler: 400 where the route validates its body first, 403 elsewhere.
    expect([400, 403]).toContain((await putRegion(built, session, PREVIEW, 'text/plain')).statusCode);
    const me = await built.app.inject({ method: 'GET', url: '/v1/me', headers: { cookie: session } });
    expect(me.json()).toMatchObject({ region: 'americas' });
    expect((await putRegion(built, '', PREVIEW)).statusCode).toBe(401);
  });

  it('refuses a preview when the mode is off, as production does', async () => {
    const built = await build({});
    const session = await signIn(built, 'PlayerTwo');

    expect((await putRegion(built, session, PREVIEW)).statusCode).toBe(403);
    expect((await putRegion(built, session, SITE)).statusCode).toBe(204);
  });
});

describe('the browser telemetry relay from a feature preview (PVW-02, PVW-03, PVW-04)', () => {
  const send = (built: BuiltApp, session: string, origin: string) =>
    built.app.inject({
      method: 'POST',
      url: '/v1/telemetry/traces',
      headers: { 'content-type': 'application/json', cookie: session, origin },
      payload: { resourceSpans: [] },
    });

  it('accepts a batch from a preview and from the site, and refuses the others, when the mode is on', async () => {
    const built = await build({ previewSignIn: { domain: DOMAIN, codeTtlSeconds: 30 } });
    const session = await signIn(built, 'PlayerOne');

    expect((await send(built, session, PREVIEW)).statusCode).toBe(202);
    expect((await send(built, session, SITE)).statusCode).toBe(202);
    expect((await send(built, session, 'https://a.b.d2rmatchmaking.pages.dev')).statusCode).toBe(403);
    expect((await send(built, session, 'https://d2rmatchmaking.pages.dev')).statusCode).toBe(403);
  });

  it('answers a refused batch once: no second answer, no warning in the log', async () => {
    const built = await build({ previewSignIn: { domain: DOMAIN, codeTtlSeconds: 30 } });
    const session = await signIn(built, 'PlayerOne');

    expect((await send(built, session, 'https://evil.example')).statusCode).toBe(403);

    expect(logged).not.toContain('already sent');
    expect(logged).toContain('"reason":"origin-mismatch"');
  });

  it('refuses a preview when the mode is off', async () => {
    const built = await build({});
    const session = await signIn(built, 'PlayerTwo');

    expect((await send(built, session, PREVIEW)).statusCode).toBe(403);
    expect((await send(built, session, SITE)).statusCode).toBe(202);
  });
});
