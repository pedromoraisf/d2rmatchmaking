import { trace } from '@opentelemetry/api';
import { D2R_GUARD_REASON } from '@d2rmm/telemetry';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { AgentVersion, type AgentsPort } from '../../modules/agents/index.ts';
import type { IdentityPort } from '../../modules/identity/index.ts';
import type { Cancel, Clock, Scheduler } from '../../shared-kernel/index.ts';
import { RelayLimiter } from './relay-limiter.ts';
import { createRouteLimit, PREVIEW_SIGN_IN_LIMIT, STREAM_LIMIT } from './route-limit.ts';

declare module 'fastify' {
  interface FastifyRequest {
    /** Set by `requireAgent`: the agent that presented a valid bearer token. */
    agentId?: string;
    /** Set by `requireAgentOrSite` on the bearer path: the account the agent belongs to (the relay's budget key). */
    agentAccountId?: string;
    /** Set by `requireSession`: the account of a valid session cookie. */
    accountId?: string;
    /** Set by `requireSession`: when the session cookie stops being valid (the stream hub closes at this instant). */
    sessionExpiresAt?: Date;
  }
}

/** The session cookie name (design.md § Identity module: `__Host-`, host-only, never a `Domain` attribute). */
export const SESSION_COOKIE = '__Host-d2rmm_session';

export interface GuardDeps {
  readonly identity: IdentityPort;
  readonly agents: AgentsPort;
  /** `AGENT_MIN_VERSION`, a semantic version (AD-043). */
  readonly agentMinVersion: string;
  /** `SITE_ORIGIN`, the exact origin of the site. */
  readonly siteOrigin: string;
  /** The clock of the relay's lookup bucket. */
  readonly clock: Clock;
  /**
   * A second origin the write guards accept beside `siteOrigin`: the preview sign-in mode's feature previews (preview-writes
   * PVW-01, PVW-02). `main/` builds it from the mode's domain; absent, no other origin is accepted (PVW-04).
   */
  readonly allowsOrigin?: ((origin: string) => boolean) | undefined;
}

export type Guard = (request: FastifyRequest, reply: FastifyReply) => Promise<FastifyReply | undefined>;

export interface Guards {
  readonly requireAgentVersion: Guard;
  readonly requireAgent: Guard;
  readonly requireSession: Guard;
  readonly requireSameOrigin: Guard;
  readonly requireAgentOrSite: Guard;
  /** After the session guard on `GET /v1/agents/me`: 60 requests a minute per account (UPK-02). */
  readonly limitAgentStatus: Guard;
  /** After the guard of a ready-check route: 60 requests a minute per account, agent or site alike (UPK-03). */
  readonly limitReadyCheck: Guard;
  /** After the session guard of `GET /v1/rooms`: 60 reads a minute per account (stream-budget SBG-06). */
  readonly limitRoomList: Guard;
  /** After the stream's own authentication: 10 connections a minute for each account's site streams and for each agent's (SBG-06). */
  readonly limitStream: Guard;
  /** Before a preview sign-in starts: 20 a minute per client address (PSI-06 sweep guard, spec threats). */
  readonly limitPreviewStart: Guard;
  /** Before a preview sign-in code is exchanged: 20 a minute per client address. */
  readonly limitPreviewExchange: Guard;
  /** The route limiter's windows, which the acceptance reset empties so a scenario starts with none counted. */
  readonly routeLimits: { clear(): void };
  /** Sweeps the route limiter's stale keys every 30 s until the returned function is called. `main/` starts it (UPK-02, UPK-03). */
  watchRouteLimits(scheduler: Scheduler): Cancel;
}

const LOOKUPS_PER_SECOND = 10;
const LOOKUPS_IN_FLIGHT = 3;

/**
 * The relay's lookup bucket (design § Relay route, AD-097): a credential that misses the cache, and every session lookup
 * (sessions have no cache), takes one token of 10 a second and one of 3 lookups in flight. An empty bucket answers 429.
 */
class LookupBucket {
  readonly #clock: Clock;
  #tokens = LOOKUPS_PER_SECOND;
  #refilledAt: number;
  #inFlight = 0;

  constructor(clock: Clock) {
    this.#clock = clock;
    this.#refilledAt = clock.now().getTime();
  }

  /** Takes a token and a slot, or answers false with nothing taken. Release the slot when the lookup settles. */
  take(): boolean {
    this.#refill();
    if (this.#tokens < 1 || this.#inFlight >= LOOKUPS_IN_FLIGHT) {
      return false;
    }
    this.#tokens -= 1;
    this.#inFlight += 1;
    return true;
  }

  release(): void {
    this.#inFlight -= 1;
  }

  #refill(): void {
    const now = this.#clock.now().getTime();
    const earned = ((now - this.#refilledAt) * LOOKUPS_PER_SECOND) / 1000;
    this.#tokens = Math.min(LOOKUPS_PER_SECOND, this.#tokens + earned);
    this.#refilledAt = now;
  }
}

/** The value of the session cookie in a `Cookie` header, or undefined when absent or empty. */
export function sessionCookieValue(cookieHeader: string | undefined): string | undefined {
  if (cookieHeader === undefined) {
    return undefined;
  }
  for (const pair of cookieHeader.split(';')) {
    const trimmed = pair.trim();
    if (trimmed.startsWith(`${SESSION_COOKIE}=`)) {
      const value = trimmed.slice(SESSION_COOKIE.length + 1);
      return value === '' ? undefined : value;
    }
  }
  return undefined;
}

function bearerToken(authorization: string | undefined): string | undefined {
  const match = /^Bearer (\S+)$/i.exec(authorization ?? '');
  return match?.[1];
}

/** Why a guard refused a request: a closed set of codes, never a value taken from the request (preview-writes PVW-06). */
export type GuardReason =
  | 'origin-mismatch'
  | 'not-json'
  | 'no-credential'
  | 'bad-bearer'
  | 'agent-unknown'
  | 'session-unknown'
  | 'throttled';

/** Records the reason of a refusal on the active span and in one `info` line: the code alone, no header, origin or token. */
function noteRefusal(request: FastifyRequest, reason: GuardReason): void {
  trace.getActiveSpan()?.setAttribute(D2R_GUARD_REASON, reason);
  request.log.info({ reason }, 'guard refused the request');
}

function isJsonMediaType(contentType: string | undefined): boolean {
  return contentType?.split(';')[0]?.trim().toLowerCase() === 'application/json';
}

/**
 * The Fastify preHandlers of the HTTP surface (design.md § Platform, guards). Each one answers and stops the chain
 * with `return reply.send(...)`, or lets the request continue by returning nothing.
 */
export function createGuards(deps: GuardDeps): Guards {
  const minimumVersion = AgentVersion.parse(deps.agentMinVersion);
  if (!minimumVersion.ok) {
    throw new Error('AGENT_MIN_VERSION must be a semantic version');
  }
  const minimum = minimumVersion.value;
  /** The site's own origin, or a feature preview the composition root trusts (PVW-01 to PVW-04). */
  const originAllowed = (origin: string | undefined): boolean =>
    origin !== undefined && (origin === deps.siteOrigin || (deps.allowsOrigin?.(origin) ?? false));
  const lookups = new LookupBucket(deps.clock);
  const routeLimiter = new RelayLimiter(deps.clock);
  const accountOf = (request: FastifyRequest): string | undefined =>
    request.agentAccountId ?? request.accountId;

  /** The client address the API sees. Behind the Pages proxy that is the proxy's egress address, so the limit is coarse. */
  const ipOf = (request: FastifyRequest): string | undefined => request.ip;

  /** One agent lookup through the bucket: a miss asks the gate first. `throttled` when the gate refused. */
  async function lookupAgent(
    token: string,
  ): Promise<Awaited<ReturnType<AgentsPort['authenticateAgent']>> | 'throttled'> {
    let slot = false;
    try {
      const result = await deps.agents.authenticateAgent(token, {
        beforeLookup: () => {
          slot = lookups.take();
          return slot;
        },
      });
      return result.ok === false && result.error === 'throttled' ? 'throttled' : result;
    } finally {
      if (slot) {
        lookups.release();
      }
    }
  }

  /** One session lookup through the bucket (no cache, so every session lookup takes a token). */
  async function lookupSession(token: string) {
    if (!lookups.take()) {
      return 'throttled' as const;
    }
    try {
      return await deps.identity.authenticateSession(token);
    } finally {
      lookups.release();
    }
  }

  return {
    limitAgentStatus: createRouteLimit(routeLimiter, deps.clock, 'agent-status', accountOf),
    limitReadyCheck: createRouteLimit(routeLimiter, deps.clock, 'ready-check', accountOf),
    limitRoomList: createRouteLimit(routeLimiter, deps.clock, 'room-list', accountOf),
    limitPreviewStart: createRouteLimit(
      routeLimiter,
      deps.clock,
      'preview-start',
      ipOf,
      PREVIEW_SIGN_IN_LIMIT,
    ),
    limitPreviewExchange: createRouteLimit(
      routeLimiter,
      deps.clock,
      'preview-exchange',
      ipOf,
      PREVIEW_SIGN_IN_LIMIT,
    ),
    limitStream: createRouteLimit(
      routeLimiter,
      deps.clock,
      'stream',
      // A site stream counts for its account, an agent stream for its agent: the agent guard knows the agent, not the account.
      (request) => (request.agentId === undefined ? request.accountId : `agent:${request.agentId}`),
      STREAM_LIMIT,
    ),
    routeLimits: { clear: () => routeLimiter.clear() },
    watchRouteLimits: (scheduler) => routeLimiter.watch(scheduler),

    /** Every agent route: no header, a value that is not a semantic version, or one below the minimum → 426 (AWS-12). */
    async requireAgentVersion(request, reply) {
      const header = request.headers['x-agent-version'];
      const version = typeof header === 'string' ? AgentVersion.parse(header) : undefined;
      if (version === undefined || !version.ok || version.value.isBelow(minimum)) {
        return reply.code(426).send({ error: 'upgrade-required' });
      }
      return undefined;
    },

    /** Agent routes: a bearer token of an active agent → `request.agentId`; anything else → 401. Cookies are ignored. */
    async requireAgent(request, reply) {
      const token = bearerToken(request.headers.authorization);
      const identity = token === undefined ? undefined : await deps.agents.authenticateAgent(token);
      if (identity === undefined || !identity.ok) {
        return reply.code(401).send({ error: 'unauthenticated' });
      }
      request.agentId = identity.value.agentId;
      return undefined;
    },

    /** Site routes: a valid session cookie → `request.accountId`. An Authorization header on a site route is 401. */
    async requireSession(request, reply) {
      if (request.headers.authorization !== undefined) {
        noteRefusal(request, 'bad-bearer');
        return reply.code(401).send({ error: 'unauthenticated' });
      }
      const token = sessionCookieValue(request.headers.cookie);
      const session = token === undefined ? undefined : await deps.identity.authenticateSession(token);
      if (session === undefined || !session.ok) {
        noteRefusal(request, token === undefined ? 'no-credential' : 'session-unknown');
        return reply.code(401).send({ error: 'unauthenticated' });
      }
      request.accountId = session.value.accountId;
      request.sessionExpiresAt = session.value.expiresAt;
      return undefined;
    },

    /**
     * Non-GET routes: the `Origin` must equal `SITE_ORIGIN` and the body must be JSON, else 403 (CSRF, ADR 012). The
     * API sends no CORS headers, so a cross-origin request never reaches a handler.
     */
    async requireSameOrigin(request, reply) {
      if (request.method === 'GET' || request.method === 'HEAD') {
        return undefined;
      }
      if (!originAllowed(request.headers.origin)) {
        noteRefusal(request, 'origin-mismatch');
        return reply.code(403).send({ error: 'forbidden' });
      }
      if (!isJsonMediaType(request.headers['content-type'])) {
        noteRefusal(request, 'not-json');
        return reply.code(403).send({ error: 'forbidden' });
      }
      return undefined;
    },

    /**
     * The relay route's guard (design § Relay route, AD-099). An `Authorization` header selects the bearer path and the
     * cookie is never read on it; otherwise the session cookie. No credential, or an empty cookie, is `401`. A lookup the
     * bucket refuses is `429` with `Retry-After: 1`. A valid session whose `Origin` is not exactly the site origin is
     * `403`. The minimum agent version is not applied here, so old agents' spans are still accepted.
     */
    async requireAgentOrSite(request, reply) {
      if (request.headers.authorization !== undefined) {
        const token = bearerToken(request.headers.authorization);
        if (token === undefined) {
          noteRefusal(request, 'bad-bearer');
          return reply.code(401).send({ error: 'unauthenticated' });
        }
        const identity = await lookupAgent(token);
        if (identity === 'throttled') {
          noteRefusal(request, 'throttled');
          return reply.code(429).header('retry-after', '1').send({ error: 'rate-limited' });
        }
        if (!identity.ok) {
          noteRefusal(request, 'agent-unknown');
          return reply.code(401).send({ error: 'unauthenticated' });
        }
        request.agentId = identity.value.agentId;
        request.agentAccountId = identity.value.accountId;
        return undefined;
      }
      const token = sessionCookieValue(request.headers.cookie);
      if (token === undefined) {
        noteRefusal(request, 'no-credential');
        return reply.code(401).send({ error: 'unauthenticated' });
      }
      const session = await lookupSession(token);
      if (session === 'throttled') {
        noteRefusal(request, 'throttled');
        return reply.code(429).header('retry-after', '1').send({ error: 'rate-limited' });
      }
      if (!session.ok) {
        noteRefusal(request, 'session-unknown');
        return reply.code(401).send({ error: 'unauthenticated' });
      }
      if (!originAllowed(request.headers.origin)) {
        noteRefusal(request, 'origin-mismatch');
        return reply.code(403).send({ error: 'forbidden' });
      }
      request.accountId = session.value.accountId;
      request.sessionExpiresAt = session.value.expiresAt;
      return undefined;
    },
  };
}
