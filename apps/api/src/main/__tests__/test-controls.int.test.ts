// The redelivery test control (AD-062) in process: the recording handler sits on the same bus the control publishes on,
// so the real `onMatchFormed` consumer and the test both see every delivery. Child processes cannot be observed this way.
import { digestOf } from '../../modules/agents/adapters/file/agent-config-file.ts';
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import { Kysely, PostgresDialect, sql, type KyselyPlugin } from 'kysely';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, inject, it } from 'vitest';
import {
  createMigratedTestDatabase,
  type MigratedTestDatabase,
} from '../../../test/support/migrated-database.ts';
import { migrateToLatest } from '../../platform/postgres/migrator.ts';
import { buildApp, type AppDatabase, type BuiltApp } from '../app.ts';
import { ClockScheduler, NodeRandomSource, RandomUuidGenerator } from '../runtime.ts';
import {
  ControllableClock,
  QUIET_WAIT_MS,
  registerTestControls,
  TEST_CONTROL_HEADER,
} from '../test-controls.ts';

const START = new Date('2026-10-31T12:00:00.000Z');
const SITE_ORIGIN = 'https://site.example';
const SECRET = `secret-${randomBytes(12).toString('hex')}`;
const REDELIVER = '/__test/redeliver-match-formed';

let migrated: MigratedTestDatabase<AppDatabase>;
const closers: (() => Promise<void>)[] = [];

beforeAll(async () => {
  migrated = await createMigratedTestDatabase<AppDatabase>();
});

afterEach(async () => {
  while (closers.length > 0) {
    await closers.pop()?.();
  }
});

afterAll(async () => {
  await migrated.close();
});

/** A fresh database named `acc_w<n>` on the run's container, migrated: what the acceptance stack creates per worker. */
async function openAcceptanceDatabase(): Promise<{ db: Kysely<AppDatabase>; name: string }> {
  const name = `acc_w${randomInt(1_000_000_000)}`;
  const admin = new pg.Client({ connectionString: inject('postgresAdminUrl') });
  await admin.connect();
  try {
    await admin.query(`create database "${name}"`);
  } finally {
    await admin.end();
  }
  const url = new URL(migrated.url);
  url.pathname = `/${name}`;
  const db = new Kysely<AppDatabase>({
    dialect: new PostgresDialect({ pool: new pg.Pool({ connectionString: url.toString() }) }),
  });
  closers.push(() => db.destroy());
  await migrateToLatest(db);
  return { db, name };
}

/** The app as `buildApp` makes it. `controls` registers the test controls the way `local.ts` does. */
async function startApp(
  db: Kysely<AppDatabase>,
  controls?: {
    readonly name: string;
    readonly host: string;
    /** Replaces the room list's pause and resume the reset calls (a test that watches or holds them). */
    readonly roomList?: BuiltApp['roomList'];
    /** The database the controls reset through, when a test needs to see or hold the reset's own statements. */
    readonly controlDb?: Kysely<AppDatabase>;
  },
): Promise<BuiltApp> {
  const silentSink = new Writable({
    write(_chunk, _encoding, callback) {
      callback();
    },
  });
  const clock = new ControllableClock(START);
  const built = await buildApp({
    db,
    config: { stagingEndpoints: true, minAgentVersion: '0.0.1', siteOrigin: SITE_ORIGIN, trustProxyHops: 1 },
    clock,
    scheduler: new ClockScheduler(clock),
    random: new NodeRandomSource(),
    ids: new RandomUuidGenerator(),
    logSink: silentSink,
  });
  if (controls !== undefined) {
    registerTestControls(built.app, {
      db: controls.controlDb ?? db,
      clock,
      secret: SECRET,
      database: controls,
      stores: built.stores,
      hub: built.hub,
      relay: built.relay,
      background: built.background,
      roomList: controls.roomList ?? built.roomList,
      siteClosedTimers: built.siteClosedTimers,
      bus: built.bus,
    });
  }
  closers.push(() => built.app.close());
  return built;
}

/** A player name no other test uses: the database of a test is shared by the tests of its file. */
function uniquePlayerName(): string {
  return `p${randomUUID().replaceAll('-', '').slice(0, 14)}`;
}

/** Signs a test player in on the site and returns the session cookie. */
async function sessionFor(app: BuiltApp): Promise<string> {
  const response = await app.app.inject({
    method: 'POST',
    url: '/v1/auth/test-login',
    headers: { origin: SITE_ORIGIN, 'content-type': 'application/json' },
    payload: { name: uniquePlayerName() },
  });
  expect(response.statusCode).toBe(200);
  const header = response.headers['set-cookie'];
  const setCookie = Array.isArray(header) ? (header[0] ?? '') : String(header ?? '');
  return setCookie.split(';')[0] ?? '';
}

/** The site's test match: 202 with the match id, then the relay has published it and the consumers have run. */
async function formMatch(app: BuiltApp, cookie: string): Promise<string> {
  const response = await app.app.inject({
    method: 'POST',
    url: '/v1/staging/match-formed',
    headers: { origin: SITE_ORIGIN, 'content-type': 'application/json', cookie },
    payload: {},
  });
  expect(response.statusCode).toBe(202);
  await app.relay.settled();
  return (JSON.parse(response.body) as { matchId: string }).matchId;
}

/** Records the outbox id of every durable event the bus delivers with the given type, in delivery order. */
function recordDurable(app: BuiltApp, type: 'MatchFormed'): bigint[] {
  const delivered: bigint[] = [];
  app.bus.subscribe(type, (event) => {
    if (event.kind === 'durable') {
      delivered.push(event.id);
    }
  });
  return delivered;
}

/** The redelivery control, called with the given header value (or none). */
function redeliver(app: BuiltApp, secret?: string) {
  return app.app.inject({
    method: 'POST',
    url: REDELIVER,
    headers: secret === undefined ? {} : { [TEST_CONTROL_HEADER]: secret },
  });
}

/** The outbox ids of the MatchFormed rows of a database, oldest first. */
async function matchFormedIds(db: Kysely<AppDatabase>): Promise<string[]> {
  const rows = await db
    .selectFrom('platform.outbox')
    .select('id')
    .where('event_type', '=', 'MatchFormed')
    .orderBy('id')
    .execute();
  return rows.map((row) => row.id);
}

/** How many rooms of the database a match has. */
async function roomsOfMatch(db: Kysely<AppDatabase>, matchId: string): Promise<number> {
  const rows = await db.selectFrom('lobby.rooms').select('id').where('match_id', '=', matchId).execute();
  return rows.length;
}

describe('the match-formed redelivery control (AD-062)', () => {
  it('redelivers the newest match with its original outbox id, and the consumer makes no second room', async () => {
    const { db, name } = await openAcceptanceDatabase();
    const app = await startApp(db, { name, host: '127.0.0.1' });
    const delivered = recordDurable(app, 'MatchFormed');
    const matchId = await formMatch(app, await sessionFor(app));
    const [outboxId] = await matchFormedIds(db);
    expect(outboxId).toBeDefined();
    expect(delivered).toStrictEqual([BigInt(outboxId ?? '')]);

    const response = await redeliver(app, SECRET);

    expect(response.statusCode).toBe(204);
    // The control awaits the bus, so both deliveries are recorded when it answers.
    expect(delivered).toStrictEqual([BigInt(outboxId ?? ''), BigInt(outboxId ?? '')]);
    expect(await roomsOfMatch(db, matchId)).toBe(1);
  });

  it('answers 404 no-match and publishes nothing when no MatchFormed exists', async () => {
    const { db, name } = await openAcceptanceDatabase();
    const app = await startApp(db, { name, host: 'localhost' });
    const delivered = recordDurable(app, 'MatchFormed');

    const response = await redeliver(app, SECRET);

    expect(response.statusCode).toBe(404);
    expect(JSON.parse(response.body)).toStrictEqual({ error: 'no-match' });
    expect(delivered).toStrictEqual([]);
  });

  it('answers 403 without the secret or with a wrong one, and publishes nothing', async () => {
    const { db, name } = await openAcceptanceDatabase();
    const app = await startApp(db, { name, host: '127.0.0.1' });
    const delivered = recordDurable(app, 'MatchFormed');
    await formMatch(app, await sessionFor(app));
    expect(delivered).toHaveLength(1);

    const missing = await redeliver(app);
    const wrong = await redeliver(app, `${SECRET}x`);

    expect(missing.statusCode).toBe(403);
    expect(JSON.parse(missing.body)).toStrictEqual({ error: 'forbidden' });
    expect(wrong.statusCode).toBe(403);
    expect(delivered).toHaveLength(1);
  });

  it('answers 403 against a database not named acc_w<n>, and publishes nothing', async () => {
    // The shared migrated database: a real match exists, so only the database guard can refuse the redelivery.
    const app = await startApp(migrated.db, { name: migrated.name, host: '127.0.0.1' });
    const delivered = recordDurable(app, 'MatchFormed');
    await formMatch(app, await sessionFor(app));
    expect(delivered).toHaveLength(1);

    const response = await redeliver(app, SECRET);

    expect(response.statusCode).toBe(403);
    expect(JSON.parse(response.body)).toStrictEqual({ error: 'forbidden' });
    expect(delivered).toHaveLength(1);
  });

  it('the app built the way render.ts builds it has no redelivery route', async () => {
    const app = await startApp(migrated.db);

    const response = await redeliver(app, SECRET);

    expect(response.statusCode).toBe(404);
  });
});

describe('the site-streams controls (queues QUE-05)', () => {
  /** The account of a session, read the way the site reads it. */
  async function accountOf(app: BuiltApp, cookie: string): Promise<string> {
    const me = await app.app.inject({ method: 'GET', url: '/v1/me', headers: { cookie } });
    return (me.json() as { accountId: string }).accountId;
  }

  /** The count control, with the given secret (or none). */
  function countOf(app: BuiltApp, accountId: string, secret?: string) {
    return app.app.inject({
      method: 'GET',
      url: `/__test/site-streams/${accountId}`,
      headers: secret === undefined ? {} : { [TEST_CONTROL_HEADER]: secret },
    });
  }

  it('counts the open site streams, closes them as a dropped connection would, and the client sees the end', async () => {
    const { db, name } = await openAcceptanceDatabase();
    const app = await startApp(db, { name, host: '127.0.0.1' });
    const baseUrl = await app.app.listen({ host: '127.0.0.1', port: 0 });
    const cookie = await sessionFor(app);
    const accountId = await accountOf(app, cookie);
    const stream = await fetch(`${baseUrl}/v1/stream`, { headers: { cookie } });
    expect(stream.status).toBe(200);

    const before = await countOf(app, accountId, SECRET);
    expect(JSON.parse(before.body)).toStrictEqual({ open: 1 });

    const closed = await app.app.inject({
      method: 'POST',
      url: `/__test/site-streams/${accountId}/close`,
      headers: { [TEST_CONTROL_HEADER]: SECRET },
    });
    expect(closed.statusCode).toBe(200);
    expect(JSON.parse(closed.body)).toStrictEqual({ closed: 1 });
    // The response ends on the client, which is what a closed stream looks like from the site.
    await stream.text();

    expect(JSON.parse((await countOf(app, accountId, SECRET)).body)).toStrictEqual({ open: 0 });
    expect(app.hub.hasSiteStream(accountId)).toBe(false);
  });

  it('answers 403 to the count and the close without the secret or with a wrong one', async () => {
    const { db, name } = await openAcceptanceDatabase();
    const app = await startApp(db, { name, host: '127.0.0.1' });
    const accountId = 'some-account';

    const count = await countOf(app, accountId);
    const countWrong = await countOf(app, accountId, `${SECRET}x`);
    const close = await app.app.inject({ method: 'POST', url: `/__test/site-streams/${accountId}/close` });
    const closeWrong = await app.app.inject({
      method: 'POST',
      url: `/__test/site-streams/${accountId}/close`,
      headers: { [TEST_CONTROL_HEADER]: `${SECRET}x` },
    });

    for (const answer of [count, countWrong, close, closeWrong]) {
      expect(answer.statusCode).toBe(403);
      expect(JSON.parse(answer.body)).toStrictEqual({ error: 'forbidden' });
    }
  });

  it('the app built the way render.ts builds it has no site-streams routes', async () => {
    const app = await startApp(migrated.db);

    const count = await countOf(app, 'some-account', SECRET);
    const close = await app.app.inject({
      method: 'POST',
      url: '/__test/site-streams/some-account/close',
      headers: { [TEST_CONTROL_HEADER]: SECRET },
    });

    expect(count.statusCode).toBe(404);
    expect(close.statusCode).toBe(404);
  });
});

describe('the agent-config control (remote-config RCF-05, RCF-06)', () => {
  const CONFIG_CONTROL = '/__test/agent-config';
  const AGENT_VERSION = '1.0.0';

  /** The control, called with the given header value (or none). */
  function put(app: BuiltApp, payload: object, secret?: string) {
    return app.app.inject({
      method: 'PUT',
      url: CONFIG_CONTROL,
      headers: {
        'content-type': 'application/json',
        ...(secret === undefined ? {} : { [TEST_CONTROL_HEADER]: secret }),
      },
      payload,
    });
  }

  /** What the agent route serves now, asked with an agent token. */
  function served(app: BuiltApp, token: string) {
    return app.app.inject({
      method: 'GET',
      url: '/v1/agents/config',
      headers: { authorization: `Bearer ${token}`, 'x-agent-version': AGENT_VERSION },
    });
  }

  /** A paired agent's token, the way the agent gets it. */
  async function pairedToken(app: BuiltApp): Promise<string> {
    const cookie = await sessionFor(app);
    const headers = { 'x-agent-version': AGENT_VERSION };
    const issued = JSON.parse(
      (await app.app.inject({ method: 'POST', url: '/v1/agents/pairing-codes', headers })).body,
    ) as { code: string; claimSecret: string };
    const claim = () =>
      app.app.inject({
        method: 'POST',
        url: '/v1/agents/pairing-codes/claim',
        headers: { ...headers, 'content-type': 'application/json' },
        payload: { claimSecret: issued.claimSecret },
      });
    await claim();
    const paired = await app.app.inject({
      method: 'POST',
      url: '/v1/agents/pair',
      headers: { origin: SITE_ORIGIN, 'content-type': 'application/json', cookie },
      payload: { code: issued.code },
    });
    expect(paired.statusCode).toBe(200);
    return (JSON.parse((await claim()).body) as { token: string }).token;
  }

  it('serves a raw body the committed file could not hold, then none, then the committed one after reset', async () => {
    const { db, name } = await openAcceptanceDatabase();
    const app = await startApp(db, { name, host: 'localhost' });
    const token = await pairedToken(app);
    const committed = (await served(app, token)).body;

    const outOfRange = '{"version":7,"cadence":{"probeEvery":100000}}';
    expect((await put(app, { version: 7, body: outOfRange }, SECRET)).statusCode).toBe(204);
    const raw = await served(app, token);
    expect(raw.statusCode).toBe(200);
    expect(raw.body).toBe(outOfRange);
    expect(raw.headers['etag']).toBe(`"agent-config-v7-${digestOf(outOfRange)}"`);

    expect((await put(app, { version: 8, body: 'not json' }, SECRET)).statusCode).toBe(204);
    expect((await served(app, token)).body).toBe('not json');

    expect((await put(app, { body: null }, SECRET)).statusCode).toBe(204);
    expect((await served(app, token)).statusCode).toBe(404);

    const reset = await app.app.inject({
      method: 'POST',
      url: '/__test/reset',
      headers: { [TEST_CONTROL_HEADER]: SECRET },
    });
    expect(reset.statusCode).toBe(204);
    expect((await served(app, await pairedToken(app))).body).toBe(committed);
  });

  it('answers 403 without the secret or with a wrong one, and changes nothing', async () => {
    const { db, name } = await openAcceptanceDatabase();
    const app = await startApp(db, { name, host: 'localhost' });
    const token = await pairedToken(app);
    const before = (await served(app, token)).body;

    expect((await put(app, { body: null })).statusCode).toBe(403);
    expect((await put(app, { body: null }, 'wrong')).statusCode).toBe(403);

    expect((await served(app, token)).body).toBe(before);
  });

  it('refuses a body that is not text or null, and a version that is not a whole number', async () => {
    const { db, name } = await openAcceptanceDatabase();
    const app = await startApp(db, { name, host: 'localhost' });

    expect((await put(app, { body: 5 }, SECRET)).statusCode).toBe(400);
    expect((await put(app, { version: 1.5, body: '{}' }, SECRET)).statusCode).toBe(400);
    expect((await put(app, { version: 0, body: '{}' }, SECRET)).statusCode).toBe(400);
  });

  it('the app built the way render.ts builds it has no agent-config control', async () => {
    const app = await startApp(migrated.db);

    expect((await put(app, { body: null }, SECRET)).statusCode).toBe(404);
  });

  // room-list (acceptance): the seed and change controls of rooms.
  const roomsPost = (app: BuiltApp, url: string, body: unknown, secret: string | undefined) =>
    app.app.inject({
      method: 'POST',
      url,
      headers: {
        'content-type': 'application/json',
        ...(secret === undefined ? {} : { [TEST_CONTROL_HEADER]: secret }),
      },
      payload: body as object,
    });

  it('seeds a room with a free slot that the room list shows, and changes it', async () => {
    const { db, name } = await openAcceptanceDatabase();
    const app = await startApp(db, { name, host: 'localhost' });
    const cookie = await sessionFor(app);

    const made = await roomsPost(
      app,
      '/__test/rooms',
      { activity: 'cows', difficulty: 'nightmare', ladder: 'hc-ladder', era: 'rotw', members: 3 },
      SECRET,
    );
    expect(made.statusCode).toBe(201);
    const { roomId, gameName } = made.json() as { roomId: string; gameName: string };
    expect(gameName).toMatch(/^mmcowsm-\d+$/);
    const read = () => app.app.inject({ method: 'GET', url: '/v1/rooms', headers: { cookie } });
    expect(((await read()).json() as { rooms: Record<string, unknown>[] }).rooms).toMatchObject([
      {
        id: roomId,
        activity: 'cows',
        difficulty: 'nightmare',
        ladder: 'ladder',
        core: 'hardcore',
        era: 'rotw',
        members: 3,
        capacity: 8,
      },
    ]);

    expect((await roomsPost(app, `/__test/rooms/${roomId}`, { members: 5 }, SECRET)).statusCode).toBe(204);
    expect(((await read()).json() as { rooms: { members: number }[] }).rooms[0]?.members).toBe(5);
    expect((await roomsPost(app, `/__test/rooms/${roomId}`, { members: 2 }, SECRET)).statusCode).toBe(204);
    expect(((await read()).json() as { rooms: { members: number }[] }).rooms[0]?.members).toBe(2);
    expect((await roomsPost(app, `/__test/rooms/${roomId}`, { stage: 'closed' }, SECRET)).statusCode).toBe(
      204,
    );
    expect(((await read()).json() as { rooms: unknown[] }).rooms).toEqual([]);
    expect(
      (await roomsPost(app, `/__test/rooms/${randomUUID()}`, { stage: 'closed' }, SECRET)).statusCode,
    ).toBe(404);
  });

  it('seeds a legacy room that the list never shows', async () => {
    const { db, name } = await openAcceptanceDatabase();
    const app = await startApp(db, { name, host: 'localhost' });
    const cookie = await sessionFor(app);

    await roomsPost(app, '/__test/rooms', { members: 3, legacy: true }, SECRET);

    expect(
      (
        (await app.app.inject({ method: 'GET', url: '/v1/rooms', headers: { cookie } })).json() as {
          rooms: unknown[];
        }
      ).rooms,
    ).toEqual([]);
  });

  it('refuses the room controls without the secret and outside an acceptance database', async () => {
    const acceptance = await openAcceptanceDatabase();
    const guarded = await startApp(acceptance.db, { name: acceptance.name, host: 'localhost' });
    expect((await roomsPost(guarded, '/__test/rooms', { members: 3 }, undefined)).statusCode).toBe(403);
    expect((await roomsPost(guarded, '/__test/rooms', { members: 3 }, 'wrong')).statusCode).toBe(403);

    const elsewhere = await startApp(migrated.db, { name: 'production', host: 'localhost' });
    expect((await roomsPost(elsewhere, '/__test/rooms', { members: 3 }, SECRET)).statusCode).toBe(403);
  });

  it('the app built the way render.ts builds it has no room controls', async () => {
    const app = await startApp(migrated.db);

    expect((await roomsPost(app, '/__test/rooms', { members: 3 }, SECRET)).statusCode).toBe(404);
    expect(
      (await roomsPost(app, `/__test/rooms/${randomUUID()}`, { stage: 'closed' }, SECRET)).statusCode,
    ).toBe(404);
  });
});

describe('the reset and the room list projector (40P01)', () => {
  it('truncates only once the room list reads have stopped, and lets them read again after', async () => {
    const { db, name } = await openAcceptanceDatabase();
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const calls: string[] = [];
    const real: { projector?: BuiltApp['roomList'] } = {};
    const app = await startApp(db, {
      name,
      host: 'localhost',
      roomList: {
        async pause() {
          calls.push('pause');
          await real.projector?.pause();
          await held;
        },
        resume() {
          calls.push('resume');
          real.projector?.resume();
        },
      },
    });
    real.projector = app.roomList;
    const made = await app.app.inject({
      method: 'POST',
      url: '/__test/rooms',
      headers: { 'content-type': 'application/json', [TEST_CONTROL_HEADER]: SECRET },
      payload: { activity: 'cows', difficulty: 'nightmare', ladder: 'hc-ladder', era: 'rotw', members: 3 },
    });
    expect(made.statusCode).toBe(201);
    const rooms = async (): Promise<number> =>
      Number((await sql<{ n: string }>`select count(*) as n from lobby.rooms`.execute(db)).rows[0]?.n);
    expect(await rooms()).toBe(1);

    const resetting = app.app.inject({
      method: 'POST',
      url: '/__test/reset',
      headers: { [TEST_CONTROL_HEADER]: SECRET },
    });
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(calls).toEqual(['pause']);
    expect(await rooms(), 'the truncate waits for the room list to stop reading').toBe(1);

    release();
    expect((await resetting).statusCode).toBe(204);
    expect(calls).toEqual(['pause', 'resume']);
    expect(await rooms()).toBe(0);
  });
});

describe('two APIs on one database, as the acceptance stack runs them (40P01)', () => {
  const post = (app: BuiltApp, url: string) =>
    app.app.inject({ method: 'POST', url, headers: { [TEST_CONTROL_HEADER]: SECRET } });

  /**
   * A job in flight in `other`: it holds a lock on `lobby.rooms` and asks for `identity.accounts` once the gate opens, as
   * a sweep or a relay drain of the other API does. The truncate of the reset takes `identity.accounts` first and
   * `lobby.rooms` later, so the two meet in a deadlock.
   */
  async function jobInFlight(other: BuiltApp, db: Kysely<AppDatabase>): Promise<() => void> {
    let open = (): void => undefined;
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    let started = (): void => undefined;
    const running = new Promise<void>((resolve) => {
      started = resolve;
    });
    other.background.run(() =>
      db.transaction().execute(async (trx) => {
        await sql`select count(*) from lobby.rooms`.execute(trx);
        started();
        await gate;
        await sql`select count(*) from identity.accounts`.execute(trx);
      }),
    );
    await running;
    return open;
  }

  it('the reset of one API waits for a job in flight in the other API instead of deadlocking with it', async () => {
    const { db, name } = await openAcceptanceDatabase();
    const first = await startApp(db, { name, host: 'localhost' });
    const second = await startApp(db, { name, host: 'localhost' });
    const open = await jobInFlight(second, db);

    const resetting = post(first, '/__test/reset');
    await new Promise((resolve) => setTimeout(resolve, 200));
    open();
    const answer = await resetting;

    // Before the reset waited for the database to go quiet this was 503 with pgCode 40P01 (the cause of the quiesce route).
    expect(answer.statusCode, answer.body).toBe(204);
  });

  it('quiescing both APIs first waits for the job in the other one, and the reset then truncates', async () => {
    const { db, name } = await openAcceptanceDatabase();
    const first = await startApp(db, { name, host: 'localhost' });
    const second = await startApp(db, { name, host: 'localhost' });
    const open = await jobInFlight(second, db);
    const rooms = async (): Promise<number> =>
      Number((await sql<{ n: string }>`select count(*) as n from lobby.rooms`.execute(db)).rows[0]?.n);

    expect((await post(first, '/__test/quiesce')).statusCode).toBe(204);
    let quiesced = false;
    const quiescing = post(second, '/__test/quiesce').then((answer) => {
      quiesced = true;
      return answer;
    });
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(quiesced, 'the other API waits for its job in flight').toBe(false);

    open();
    expect((await quiescing).statusCode).toBe(204);
    // Paused: nothing the APIs start by themselves can run now, so the truncates cannot meet a job.
    expect(second.background.run(() => Promise.resolve())).toBe(false);
    expect((await post(first, '/__test/reset')).statusCode).toBe(204);
    expect((await post(second, '/__test/reset')).statusCode).toBe(204);
    expect(await rooms()).toBe(0);
    // A reset that follows a quiesce leaves the API paused: the caller resumes every API once all are reset.
    expect(first.background.run(() => Promise.resolve())).toBe(false);

    expect((await post(first, '/__test/resume')).statusCode).toBe(204);
    expect((await post(second, '/__test/resume')).statusCode).toBe(204);
    expect(first.background.run(() => Promise.resolve())).toBe(true);
    expect(second.background.run(() => Promise.resolve())).toBe(true);
  });

  it('a quiesce that fails after another one leaves the API resumed for the next reset', async () => {
    const { db, name } = await openAcceptanceDatabase();
    const real: { projector?: BuiltApp['roomList'] } = {};
    let pauses = 0;
    const app = await startApp(db, {
      name,
      host: 'localhost',
      roomList: {
        async pause() {
          pauses += 1;
          if (pauses === 2) {
            throw new Error('the room list cannot pause');
          }
          await real.projector?.pause();
        },
        resume() {
          real.projector?.resume();
        },
      },
    });
    real.projector = app.roomList;

    expect((await post(app, '/__test/quiesce')).statusCode).toBe(204);
    expect((await post(app, '/__test/quiesce')).statusCode, 'the second quiesce fails').toBe(503);
    // The failure resumed the API and forgot the first quiesce: this reset is not "held", so it resumes it as it ends.
    expect((await post(app, '/__test/reset')).statusCode).toBe(204);
    expect(
      app.background.run(() => Promise.resolve()),
      'nothing stays paused',
    ).toBe(true);
  });

  it('a reset with no quiesce before it resumes the API, as before', async () => {
    const { db, name } = await openAcceptanceDatabase();
    const app = await startApp(db, { name, host: 'localhost' });
    expect((await post(app, '/__test/reset')).statusCode).toBe(204);
    expect(app.background.run(() => Promise.resolve())).toBe(true);
  });

  it('refuses quiesce and resume without the secret or outside an acceptance database', async () => {
    const { db, name } = await openAcceptanceDatabase();
    const app = await startApp(db, { name, host: 'localhost' });
    const elsewhere = await startApp(db, { name: 'production', host: 'localhost' });
    for (const url of ['/__test/quiesce', '/__test/resume']) {
      expect((await app.app.inject({ method: 'POST', url })).statusCode).toBe(403);
      expect((await post(elsewhere, url)).statusCode).toBe(403);
    }
    expect(app.background.run(() => Promise.resolve())).toBe(true);
  });
});

describe('a request still running when the reset starts (40P01)', () => {
  const post = (app: BuiltApp, url: string) =>
    app.app.inject({ method: 'POST', url, headers: { [TEST_CONTROL_HEADER]: SECRET } });

  /**
   * A request handler in flight, as the request of an agent that was stopped is: the client is gone and the server goes on.
   * It holds a lock on `lobby.rooms` and asks for `identity.accounts` once the gate opens; the truncate takes them in the
   * opposite order. Quiescing the jobs, the relay and the room list does not reach it: it is a request, not a job.
   */
  async function requestInFlight(app: BuiltApp, db: Kysely<AppDatabase>, path: string) {
    let open = (): void => undefined;
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    let started = (): void => undefined;
    const running = new Promise<void>((resolve) => {
      started = resolve;
    });
    app.app.get(path, async () => {
      await db.transaction().execute(async (trx) => {
        await sql`select count(*) from lobby.rooms`.execute(trx);
        started();
        await gate;
        await sql`select count(*) from identity.accounts`.execute(trx);
      });
      return { done: true };
    });
    const answered = app.app.inject({ method: 'GET', url: path });
    await running;
    return { open, answered };
  }

  it('the reset waits for it instead of deadlocking with it', async () => {
    const { db, name } = await openAcceptanceDatabase();
    const app = await startApp(db, { name, host: 'localhost' });
    const straggler = await requestInFlight(app, db, '/__straggler');

    expect((await post(app, '/__test/quiesce')).statusCode).toBe(204);
    const resetting = post(app, '/__test/reset');
    await new Promise((resolve) => setTimeout(resolve, 200));
    straggler.open();
    const answer = await resetting;

    expect(answer.statusCode, answer.body).toBe(204);
    expect((await straggler.answered).statusCode).toBe(200);
  });

  it('a request that never ends fails the reset within seconds, naming what it is doing, and no deadlock', async () => {
    const { db, name } = await openAcceptanceDatabase();
    const app = await startApp(db, { name, host: 'localhost' });
    const straggler = await requestInFlight(app, db, '/__straggler');
    const began = Date.now();

    const answer = await post(app, '/__test/reset');

    // It waited for the database to go quiet, then gave up on its lock before Postgres' own deadlock check (1 s).
    expect(Date.now() - began).toBeLessThan(QUIET_WAIT_MS + 4_000);
    expect(answer.statusCode).toBe(503);
    const body = answer.json() as {
      step: string;
      pgCode?: string;
      blockers?: { query: string; state: string }[];
    };
    expect(body).toMatchObject({ error: 'reset-failed', step: 'truncate', pgCode: '55P03' });
    expect(body.blockers?.[0]).toMatchObject({ state: 'idle in transaction' });
    expect(body.blockers?.[0]?.query).toContain('lobby.rooms');

    straggler.open();
    expect((await straggler.answered).statusCode).toBe(200);
    // Nothing was lost: once the request ended, the reset goes through.
    expect((await post(app, '/__test/reset')).statusCode).toBe(204);
  }, 30_000);
});

describe('a request of the last scenario still in the API when the reset starts (55P03)', () => {
  const post = (app: BuiltApp, url: string) =>
    app.app.inject({ method: 'POST', url, headers: { [TEST_CONTROL_HEADER]: SECRET } });
  const login = (app: BuiltApp) =>
    app.app.inject({
      method: 'POST',
      url: '/v1/auth/test-login',
      headers: { origin: SITE_ORIGIN, 'content-type': 'application/json' },
      payload: { name: uniquePlayerName() },
    });

  /**
   * A handler as `POST /v1/agents/pairing-codes` is: it works without a transaction (the rate limit, the lookup of a free
   * code, the hash of the claim secret: its connection is plain `idle`), then opens a transaction and holds it for
   * `holdMs`. `proceed` is the deterministic hook: the handler goes on to its transaction only when the test says so.
   */
  function slowRequest(app: BuiltApp, db: Kysely<AppDatabase>, path: string, holdMs: number) {
    const state = { startedWork: false, finished: false };
    let proceed = (): void => undefined;
    const gate = new Promise<void>((resolve) => {
      proceed = resolve;
    });
    let reached = (): void => undefined;
    const inTransaction = new Promise<void>((resolve) => {
      reached = resolve;
    });
    app.app.get(path, async () => {
      state.startedWork = true;
      await gate;
      await db.transaction().execute(async (trx) => {
        await sql`select count(*) from lobby.rooms`.execute(trx);
        reached();
        await new Promise((resolve) => setTimeout(resolve, holdMs));
      });
      state.finished = true;
      return { done: true };
    });
    return { state, proceed, inTransaction, answered: () => app.app.inject({ method: 'GET', url: path }) };
  }

  /**
   * The reset's own database, with one hook: the answer to its quiet check (the count over `pg_stat_activity`) is held back
   * until `release` returns. The reset that waited only for the database sees a quiet one (the request is `idle`), and its
   * truncate then meets the request's transaction.
   */
  function dbHoldingQuietCheck(db: Kysely<AppDatabase>, release: () => Promise<void>) {
    const checks = new Set<unknown>();
    const plugin: KyselyPlugin = {
      transformQuery(args) {
        if (JSON.stringify(args.node).includes('pg_stat_activity')) {
          checks.add(args.queryId);
        }
        return args.node;
      },
      async transformResult(args) {
        if (checks.delete(args.queryId)) {
          await release();
        }
        return args.result;
      },
    };
    return db.withPlugin(plugin);
  }

  it('the reset waits for it and answers 204, instead of 503 55P03 at the truncate', async () => {
    const { db, name } = await openAcceptanceDatabase();
    const current: { request?: ReturnType<typeof slowRequest> } = {};
    const controlDb = dbHoldingQuietCheck(db, async () => {
      // The quiet check is answered while the request is idle: let the request reach its transaction before the truncate.
      if (current.request !== undefined && !current.request.state.finished) {
        current.request.proceed();
        await current.request.inTransaction;
      }
    });
    const app = await startApp(db, { name, host: 'localhost', controlDb });
    const request = slowRequest(app, db, '/__straggler', 1_500);
    current.request = request;
    const answered = request.answered();
    while (!request.state.startedWork) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }

    const resetting = post(app, '/__test/reset');
    // The request goes on by itself 300 ms into the reset: a reset that waits for requests is waiting for it by then.
    setTimeout(() => request.proceed(), 300);
    const answer = await resetting;

    expect(answer.statusCode, answer.body).toBe(204);
    expect((await answered).statusCode).toBe(200);
  }, 30_000);

  it('a request sent between the quiesce and the resume is refused 503 resetting, and served after the resume', async () => {
    const { db, name } = await openAcceptanceDatabase();
    const app = await startApp(db, { name, host: 'localhost' });
    expect((await login(app)).statusCode).toBe(200);

    expect((await post(app, '/__test/quiesce')).statusCode).toBe(204);
    const refused = await login(app);
    expect(refused.statusCode).toBe(503);
    expect(refused.json()).toEqual({ error: 'resetting' });
    // The reset between them leaves the gate shut for the caller to open; the controls themselves are never refused.
    expect((await post(app, '/__test/reset')).statusCode).toBe(204);
    expect((await login(app)).statusCode).toBe(503);

    expect((await post(app, '/__test/resume')).statusCode).toBe(204);
    expect((await login(app)).statusCode).toBe(200);
  });

  it('a reset with no quiesce before it ends with the API serving requests again', async () => {
    const { db, name } = await openAcceptanceDatabase();
    const app = await startApp(db, { name, host: 'localhost' });
    expect((await post(app, '/__test/reset')).statusCode).toBe(204);
    expect((await login(app)).statusCode).toBe(200);
  });

  it('a quiesce that fails leaves the API serving requests', async () => {
    const { db, name } = await openAcceptanceDatabase();
    const app = await startApp(db, {
      name,
      host: 'localhost',
      roomList: {
        pause() {
          return Promise.reject(new Error('the room list cannot pause'));
        },
        resume() {},
      },
    });
    expect((await post(app, '/__test/quiesce')).statusCode).toBe(503);
    expect((await login(app)).statusCode).toBe(200);
  });
});
