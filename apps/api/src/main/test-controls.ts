// The test controls of the acceptance stack (design.md § Composition roots, AD-045, AD-062): `POST /__test/quiesce`
// and `POST /__test/resume` (the harness quiets every API of a stack before any of them truncates, 40P01),
// `POST /__test/reset`, `POST /__test/clock`, `POST /__test/redeliver-match-formed` (the at-least-once redelivery of AWS-20) and the site-stream
// controls of QUE-05 (`GET /__test/site-streams/:accountId`, `POST /__test/site-streams/:accountId/close`) and the remote
// configuration control of remote-config (`PUT /__test/agent-config`, RCF-05, RCF-06). Only `local.ts`
// registers them, and only when `D2RMM_ACCEPTANCE=true`; the room list's seed and change controls (`POST /__test/rooms`,
// `POST /__test/rooms/:id`, room-list) make rooms of any kind and move them, because joining a room past the queue is `open-rooms`; `render.ts` never does, and they are never in `openapi.json`.
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { AGENT_CONFIG_MAX_BYTES, ErrorResponse } from '@d2rmm/contracts';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { sql, type Kysely } from 'kysely';
import { z } from 'zod';
import { digestOf } from '../modules/agents/adapters/file/agent-config-file.ts';
import { servedConfigOf, type ServedAgentConfig } from '../modules/agents/domain/agent-config.ts';
import type { AnyDomainEvent, Clock, EventBus } from '../shared-kernel/index.ts';
import type { AppDatabase } from './app.ts';
import { InflightRequests } from './inflight-requests.ts';

/** The header that carries `TEST_CONTROL_SECRET` (the acceptance stack generates it per run). */
export const TEST_CONTROL_HEADER = 'x-test-control';

/** Reset and redelivery run only on a per-worker acceptance database and only on loopback (AD-045). */
const ACCEPTANCE_DATABASE = /^acc_w\d+$/;
const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(['localhost', '127.0.0.1']);

/** The largest text the agent-config control serves: twice the contract's 64 KiB, so a scenario can send one over it. */
const MAX_AGENT_CONFIG_TEXT = AGENT_CONFIG_MAX_BYTES * 2;

/** Largest clock advance in one call: one year. Scenarios move time by days, never by more. */
const MAX_ADVANCE_MS = 365 * 24 * 60 * 60 * 1000;

/** A clock that moves only when a test moves it (`POST /__test/clock`). Every read copies the date. */
export class ControllableClock implements Clock {
  #now: number;

  constructor(start: Date) {
    this.#now = start.getTime();
  }

  now(): Date {
    return new Date(this.#now);
  }

  advance(ms: number): void {
    this.#now += ms;
  }
}

/** A memory store the reset empties. */
export interface ClearableStore {
  clear(): void;
}

export interface TestControlDeps {
  readonly db: Kysely<AppDatabase>;
  readonly clock: ControllableClock;
  /** `TEST_CONTROL_SECRET`: every control request must present it in `X-Test-Control`. */
  readonly secret: string;
  /** The database the process is connected to: reset refuses unless it is an acceptance database on loopback. */
  readonly database: { readonly name: string; readonly host: string };
  readonly stores: {
    readonly presence: ClearableStore;
    readonly rateLimits: ClearableStore;
    readonly tokenCache: ClearableStore;
    /** The waiting queue (queues QUE-01 … QUE-14): a scenario starts with nobody queued. */
    readonly queue: ClearableStore;
    /** The joins attempted per account (QUE-18): a scenario starts with no attempt counted. */
    readonly joins: ClearableStore;
    /** The rooms created per account (open-rooms OPR-04): a scenario starts with none counted. */
    readonly roomCreations: ClearableStore;
    /** The route limiter's windows: a scenario starts with none counted (preview sign-in, 20 a minute). */
    readonly routeLimits: ClearableStore;
    /** The open ready checks (RDY-09): a scenario starts with none open. */
    readonly readyChecks: ClearableStore;
    /** The served remote configuration: reset puts the committed document back; the control replaces it. */
    readonly agentConfig: {
      replace(served: ServedAgentConfig | undefined): void;
      reset(): void;
    };
  };
  readonly hub: {
    closeAll(): void;
    /** The open site streams of an account (QUE-05): the site-streams control reads it. */
    siteStreamCount(accountId: string): number;
    /** Closes the open site streams of an account, as a dropped connection would (QUE-05, QUE-14). */
    closeSiteStreams(accountId: string): number;
  };
  readonly relay: { sweep(): Promise<void>; quiesce(): Promise<void> };
  /** The scheduled database jobs (matcher, sweeps, site-closed drops): paused, and awaited, for the length of a reset. */
  readonly background: { pause(): Promise<void>; resume(): void };
  /**
   * The room list's window and snapshots read the database with joins that lock tables in the opposite order of the truncate
   * (deadlock, 40P01): the reset pauses them, and waits for the read that is running, before it truncates.
   */
  readonly roomList: { pause(): Promise<void>; resume(): void };
  /** The pending site-closed drops: reset cancels them, after the streams close (QUE-14). */
  readonly siteClosedTimers: ClearableStore;
  /** The bus the redelivery publishes on: the one the relay and the consumers of this process share (AD-062). */
  readonly bus: EventBus;
}

/** True when the process is connected to a per-worker acceptance database on loopback (AD-045). */
function onAcceptanceDatabase(deps: TestControlDeps): boolean {
  return ACCEPTANCE_DATABASE.test(deps.database.name) && LOOPBACK_HOSTS.has(deps.database.host);
}

/**
 * What reset stops before it touches the database: the streams and the pending site-closed drops write to the database
 * when they fire, so a drop alive during the truncate holds row locks the truncate queues behind, and its next
 * statement queues behind the truncate (40P01, answered 503). Closing the streams schedules their drops, so the timers
 * are cleared after the close.
 */
export function stopLeftoverWork(deps: Pick<TestControlDeps, 'hub' | 'siteClosedTimers'>): void {
  deps.hub.closeAll();
  deps.siteClosedTimers.clear();
}

/** Every table of the API, truncated in one statement by reset (design.md § Data Models). */
const TABLES = [
  'identity.preview_sign_ins',
  'identity.sessions',
  'identity.accounts',
  'agents.pairing_codes',
  'agents.agents',
  'lobby.observations',
  'lobby.runs',
  'lobby.members',
  'lobby.rooms',
  'matchmaking.penalties',
  'platform.outbox',
] as const;

type ResetStep = 'stop' | 'quiesce' | 'truncate' | 'sequence' | 'stores' | 'sweep';

/** A session of the database that was still working when the reset gave up: what it was doing, never its data. */
const Blocker = z.object({
  state: z.string(),
  waiting: z.boolean(),
  seconds: z.number(),
  query: z.string(),
});

const ResetFailureResponse = z.object({
  error: z.literal('reset-failed'),
  step: z.string(),
  pgCode: z.string().optional(),
  blockers: z.array(Blocker).optional(),
});

/** The 503 body of a failed reset: the step and the Postgres error code only, never a message or data. */
export function resetFailure(error: unknown, step: string): z.infer<typeof ResetFailureResponse> {
  const code = typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined;
  return {
    error: 'reset-failed',
    step,
    ...(typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code) ? { pgCode: code } : {}),
  };
}

/** Constant-time comparison of the presented secret with the configured one. */
function secretMatches(presented: unknown, expected: string): boolean {
  if (typeof presented !== 'string') {
    return false;
  }
  const given = Buffer.from(presented);
  const wanted = Buffer.from(expected);
  return given.length === wanted.length && timingSafeEqual(given, wanted);
}

/**
 * How long the reset waits for the sessions of the database to finish what they are doing before it truncates. A request
 * of an agent or a site that was stopped goes on in the API after its client is gone, and `quiesce` cannot see it: it holds
 * locks the truncate needs, and the truncate and it end in a deadlock (40P01, 1 s, 503).
 */
export const QUIET_WAIT_MS = 3_000;
/** The truncate gives up on a lock after this long, always before Postgres' own deadlock check (1 s), so it never joins a cycle. */
export const TRUNCATE_LOCK_TIMEOUT_MS = 500;
const QUIET_POLL_MS = 25;

const OTHER_SESSIONS_AT_WORK = sql`
  from pg_stat_activity
  where datname = current_database()
    and pid <> pg_backend_pid()
    and backend_type = 'client backend'
    and state in ('active', 'idle in transaction', 'idle in transaction (aborted)')`;

/** Waits, up to `QUIET_WAIT_MS`, until no other session of this database is running a statement or holds a transaction. */
async function waitForQuietDatabase(db: Kysely<AppDatabase>): Promise<void> {
  const deadline = Date.now() + QUIET_WAIT_MS;
  for (;;) {
    const { rows } = await sql<{ n: number }>`select count(*)::int as n ${OTHER_SESSIONS_AT_WORK}`.execute(
      db,
    );
    if ((rows[0]?.n ?? 0) === 0 || Date.now() >= deadline) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, QUIET_POLL_MS));
  }
}

/** What the other sessions are doing, for the answer of a reset that could not take its locks (the SQL text has no values). */
async function sessionsAtWork(db: Kysely<AppDatabase>): Promise<z.infer<typeof Blocker>[]> {
  const { rows } = await sql<{ state: string; waiting: boolean; seconds: number; query: string }>`
    select state, (wait_event_type = 'Lock') as waiting,
           round(extract(epoch from (now() - coalesce(xact_start, query_start)))::numeric, 1)::float8 as seconds,
           left(regexp_replace(query, '\\s+', ' ', 'g'), 160) as query
    ${OTHER_SESSIONS_AT_WORK}
    order by xact_start nulls last
    limit 5`.execute(db);
  return rows;
}

/** Truncates every table, giving up on a lock before the deadlock check could end the wait as a deadlock. */
async function truncateAll(db: Kysely<AppDatabase>): Promise<void> {
  await db.transaction().execute(async (trx) => {
    await sql`select set_config('lock_timeout', ${`${TRUNCATE_LOCK_TIMEOUT_MS}ms`}, true)`.execute(trx);
    await sql`truncate table ${sql.raw(TABLES.join(', '))} restart identity cascade`.execute(trx);
  });
}

/** Registers the control routes. Call before the app listens. */
export function registerTestControls(app: FastifyInstance, deps: TestControlDeps): void {
  const typed = app.withTypeProvider<ZodTypeProvider>();

  // The requests of this process other than the controls: counted while they run, refused while the controls hold the API.
  const inflight = new InflightRequests();
  const isControl = (request: FastifyRequest): boolean => request.url.startsWith('/__test/');
  app.addHook('onRequest', async (request, reply) => {
    if (isControl(request)) {
      return undefined;
    }
    if (!inflight.begin(request)) {
      return reply.code(503).send({ error: 'resetting' });
    }
    // Every way a request ends (a response, a client that left, a socket that closed) uncounts it, once.
    const end = (): void => inflight.end(request);
    reply.raw.once('close', end);
    return undefined;
  });
  app.addHook('onResponse', async (request) => {
    inflight.end(request);
  });
  app.addHook('onRequestAbort', async (request) => {
    inflight.end(request);
  });

  const requireSecret = async (
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<FastifyReply | undefined> => {
    if (!secretMatches(request.headers[TEST_CONTROL_HEADER], deps.secret)) {
      return reply.code(403).send({ error: 'forbidden' });
    }
    return undefined;
  };

  /**
   * Stops everything this process starts by itself, and waits for what is running, so that nothing of it can hold a lock
   * the truncate needs (40P01). The acceptance stack runs two APIs on one database: each must be quiet before either
   * truncates, so `quiesce` is a route of its own.
   */
  const quiesceWork = async (setStep: (step: ResetStep) => void): Promise<void> => {
    // A request of the last scenario still in the API is idle between its statements, so the database's quiet wait cannot
    // see it: refuse new ones, and wait (bounded) for the ones running, before anything else (55P03 at the truncate).
    inflight.refuse();
    stopLeftoverWork(deps);
    await inflight.whenIdle(QUIET_WAIT_MS);
    // A drain still running from the last scenario holds locks the truncate needs (see OutboxRelay.quiesce).
    setStep('quiesce');
    // The clock advance of the last scenario started jobs that outlive its step: stop them, and wait for the ones
    // that are writing, before the truncate (they would hold locks it queues behind: 40P01).
    await deps.roomList.pause();
    await deps.background.pause();
    await deps.relay.quiesce();
  };
  const resumeWork = (): void => {
    inflight.admit();
    deps.background.resume();
    deps.roomList.resume();
  };
  /** True from `/__test/quiesce` to `/__test/resume`: the reset in between leaves the API paused for the caller to resume. */
  let held = false;

  typed.post(
    '/__test/quiesce',
    {
      preHandler: [requireSecret],
      schema: { response: { 204: z.null(), 403: ErrorResponse, 503: ResetFailureResponse } },
    },
    async (request, reply) => {
      if (!onAcceptanceDatabase(deps)) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      let step: ResetStep = 'stop';
      try {
        await quiesceWork((next) => {
          step = next;
        });
        held = true;
      } catch (error) {
        request.log.error({ message: (error as Error).message }, 'acceptance quiesce failed');
        // A quiesce that fails after an earlier one leaves nothing held: the next reset resumes the API as it ends.
        held = false;
        resumeWork();
        return reply.code(503).send(resetFailure(error, step));
      }
      return reply.code(204).send(null);
    },
  );

  typed.post(
    '/__test/resume',
    {
      preHandler: [requireSecret],
      schema: { response: { 204: z.null(), 403: ErrorResponse } },
    },
    async (_request, reply) => {
      if (!onAcceptanceDatabase(deps)) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      held = false;
      resumeWork();
      return reply.code(204).send(null);
    },
  );

  typed.post(
    '/__test/reset',
    {
      preHandler: [requireSecret],
      schema: { response: { 204: z.null(), 403: ErrorResponse, 503: ResetFailureResponse } },
    },
    async (request, reply) => {
      if (!onAcceptanceDatabase(deps)) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      // Quiesced by the caller (every API of the stack before the first truncate): the caller resumes them after the last.
      const quiescedBefore = held;
      let step: ResetStep = 'stop';
      try {
        await quiesceWork((next) => {
          step = next;
        });
        step = 'truncate';
        await waitForQuietDatabase(deps.db);
        await truncateAll(deps.db);
        step = 'sequence';
        await sql`alter sequence lobby.game_name_seq restart with 1`.execute(deps.db);
        step = 'stores';
        deps.stores.presence.clear();
        deps.stores.rateLimits.clear();
        deps.stores.tokenCache.clear();
        deps.stores.queue.clear();
        deps.stores.joins.clear();
        deps.stores.roomCreations.clear();
        deps.stores.routeLimits.clear();
        deps.stores.readyChecks.clear();
        deps.stores.agentConfig.reset();
        step = 'sweep';
        await deps.relay.sweep();
      } catch (error) {
        // Test controls only: names the database error (40P01 deadlock, 55P03 lock timeout…) a bare 503 hides.
        const code = (error as { code?: unknown }).code;
        request.log.error({ errorCode: code, message: (error as Error).message }, 'acceptance reset failed');
        const failure = resetFailure(error, step);
        // A lock that could not be taken names who holds it, while it still does: the next failure explains itself.
        const blockers = step === 'truncate' ? await sessionsAtWork(deps.db).catch(() => []) : [];
        return reply.code(503).send(blockers.length > 0 ? { ...failure, blockers } : failure);
      } finally {
        if (!quiescedBefore) {
          resumeWork();
        }
      }
      return reply.code(204).send(null);
    },
  );

  typed.post(
    '/__test/clock',
    {
      preHandler: [requireSecret],
      schema: {
        body: z.object({ advanceMs: z.number().int().min(0).max(MAX_ADVANCE_MS) }),
        response: { 204: z.null(), 403: ErrorResponse },
      },
    },
    async (request, reply) => {
      deps.clock.advance(request.body.advanceMs);
      return reply.code(204).send(null);
    },
  );

  // QUE-05 (acceptance): the site streams of one account. The browser's own close is not reliable enough to wait on, so a
  // scenario that says "has closed the site" closes them here, through the same path a dropped connection takes.
  typed.get(
    '/__test/site-streams/:accountId',
    {
      preHandler: [requireSecret],
      schema: {
        params: z.object({ accountId: z.string().min(1) }),
        response: { 200: z.object({ open: z.number().int().min(0) }), 403: ErrorResponse },
      },
    },
    async (request, reply) => {
      return reply.code(200).send({ open: deps.hub.siteStreamCount(request.params.accountId) });
    },
  );

  typed.post(
    '/__test/site-streams/:accountId/close',
    {
      preHandler: [requireSecret],
      schema: {
        params: z.object({ accountId: z.string().min(1) }),
        response: { 200: z.object({ closed: z.number().int().min(0) }), 403: ErrorResponse },
      },
    },
    async (request, reply) => {
      return reply.code(200).send({ closed: deps.hub.closeSiteStreams(request.params.accountId) });
    },
  );

  // RCF-05, RCF-06 (acceptance): what `GET /v1/agents/config` serves, as raw text. A scenario needs a value outside its
  // range, an unknown field or a body that is not JSON, none of which the committed file may hold. `body: null` serves
  // nothing (404); `version` is the version the ETag names. Reset puts the committed document back.
  typed.put(
    '/__test/agent-config',
    {
      preHandler: [requireSecret],
      schema: {
        body: z.object({
          version: z.number().int().min(1).max(2147483647).optional(),
          body: z.string().max(MAX_AGENT_CONFIG_TEXT).nullable(),
        }),
        response: { 204: z.null(), 403: ErrorResponse },
      },
    },
    async (request, reply) => {
      // Like reset: only on a per-worker acceptance database on loopback (AD-045), never on any other database.
      if (!onAcceptanceDatabase(deps)) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const { body, version } = request.body;
      deps.stores.agentConfig.replace(
        body === null ? undefined : servedConfigOf(version ?? 1, body, digestOf(body)),
      );
      return reply.code(204).send(null);
    },
  );

  // AD-062: the relay's at-least-once redelivery, on demand. The real consumers run on the bus, so a repeated match
  // must not make a second room (AWS-20). Guards run in reset's order, before the outbox is read.
  typed.post(
    '/__test/redeliver-match-formed',
    {
      preHandler: [requireSecret],
      schema: { response: { 204: z.null(), 403: ErrorResponse, 404: ErrorResponse } },
    },
    async (_request, reply) => {
      if (!onAcceptanceDatabase(deps)) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const row = await deps.db
        .selectFrom('platform.outbox')
        .select(['id', 'event_type', 'payload'])
        .where('event_type', '=', 'MatchFormed')
        .orderBy('id', 'desc')
        .limit(1)
        .executeTakeFirst();
      if (row === undefined) {
        return reply.code(404).send({ error: 'no-match' });
      }
      // The same call the relay makes in its #publish (outbox-relay.ts): the original outbox id and the stored payload.
      const event = { type: row.event_type, payload: row.payload } as AnyDomainEvent;
      await deps.bus.publish({ kind: 'durable', id: BigInt(row.id), event });
      return reply.code(204).send(null);
    },
  );

  // room-list (acceptance): rooms of any kind, listed or not, and changes to them. A room opens from a match only (the queue), and
  // joining one past the queue is `open-rooms`, so a scenario that needs a room with a free slot, in a region, on a ladder, seeds
  // it here. The rows are the ones the room's use cases write, with members who are not accounts of the platform. Each call then
  // announces the room on the bus as the relay would after a commit, so the room list's window starts.
  const RoomKind = z.object({
    region: z.enum(['americas', 'europe', 'asia']).default('americas'),
    activity: z
      .enum(['baal', 'chaos', 'cows', 'tz', 'heralds', 'duel1v1', 'duel2v2', 'arena6'])
      .default('baal'),
    difficulty: z.enum(['normal', 'nightmare', 'hell']).default('hell'),
    ladder: z.enum(['sc-ladder', 'sc-nonladder', 'hc-ladder', 'hc-nonladder']).default('sc-ladder'),
    era: z.enum(['lod', 'rotw', 'classic']).default('lod'),
    members: z.number().int().min(0).max(8),
    stage: z.enum(['formed', 'awaiting_host', 'created', 'active', 'closed', 'expired']).default('created'),
    /** How long ago the room opened, in seconds: the list is oldest first. */
    ageSeconds: z.number().int().min(0).max(86_400).default(0),
    /** A room opened before rooms kept their facts: no region, ladder, era or capacity. */
    legacy: z.boolean().default(false),
  });
  const RoomMade = z.object({ roomId: z.string(), gameName: z.string() });
  const CAPACITY = {
    duel1v1: 2,
    duel2v2: 4,
    arena6: 6,
    baal: 8,
    chaos: 8,
    cows: 8,
    tz: 8,
    heralds: 8,
  } as const;
  const DIFFICULTY_CODE = { normal: 'n', nightmare: 'm', hell: 'h' } as const;

  /** Announces the room's current stage and members on the bus, as the relay does after a commit. */
  const announceRoom = async (roomId: string): Promise<boolean> => {
    const room = await deps.db
      .selectFrom('lobby.rooms')
      .select(['stage'])
      .where('id', '=', roomId)
      .executeTakeFirst();
    if (room === undefined) {
      return false;
    }
    const members = await deps.db
      .selectFrom('lobby.members')
      .select(['account_id', 'character_id', 'join_order', 'role'])
      .where('room_id', '=', roomId)
      .where('left_at', 'is', null)
      .orderBy('join_order')
      .execute();
    await deps.bus.publish({
      kind: 'transient',
      event: {
        type: 'RoomStageChanged',
        payload: {
          roomId,
          stage: room.stage,
          members: members.map((member) => ({
            accountId: member.account_id,
            characterId: member.character_id,
            joinOrder: member.join_order,
            role: member.role,
          })),
        },
      },
    });
    return true;
  };

  typed.post(
    '/__test/rooms',
    {
      preHandler: [requireSecret],
      schema: { body: RoomKind, response: { 201: RoomMade, 403: ErrorResponse } },
    },
    async (request, reply) => {
      if (!onAcceptanceDatabase(deps)) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const kind = request.body;
      const mode = kind.activity.startsWith('duel') || kind.activity === 'arena6' ? 'pvp' : 'leveling';
      const activity = mode === 'pvp' ? 'pvp' : kind.activity;
      const roomId = randomUUID();
      const opened = new Date(deps.clock.now().getTime() - kind.ageSeconds * 1000);
      const next = await sql<{ n: string }>`select nextval('lobby.game_name_seq')::text as n`.execute(
        deps.db,
      );
      const gameName = `mm${activity}${DIFFICULTY_CODE[kind.difficulty]}-${next.rows[0]?.n ?? '0'}`;
      const hostAccountId = randomUUID();
      await deps.db
        .insertInto('lobby.rooms')
        .values({
          id: roomId,
          match_id: randomUUID(),
          mode,
          activity,
          difficulty: kind.difficulty,
          host_account_id: hostAccountId,
          stage: kind.stage,
          current_run: 1,
          created_at: opened,
          awaiting_since: kind.stage === 'awaiting_host' ? opened : null,
          closed_at: kind.stage === 'closed' || kind.stage === 'expired' ? deps.clock.now() : null,
          region: kind.legacy ? null : kind.region,
          ladder: kind.legacy ? null : kind.ladder,
          era: kind.legacy ? null : kind.era,
          capacity: kind.legacy ? null : CAPACITY[kind.activity],
        })
        .execute();
      await deps.db
        .insertInto('lobby.runs')
        .values({ room_id: roomId, number: 1, game_name: gameName, opened_at: opened })
        .execute();
      // A room has a host while it has a member: a room with no members is made with one host row that has already left.
      const rows = Array.from({ length: Math.max(1, kind.members) }, (_, index) => ({
        room_id: roomId,
        account_id: index === 0 ? hostAccountId : randomUUID(),
        character_id: null,
        role: index === 0 ? ('host' as const) : ('member' as const),
        join_order: index + 1,
        confirmed_run: null,
        elsewhere_run: null,
        left_at: kind.members === 0 ? deps.clock.now() : null,
      }));
      await deps.db.insertInto('lobby.members').values(rows).execute();
      await announceRoom(roomId);
      return reply.code(201).send({ roomId, gameName });
    },
  );

  typed.post(
    '/__test/rooms/:id',
    {
      preHandler: [requireSecret],
      schema: {
        params: z.object({ id: z.uuid() }),
        body: z.object({
          members: z.number().int().min(1).max(8).optional(),
          stage: z.enum(['formed', 'awaiting_host', 'created', 'active', 'closed', 'expired']).optional(),
        }),
        response: { 204: z.null(), 403: ErrorResponse, 404: ErrorResponse },
      },
    },
    async (request, reply) => {
      if (!onAcceptanceDatabase(deps)) {
        return reply.code(403).send({ error: 'forbidden' });
      }
      const roomId = request.params.id;
      const { members, stage } = request.body;
      if (stage !== undefined) {
        const over = stage === 'closed' || stage === 'expired';
        const changed = await deps.db
          .updateTable('lobby.rooms')
          .set({ stage, closed_at: over ? deps.clock.now() : null })
          .where('id', '=', roomId)
          .executeTakeFirst();
        if (changed.numUpdatedRows === 0n) {
          return reply.code(404).send({ error: 'no-room' });
        }
      }
      if (members !== undefined) {
        const held = await deps.db
          .selectFrom('lobby.members')
          .select(['account_id', 'join_order'])
          .where('room_id', '=', roomId)
          .where('left_at', 'is', null)
          .orderBy('join_order')
          .execute();
        if (members > held.length) {
          const top = await deps.db
            .selectFrom('lobby.members')
            .select((eb) => eb.fn.max('join_order').as('top'))
            .where('room_id', '=', roomId)
            .executeTakeFirst();
          const first = (top?.top ?? 0) + 1;
          await deps.db
            .insertInto('lobby.members')
            .values(
              Array.from({ length: members - held.length }, (_, index) => ({
                room_id: roomId,
                account_id: randomUUID(),
                character_id: null,
                role: 'member' as const,
                join_order: first + index,
                confirmed_run: null,
                elsewhere_run: null,
                left_at: null,
              })),
            )
            .execute();
        } else {
          // The newest members leave first; the host, the lowest join order, stays.
          for (const leaving of held.slice(members).reverse()) {
            await deps.db
              .updateTable('lobby.members')
              .set({ left_at: deps.clock.now() })
              .where('room_id', '=', roomId)
              .where('account_id', '=', leaving.account_id)
              .execute();
          }
        }
      }
      if (!(await announceRoom(roomId))) {
        return reply.code(404).send({ error: 'no-room' });
      }
      return reply.code(204).send(null);
    },
  );
}
