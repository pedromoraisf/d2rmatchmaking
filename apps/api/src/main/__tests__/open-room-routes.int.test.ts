// Creating a room and joining one over HTTP against the migrated database (open-rooms OPR-01 … OPR-08). A player here is whole:
// signed in, a paired agent that heartbeats, a character the agent read and the player declared, and an open site stream.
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
import { AGENT_VERSION, bodyOf, SITE_ORIGIN, tokenFor } from './agent-reach-helpers.ts';

let database: MigratedTestDatabase<AppDatabase>;
let clock: ControllableClock;
let built: BuiltApp;
let baseUrl: string;
const readers: ReadableStreamDefaultReader<Uint8Array>[] = [];

beforeAll(async () => {
  database = await createMigratedTestDatabase<AppDatabase>();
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

interface Player {
  readonly cookie: string;
  readonly accountId: string;
  readonly characterId: string;
  readonly token: string;
}

interface PlayerOptions {
  readonly ladder?: 'ladder' | 'non-ladder' | null;
  readonly era?: 'classic' | 'lod' | 'rotw';
  readonly level?: number;
  readonly unlocked?: readonly string[];
  /** The agent is paired but sends no heartbeat. */
  readonly offline?: boolean;
  /** No site stream is opened. */
  readonly noStream?: boolean;
}

/** A player who can enter a room: every check of INV-03 passes unless an option takes one away. */
async function player(options: PlayerOptions = {}): Promise<Player> {
  const name = `p${randomUUID().replaceAll('-', '').slice(0, 14)}`;
  const login = await built.app.inject({
    method: 'POST',
    url: '/v1/auth/test-login',
    headers: { origin: SITE_ORIGIN, 'content-type': 'application/json' },
    payload: { name },
  });
  const header = login.headers['set-cookie'];
  const cookie = ((Array.isArray(header) ? header[0] : header) ?? '').split(';')[0] ?? '';
  const accountId = bodyOf<{ accountId: string }>(login).accountId;
  const token = await tokenFor(built, cookie);
  const agent = { 'x-agent-version': AGENT_VERSION, authorization: `Bearer ${token}` };
  const letters = (suffix: string) => `Sorc${suffix}`.replace(/[^A-Za-z]/g, 'x').slice(0, 15);
  const recorded = await built.app.inject({
    method: 'POST',
    url: '/v1/me/characters',
    headers: { ...agent, 'content-type': 'application/json' },
    payload: {
      characters: [
        {
          name: letters(
            randomUUID()
              .replaceAll(/[^a-f]/g, 'a')
              .slice(0, 8),
          ),
          class: 'sorceress',
          level: options.level ?? 80,
          hardcore: false,
          unlockedDifficulties: options.unlocked ?? ['normal', 'nightmare', 'hell'],
        },
      ],
    },
  });
  expect(recorded.statusCode).toBe(204);
  const mine = await built.app.inject({ method: 'GET', url: '/v1/me/characters', headers: { cookie } });
  const characterId = bodyOf<{ characters: { id: string }[] }>(mine).characters[0]?.id ?? '';
  if (options.ladder !== null) {
    const declared = await built.app.inject({
      method: 'PATCH',
      url: `/v1/me/characters/${characterId}`,
      headers: { cookie, origin: SITE_ORIGIN, 'content-type': 'application/json' },
      payload: { ladder: options.ladder ?? 'ladder', era: options.era ?? 'lod' },
    });
    expect(declared.statusCode).toBe(204);
  }
  if (options.offline !== true) {
    const beat = await built.app.inject({
      method: 'POST',
      url: '/v1/agents/heartbeat',
      headers: { ...agent, 'content-type': 'application/json' },
      payload: {
        agentVersion: AGENT_VERSION,
        pcState: 'IDLE',
        game: { running: true, window: 'D2R', screen: 'IN_GAME' },
        capture: { method: 'test', readRate: 1 },
      },
    });
    expect(beat.statusCode).toBe(204);
  }
  if (options.noStream !== true) {
    const stream = await fetch(`${baseUrl}/v1/stream`, { headers: { cookie } });
    const reader = (stream.body as ReadableStream<Uint8Array>).getReader();
    readers.push(reader);
  }
  return { cookie, accountId, characterId, token };
}

function create(
  who: Pick<Player, 'cookie' | 'characterId'>,
  body: Record<string, unknown> = {},
  origin = SITE_ORIGIN,
) {
  return built.app.inject({
    method: 'POST',
    url: '/v1/rooms',
    headers: { cookie: who.cookie, origin, 'content-type': 'application/json' },
    payload: { activity: 'baal', difficulty: 'hell', tags: [], characterId: who.characterId, ...body },
  });
}

function join(
  who: Pick<Player, 'cookie' | 'characterId'>,
  roomId: string,
  body: Record<string, unknown> = {},
) {
  return built.app.inject({
    method: 'POST',
    url: `/v1/rooms/${roomId}/join`,
    headers: { cookie: who.cookie, origin: SITE_ORIGIN, 'content-type': 'application/json' },
    payload: { characterId: who.characterId, ...body },
  });
}

function leave(who: Pick<Player, 'cookie'>, roomId: string) {
  return built.app.inject({
    method: 'POST',
    url: `/v1/lobby-rooms/${roomId}/leave`,
    headers: { cookie: who.cookie, origin: SITE_ORIGIN, 'content-type': 'application/json' },
    payload: {},
  });
}

interface ListedRow {
  readonly id: string;
  readonly members: number;
  readonly capacity: number;
  readonly tags: string[];
  readonly acceptsJoin: boolean;
}

async function listed(who: Pick<Player, 'cookie'>): Promise<ListedRow[]> {
  const response = await built.app.inject({
    method: 'GET',
    url: '/v1/rooms',
    headers: { cookie: who.cookie },
  });
  return bodyOf<{ rooms: ListedRow[] }>(response).rooms;
}

/** An agent's stream: the events it receives, named and parsed. */
async function watchAgent(token: string): Promise<{ events: { name: string; data: unknown }[] }> {
  const response = await fetch(`${baseUrl}/v1/stream`, {
    headers: { authorization: `Bearer ${token}`, 'x-agent-version': AGENT_VERSION },
  });
  const reader = (response.body as ReadableStream<Uint8Array>).getReader();
  readers.push(reader);
  const events: { name: string; data: unknown }[] = [];
  const decoder = new TextDecoder();
  let buffer = '';
  void (async () => {
    for (;;) {
      const chunk = await reader.read().catch(() => ({ done: true, value: undefined }));
      if (chunk.done) return;
      buffer += decoder.decode(chunk.value, { stream: true });
      let boundary = buffer.indexOf('\n\n');
      while (boundary !== -1) {
        const block = buffer.slice(0, boundary);
        const name = /event: (\S+)/.exec(block)?.[1];
        const data = /data: (.*)/.exec(block)?.[1];
        if (name !== undefined) events.push({ name, data: data === undefined ? null : JSON.parse(data) });
        buffer = buffer.slice(boundary + 2);
        boundary = buffer.indexOf('\n\n');
      }
    }
  })();
  return { events };
}

async function watchSite(cookie: string): Promise<{ events: { name: string; data: unknown }[] }> {
  const response = await fetch(`${baseUrl}/v1/stream`, { headers: { cookie } });
  const reader = (response.body as ReadableStream<Uint8Array>).getReader();
  readers.push(reader);
  const events: { name: string; data: unknown }[] = [];
  const decoder = new TextDecoder();
  let buffer = '';
  void (async () => {
    for (;;) {
      const chunk = await reader.read().catch(() => ({ done: true, value: undefined }));
      if (chunk.done) return;
      buffer += decoder.decode(chunk.value, { stream: true });
      let boundary = buffer.indexOf('\n\n');
      while (boundary !== -1) {
        const block = buffer.slice(0, boundary);
        const name = /event: (\S+)/.exec(block)?.[1];
        const data = /data: (.*)/.exec(block)?.[1];
        if (name !== undefined) events.push({ name, data: data === undefined ? null : JSON.parse(data) });
        buffer = buffer.slice(boundary + 2);
        boundary = buffer.indexOf('\n\n');
      }
    }
  })();
  return { events };
}

async function until(what: string, condition: () => boolean): Promise<void> {
  const deadline = Date.now() + 4_000;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error(`timed out: ${what}`);
    await built.relay.wake();
    clock.advance(1000);
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

describe('POST /v1/rooms (OPR-01 … OPR-05)', () => {
  it('opens a room with the player as its host, in stage formed, and lists it with its tags', async () => {
    const ana = await player();
    const bruno = await player();

    const response = await create(ana, { tags: ['teleporter', 'fast-runs'] });

    expect(response.statusCode).toBe(201);
    const view = bodyOf<{
      roomId: string;
      stage: string;
      mode: string;
      activity: string;
      expectedGameName: string;
      password: string;
      you: string;
      members: { accountId: string; role: string; confirmed: boolean }[];
    }>(response);
    expect(view).toMatchObject({
      stage: 'formed',
      mode: 'leveling',
      activity: 'baal',
      password: '',
      you: ana.accountId,
    });
    expect(view.expectedGameName).toMatch(/^mmbaalh-\d+$/);
    expect(view.members).toEqual([
      expect.objectContaining({ accountId: ana.accountId, role: 'host', confirmed: false }),
    ]);
    const rows = await listed(bruno);
    expect(rows).toEqual([
      expect.objectContaining({
        id: view.roomId,
        members: 1,
        capacity: 8,
        tags: ['teleporter', 'fast-runs'],
        acceptsJoin: true,
      }),
    ]);
  });

  it('opens a duel for two in PvP', async () => {
    const ana = await player();
    const response = await create(ana, { activity: 'duel1v1', difficulty: 'normal' });
    expect(response.statusCode).toBe(201);
    expect(bodyOf<{ mode: string; expectedGameName: string }>(response)).toMatchObject({ mode: 'pvp' });
    expect(bodyOf<{ expectedGameName: string }>(response).expectedGameName).toMatch(/^mmpvpn-\d+$/);
    expect((await listed(ana))[0]?.capacity).toBe(2);
  });

  it('answers 401 with no session and 403 from another origin, and opens nothing', async () => {
    const ana = await player();
    const anonymous = await built.app.inject({
      method: 'POST',
      url: '/v1/rooms',
      headers: { origin: SITE_ORIGIN, 'content-type': 'application/json' },
      payload: { activity: 'baal', difficulty: 'hell', tags: [], characterId: ana.characterId },
    });
    const foreign = await create(ana, {}, 'https://evil.example');

    expect(anonymous.statusCode).toBe(401);
    expect(foreign.statusCode).toBe(403);
    expect(await listed(ana)).toEqual([]);
  });

  it.each([
    ['a free-text tag', { tags: ['meet me at the waypoint'] }],
    ['four tags', { tags: ['teleporter', 'chill', 'fast-runs', 'no-leechers'] }],
    ['a repeated tag', { tags: ['chill', 'chill'] }],
    ['a region', { region: 'europe' }],
    ['a ladder', { ladder: 'ladder' }],
    ['an activity outside the glossary', { activity: 'rush' }],
  ])('answers 400 for %s and opens nothing', async (_name, body) => {
    const ana = await player();
    const response = await create(ana, body);
    expect(response.statusCode).toBe(400);
    expect(await listed(ana)).toEqual([]);
  });

  it('answers 404 for a character that is not the player’s', async () => {
    const ana = await player();
    const bruno = await player();
    const response = await create({ cookie: ana.cookie, characterId: bruno.characterId });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toStrictEqual({ error: 'not-your-character' });
  });

  it.each([
    ['an agent that is offline', { offline: true }, 'agent-offline'],
    ['no open site stream', { noStream: true }, 'site-not-open'],
    ['no declared ladder and era', { ladder: null }, 'undeclared-character'],
    ['Hell not unlocked', { unlocked: ['normal', 'nightmare'] }, 'difficulty-locked'],
    ['a level below the Hell floor', { level: 40 }, 'below-floor'],
  ] as const)('answers 422 for %s', async (_name, options, reason) => {
    const ana = await player(options);
    const response = await create(ana);
    expect(response.statusCode).toBe(422);
    expect(response.json()).toStrictEqual({ error: reason });
    expect(await listed(ana)).toEqual([]);
  });

  it('answers 409 to a player who is in a room already', async () => {
    const ana = await player();
    expect((await create(ana)).statusCode).toBe(201);
    const again = await create(ana);
    expect(again.statusCode).toBe(409);
    expect(again.json()).toStrictEqual({ error: 'already-in-room' });
  });

  it('limits a player to five rooms in ten minutes with 429', async () => {
    const ana = await player();
    for (let made = 0; made < 5; made += 1) {
      const response = await create(ana);
      expect(response.statusCode).toBe(201);
      expect((await leave(ana, bodyOf<{ roomId: string }>(response).roomId)).statusCode).toBe(204);
    }
    const limited = await create(ana);
    expect(limited.statusCode).toBe(429);
    expect(limited.json()).toStrictEqual({ error: 'too-many-rooms' });
  });

  it('removes the quick-match ticket of the player who opens a room', async () => {
    const ana = await player();
    const queued = await built.app.inject({
      method: 'POST',
      url: '/v1/queue/tickets',
      headers: { cookie: ana.cookie, origin: SITE_ORIGIN, 'content-type': 'application/json' },
      payload: {
        mode: 'pvp',
        characterId: ana.characterId,
        difficulty: 'hell',
        region: 'americas',
        format: 'duel',
        rules: 'gm',
      },
    });
    expect(queued.statusCode).toBe(201);
    expect(await built.stores.queue.byAccount(ana.accountId)).toBeDefined();

    expect((await create(ana)).statusCode).toBe(201);

    expect(await built.stores.queue.byAccount(ana.accountId)).toBeUndefined();
  });
});

describe('a room and a ticket of one account (INV-04, review of #233)', () => {
  const duelJoin = (who: Player) =>
    built.app.inject({
      method: 'POST',
      url: '/v1/queue/tickets',
      headers: { cookie: who.cookie, origin: SITE_ORIGIN, 'content-type': 'application/json' },
      payload: {
        mode: 'pvp',
        characterId: who.characterId,
        difficulty: 'hell',
        region: 'americas',
        format: 'duel',
        rules: 'gm',
      },
    });

  it.each(['create first', 'queue first'] as const)(
    'a queue join racing a creation never leaves the account in the queue and in a room (%s)',
    async (order) => {
      const ana = await player();
      const started = order === 'create first' ? [create(ana), duelJoin(ana)] : [duelJoin(ana), create(ana)];

      const answers = await Promise.all(started);

      expect(answers.some((answer) => answer.statusCode === 201)).toBe(true);
      const inRoom = await built.app.inject({
        method: 'GET',
        url: '/v1/me/room',
        headers: { cookie: ana.cookie },
      });
      expect(inRoom.statusCode).toBe(200);
      expect(await built.stores.queue.byAccount(ana.accountId), 'no ticket beside the room').toBeUndefined();
    },
  );

  it.each(['join first', 'queue first'] as const)(
    'a queue join racing a room join never leaves the account in the queue and in a room (%s)',
    async (order) => {
      const host = await player();
      const roomId = bodyOf<{ roomId: string }>(await create(host)).roomId;
      const bruno = await player();
      const started =
        order === 'join first'
          ? [join(bruno, roomId), duelJoin(bruno)]
          : [duelJoin(bruno), join(bruno, roomId)];

      await Promise.all(started);

      const inRoom = await built.app.inject({
        method: 'GET',
        url: '/v1/me/room',
        headers: { cookie: bruno.cookie },
      });
      expect(inRoom.statusCode).toBe(200);
      expect(
        await built.stores.queue.byAccount(bruno.accountId),
        'no ticket beside the room',
      ).toBeUndefined();
    },
  );
});

describe('POST /v1/rooms/{id}/join (OPR-06 … OPR-09)', () => {
  it('puts the player in the room as a member and shows the room as theirs', async () => {
    const ana = await player();
    const bruno = await player();
    const roomId = bodyOf<{ roomId: string }>(await create(ana)).roomId;

    const response = await join(bruno, roomId);

    expect(response.statusCode).toBe(200);
    const view = bodyOf<{
      roomId: string;
      you: string;
      members: { accountId: string; role: string; confirmed: boolean }[];
    }>(response);
    expect(view.roomId).toBe(roomId);
    expect(view.you).toBe(bruno.accountId);
    expect(view.members.map((member) => [member.accountId, member.role, member.confirmed])).toEqual([
      [ana.accountId, 'host', false],
      [bruno.accountId, 'member', false],
    ]);
    expect((await listed(bruno))[0]).toMatchObject({ members: 2 });
    const mine = await built.app.inject({
      method: 'GET',
      url: '/v1/me/room',
      headers: { cookie: bruno.cookie },
    });
    expect(bodyOf<{ roomId: string }>(mine).roomId).toBe(roomId);
  });

  it('answers 401, 403 and 400 as the other mutating routes do', async () => {
    const ana = await player();
    const roomId = bodyOf<{ roomId: string }>(await create(ana)).roomId;
    const bruno = await player();
    const anonymous = await built.app.inject({
      method: 'POST',
      url: `/v1/rooms/${roomId}/join`,
      headers: { origin: SITE_ORIGIN, 'content-type': 'application/json' },
      payload: { characterId: bruno.characterId },
    });
    const foreign = await built.app.inject({
      method: 'POST',
      url: `/v1/rooms/${roomId}/join`,
      headers: { cookie: bruno.cookie, origin: 'https://evil.example', 'content-type': 'application/json' },
      payload: { characterId: bruno.characterId },
    });

    expect(anonymous.statusCode).toBe(401);
    expect(foreign.statusCode).toBe(403);
    expect((await join(bruno, roomId, { region: 'europe' })).statusCode).toBe(400);
    expect((await listed(bruno))[0]).toMatchObject({ members: 1 });
  });

  it('answers 404 for an unknown room, for a room of another region and for another player’s character', async () => {
    const ana = await player();
    const bruno = await player();
    const roomId = bodyOf<{ roomId: string }>(await create(ana)).roomId;
    const carla = await player();
    await database.pool.query(`update identity.accounts set region = 'europe' where id = $1`, [
      carla.accountId,
    ]);

    const unknown = await join(bruno, randomUUID());
    const elsewhere = await join(carla, roomId);
    const stolen = await join({ cookie: bruno.cookie, characterId: ana.characterId }, roomId);

    expect(unknown.statusCode).toBe(404);
    expect(unknown.json()).toStrictEqual({ error: 'room-not-found' });
    expect(elsewhere.statusCode).toBe(404);
    expect(elsewhere.json()).toStrictEqual({ error: 'room-not-found' });
    expect(stolen.statusCode).toBe(404);
    expect(stolen.json()).toStrictEqual({ error: 'not-your-character' });
  });

  it('answers 422 with every reason when the character does not fit the room', async () => {
    const ana = await player();
    const roomId = bodyOf<{ roomId: string }>(await create(ana)).roomId;
    const bruno = await player({ ladder: 'non-ladder', era: 'rotw' });

    const response = await join(bruno, roomId);

    expect(response.statusCode).toBe(422);
    expect(response.json()).toStrictEqual({
      error: 'not-fit',
      reasons: ['ladder-mismatch', 'era-mismatch'],
    });
    expect((await listed(bruno))[0]).toMatchObject({ members: 1 });
  });

  it.each([
    ['an agent that is offline', { offline: true }, 'agent-offline'],
    ['no open site stream', { noStream: true }, 'site-not-open'],
  ] as const)('answers 422 for %s', async (_name, options, reason) => {
    const ana = await player();
    const roomId = bodyOf<{ roomId: string }>(await create(ana)).roomId;
    const bruno = await player(options);
    const response = await join(bruno, roomId);
    expect(response.statusCode).toBe(422);
    expect(response.json()).toStrictEqual({ error: reason });
  });

  it('answers 409 to a player already in a room', async () => {
    const ana = await player();
    const roomId = bodyOf<{ roomId: string }>(await create(ana)).roomId;
    const bruno = await player();
    expect((await create(bruno)).statusCode).toBe(201);
    const response = await join(bruno, roomId);
    expect(response.statusCode).toBe(409);
    expect(response.json()).toStrictEqual({ error: 'already-in-room' });
  });

  it('answers 409 room-full when the last slot is taken and room-closed after the room closes', async () => {
    const ana = await player();
    const bruno = await player();
    const carla = await player();
    const roomId = bodyOf<{ roomId: string }>(await create(ana, { activity: 'duel1v1' })).roomId;
    expect((await join(bruno, roomId)).statusCode).toBe(200);
    expect(await listed(carla)).toEqual([]);

    const full = await join(carla, roomId);
    expect(full.statusCode).toBe(409);
    expect(full.json()).toStrictEqual({ error: 'room-full' });

    expect((await leave(ana, roomId)).statusCode).toBe(204);
    expect((await leave(bruno, roomId)).statusCode).toBe(204);
    const closed = await join(carla, roomId);
    expect(closed.statusCode).toBe(409);
    expect(closed.json()).toStrictEqual({ error: 'room-closed' });
  });

  it('gives the last slot to one of two players who ask at once', async () => {
    const ana = await player();
    const bruno = await player();
    const carla = await player();
    const roomId = bodyOf<{ roomId: string }>(await create(ana, { activity: 'duel1v1' })).roomId;

    const [a, b] = await Promise.all([join(bruno, roomId), join(carla, roomId)]);

    expect([a.statusCode, b.statusCode].sort()).toEqual([200, 409]);
    const refused = a.statusCode === 409 ? a : b;
    expect(refused.json()).toStrictEqual({ error: 'room-full' });
    const members = await database.pool.query(
      'select count(*)::int as n from lobby.members where room_id = $1 and left_at is null',
      [roomId],
    );
    expect(members.rows[0]).toStrictEqual({ n: 2 });
  });

  it('lists a slot again after a member leaves', async () => {
    const ana = await player();
    const bruno = await player();
    const carla = await player();
    const roomId = bodyOf<{ roomId: string }>(await create(ana, { activity: 'duel1v1' })).roomId;
    await join(bruno, roomId);
    expect(await listed(carla)).toEqual([]);

    expect((await leave(bruno, roomId)).statusCode).toBe(204);

    expect((await listed(carla))[0]).toMatchObject({ id: roomId, members: 1, acceptsJoin: true });
    expect((await join(carla, roomId)).statusCode).toBe(200);
  });

  it('removes the quick-match ticket of the player who joins', async () => {
    const ana = await player();
    const roomId = bodyOf<{ roomId: string }>(await create(ana)).roomId;
    const bruno = await player();
    const queued = await built.app.inject({
      method: 'POST',
      url: '/v1/queue/tickets',
      headers: { cookie: bruno.cookie, origin: SITE_ORIGIN, 'content-type': 'application/json' },
      payload: {
        mode: 'pvp',
        characterId: bruno.characterId,
        difficulty: 'hell',
        region: 'americas',
        format: 'duel',
        rules: 'gm',
      },
    });
    expect(queued.statusCode).toBe(201);

    expect((await join(bruno, roomId)).statusCode).toBe(200);

    expect(await built.stores.queue.byAccount(bruno.accountId)).toBeUndefined();
  });

  it('tells the joiner\u2019s agent which game to look for, as data, and the members\u2019 sites who joined (OPR-11)', async () => {
    const ana = await player();
    const bruno = await player();
    const roomId = bodyOf<{ roomId: string }>(await create(ana)).roomId;
    const agent = await watchAgent(bruno.token);
    const site = await watchSite(ana.cookie);

    expect((await join(bruno, roomId)).statusCode).toBe(200);

    await until('the joiner\u2019s agent hears the assignment', () =>
      agent.events.some((event) => event.name === 'room.assigned'),
    );
    const assigned = agent.events.find((event) => event.name === 'room.assigned')?.data as {
      roomId: string;
      run: number;
      expectedGameName: string;
      members: unknown[];
    };
    expect(assigned).toMatchObject({ roomId, run: 1 });
    expect(assigned.expectedGameName).toMatch(/^mmbaalh-\d+$/);
    expect(assigned.members).toEqual([]);
    expect(
      agent.events.map((event) => event.name).filter((name) => /command|run$|press|click/.test(name)),
    ).toEqual([]);
    await until('the host\u2019s site hears the join', () =>
      site.events.some(
        (event) =>
          event.name === 'room.member_changed' && (event.data as { change?: string }).change === 'joined',
      ),
    );
    const change = site.events.find((event) => event.name === 'room.member_changed')?.data as {
      accountId: string;
      members: { accountId: string; confirmed?: boolean }[];
    };
    expect(change.accountId).toBe(bruno.accountId);
    expect(change.members.map((member) => member.accountId)).toEqual([ana.accountId, bruno.accountId]);
  });
});
