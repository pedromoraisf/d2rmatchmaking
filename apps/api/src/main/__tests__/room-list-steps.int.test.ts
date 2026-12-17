// The room list over several load steps (room-list RLS-18). The load run seeds the listed rooms with SQL, changes one a minute
// through SQL and an outbox row, and opens fresh site streams in every step: each step's watchers must hear the changes of
// their step. The statements are the ones the load run runs (scripts/load/lib/listed-rooms.mjs).
import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createMigratedTestDatabase,
  type MigratedTestDatabase,
} from '../../../test/support/migrated-database.ts';
import { buildApp, type AppDatabase, type BuiltApp } from '../app.ts';
import { ClockScheduler, NodeRandomSource, RandomUuidGenerator } from '../runtime.ts';
import { ControllableClock } from '../test-controls.ts';

const SITE_ORIGIN = 'https://site.example';
const WAIT_MS = 4_000;

interface Listed {
  seedSql(count?: number): string;
  churnSql(tick: number, count?: number): string;
}

let database: MigratedTestDatabase<AppDatabase>;
let clock: ControllableClock;
let built: BuiltApp;
let baseUrl: string;
let listed: Listed;
const readers: ReadableStreamDefaultReader<Uint8Array>[] = [];

beforeAll(async () => {
  database = await createMigratedTestDatabase<AppDatabase>();
  listed = (await import(
    new URL('../../../../../scripts/load/lib/listed-rooms.mjs', import.meta.url).href
  )) as Listed;
});

afterAll(async () => {
  await database.close();
});

beforeEach(async () => {
  for (const table of ['observations', 'runs', 'members', 'rooms']) {
    await database.pool.query(`delete from lobby.${table}`);
  }
  clock = new ControllableClock(new Date());
  built = await buildApp({
    db: database.db,
    config: { stagingEndpoints: true, minAgentVersion: '0.0.1', siteOrigin: SITE_ORIGIN, trustProxyHops: 1 },
    clock,
    scheduler: new ClockScheduler(clock),
    random: new NodeRandomSource(),
    ids: new RandomUuidGenerator(),
    logSink: new Writable({
      write(_chunk, _encoding, callback) {
        callback();
      },
    }),
  });
  baseUrl = await built.app.listen({ host: '127.0.0.1', port: 0 });
});

afterEach(async () => {
  for (const reader of readers.splice(0)) {
    await reader.cancel().catch(() => undefined);
  }
  built.hub.closeAll();
  await built.app.close();
});

async function signIn(): Promise<string> {
  const login = await built.app.inject({
    method: 'POST',
    url: '/v1/auth/test-login',
    headers: { origin: SITE_ORIGIN, 'content-type': 'application/json' },
    payload: { name: `p${randomUUID().replaceAll('-', '').slice(0, 14)}` },
  });
  const header = login.headers['set-cookie'];
  const first = Array.isArray(header) ? header[0] : header;
  return typeof first === 'string' ? (first.split(';')[0] ?? '') : '';
}

/** A site stream opened the way the journey opens it, and the names of the events it receives. */
async function watch(cookie: string): Promise<{ events: string[]; close(): Promise<void> }> {
  const response = await fetch(`${baseUrl}/v1/stream?rooms=1`, { headers: { cookie } });
  const reader = (response.body as ReadableStream<Uint8Array>).getReader();
  readers.push(reader);
  const events: string[] = [];
  const decoder = new TextDecoder();
  let buffer = '';
  void (async () => {
    for (;;) {
      const chunk = await reader.read().catch(() => ({ done: true, value: undefined }));
      if (chunk.done) return;
      buffer += decoder.decode(chunk.value, { stream: true });
      let boundary = buffer.indexOf('\n\n');
      while (boundary !== -1) {
        const name = /event: (\S+)/.exec(buffer.slice(0, boundary))?.[1];
        if (name !== undefined) events.push(name);
        buffer = buffer.slice(boundary + 2);
        boundary = buffer.indexOf('\n\n');
      }
    }
  })();
  return {
    events,
    close: async () => {
      await reader.cancel().catch(() => undefined);
    },
  };
}

async function until(what: string, condition: () => boolean): Promise<void> {
  const deadline = Date.now() + WAIT_MS;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error(`timed out: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

/** What the driver does for a step: seed, then change one room each minute (here two changes), the clock passing a window each. */
async function stepWith(tick: number, cookies: string[]): Promise<number> {
  await database.pool.query(listed.seedSql());
  await built.relay.wake();
  clock.advance(1000);
  const streams = await Promise.all(cookies.map((cookie) => watch(cookie)));
  for (const stream of streams) {
    await until('the snapshot', () => stream.events.includes('rooms.snapshot'));
  }
  let next = tick;
  for (let change = 0; change < 2; change += 1) {
    await database.pool.query(listed.churnSql(next));
    next += 1;
    await built.relay.wake();
    clock.advance(1000);
    await new Promise((resolve) => setTimeout(resolve, 300));
    clock.advance(1000);
    for (const stream of streams) {
      await until(
        `change ${next} reaches the watcher`,
        () => stream.events.filter((name) => name === 'rooms.changed').length >= change + 1,
      );
    }
  }
  for (const stream of streams) await stream.close();
  // A step lasts minutes. A room still formed expires 3 minutes after it opened, and the room sweep ends it while the clock passes.
  for (let minute = 0; minute < 4; minute += 1) {
    clock.advance(60_000);
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  return next;
}

describe('the room list over the load steps', () => {
  it('every step is heard by its own watchers (RLS-18)', async () => {
    const cookies = await Promise.all([signIn(), signIn(), signIn()]);
    let tick = 0;
    tick = await stepWith(tick, cookies.slice(0, 2));
    tick = await stepWith(tick, cookies);
    tick = await stepWith(tick, cookies);
    expect(tick).toBe(6);
  });
});
