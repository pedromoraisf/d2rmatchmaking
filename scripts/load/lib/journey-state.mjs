// The state machine of one iteration of a virtual player (design.md § Pure rules, § k6 journey; LB-04, LB-05, LB-08).
//
// This file runs inside k6 as well as under Node, so it is a plain ES module with NO import at all: no Node module and no
// k6 module. It holds no clock; every transition takes the time from the caller, in milliseconds on the caller's clock.
// It avoids optional chaining and object spread so the k6 bundler needs nothing beyond ES2015.
//
// An iteration: `start()` (a new iteration waits for its match) -> `onAssigned` (the site stream's `room.assigned`) ->
// `onObservationSent` (the observation is posted) -> `onCreated` (the `created` frame of that room). Without that frame
// TIMEOUT_MS after the observation the iteration is `timed-out` with one error. A timer cannot run while a stream is open
// (design.md Revision 1, AD-121), so the rule is evaluated where a frame or the end of the stream arrives: `onCreated` and
// `onAssigned` settle a stale observation they receive, `onTick` and `onClose` settle it on the caller's clock, and the
// caller tallies each new error at `observedAt`, the time of its observation. A non-2xx answer to a journey request is an
// error of the iteration (`onStatus`). Every transition returns the next state; a settled state carries its `observedAt`,
// the latency of the iteration (created minus observation) and its error count.

export const TIMEOUT_MS = 5000;

/** The alphabet of an error kind: letters, digits, `:` and `-`. Any other kind is folded into `other` (AD-124). */
const KIND_PATTERN = /^[A-Za-z0-9:-]+$/u;

/**
 * The kind of an error that a non-2xx answer of a journey route gives: its status and its route (AD-124).
 * @param {number} status
 * @param {string} route
 * @returns {string}
 */
export function statusKind(status, route) {
  return 'status:' + String(status) + ':route:' + route;
}

/**
 * A kind inside the alphabet, or `other` for anything else (a space, an underscore, an empty name).
 * @param {string} name
 * @returns {string}
 */
export function kindOf(name) {
  return KIND_PATTERN.test(String(name)) ? String(name) : 'other';
}

/**
 * The idempotency key of one observation: the player's name and the room of the assignment, so the key is unique per room.
 * The API keeps the first observation of a repeated (agent, key) and stores nothing for a later one; a key counted per step
 * would repeat for a player that a later step reuses, and that room would never get its created frame. A room is new for
 * every match, so its key is new too. Plain ES2015, as the rest of this module.
 * @param {string} playerName
 * @param {string} roomId
 * @returns {string} at most 64 characters for a name of 16 and a room id of 36
 */
export function observationKeyOf(playerName, roomId) {
  return String(playerName) + '-' + String(roomId);
}

/**
 * The quarter of the step's players that a player index belongs to: 0 for the first quarter, 3 for the last (AD-124).
 * @param {number} index an index from 0 to count - 1
 * @param {number} count the players of the step
 * @returns {0 | 1 | 2 | 3}
 */
export function quarterOf(index, count) {
  if (!Number.isInteger(index) || index < 0 || index >= count) {
    throw new TypeError(`a player index is an integer from 0 to ${count - 1}, got ${String(index)}`);
  }
  return Math.floor((index * 4) / count);
}

/**
 * A new iteration, waiting for the `room.assigned` frame of its match. `lastErrorKind` names the kind of the error that the
 * last transition added (null while there is none).
 * @returns {{ phase: string, roomId: string | null, assignedAt: number | null, observedAt: number | null, latencyMs: number | null, errors: number, lastErrorKind: string | null }}
 */
export function start() {
  return {
    phase: 'waiting-assigned',
    roomId: null,
    assignedAt: null,
    observedAt: null,
    latencyMs: null,
    errors: 0,
    lastErrorKind: null,
  };
}

/**
 * The `room.assigned` frame of the iteration's match. The first frame with a room id counts; others change nothing. A
 * stale observation that this frame finds is settled first: the `timed-out` state comes back with its one error.
 * @param {object} state
 * @param {{ roomId?: unknown }} frame
 * @param {number} nowMs
 */
export function onAssigned(state, frame, nowMs) {
  checkTime(nowMs);
  if (isStale(state, nowMs)) return timedOut(state, 'created-late');
  if (state.phase !== 'waiting-assigned' || state.assignedAt !== null) return state;
  if (!frame || typeof frame.roomId !== 'string' || frame.roomId === '') return state;
  return withFields(state, { roomId: frame.roomId, assignedAt: nowMs });
}

/**
 * The observation has been sent (its request left, whatever its answer). Only after an assignment.
 * @param {object} state
 * @param {number} nowMs
 */
export function onObservationSent(state, nowMs) {
  checkTime(nowMs);
  if (state.phase !== 'waiting-assigned' || state.assignedAt === null) return state;
  return withFields(state, { phase: 'observed', observedAt: nowMs });
}

/**
 * The `created` frame of the room. Its latency is the time since the observation; a frame at or after TIMEOUT_MS is too
 * late and the iteration times out instead.
 * @param {object} state
 * @param {number} nowMs
 */
export function onCreated(state, nowMs) {
  checkTime(nowMs);
  if (state.phase !== 'observed') return state;
  const elapsed = nowMs - state.observedAt;
  if (elapsed >= TIMEOUT_MS) return timedOut(state, 'created-late');
  return withFields(state, { phase: 'created', latencyMs: elapsed });
}

/**
 * The clock moved on: an observed iteration with no `created` frame TIMEOUT_MS after its observation times out.
 * @param {object} state
 * @param {number} nowMs
 */
export function onTick(state, nowMs) {
  checkTime(nowMs);
  return isStale(state, nowMs) ? timedOut(state, 'created-late') : state;
}

/**
 * The stream closed at `nowMs`: an observation still pending TIMEOUT_MS or more after its observation times out (one error,
 * tallied by the caller at `observedAt`). A younger observation, no observation, or a settled state is returned unchanged.
 * @param {object} state
 * @param {number} nowMs
 */
export function onClose(state, nowMs) {
  checkTime(nowMs);
  return isStale(state, nowMs) ? timedOut(state, 'pending-at-close') : state;
}

/**
 * A journey request of the iteration was answered. A non-2xx status is one error, of the kind of its status and its route.
 * @param {object} state
 * @param {number} status
 * @param {string} route the journey route that answered (`observation`, ...)
 */
export function onStatus(state, status, route) {
  if (!isError(status)) return state;
  return withFields(state, { errors: state.errors + 1, lastErrorKind: statusKind(status, route) });
}

/**
 * True for every status that is not 2xx: a `429` is an error (LB-04). A status of 0 (no answer) is an error too.
 * @param {number} status
 * @returns {boolean}
 */
export function isError(status) {
  return !(typeof status === 'number' && status >= 200 && status <= 299);
}

/** An observed iteration whose `created` frame is TIMEOUT_MS or more after its observation: the 5 s rule. */
function isStale(state, nowMs) {
  return state.phase === 'observed' && nowMs - state.observedAt >= TIMEOUT_MS;
}

function timedOut(state, kind) {
  return withFields(state, { phase: 'timed-out', errors: state.errors + 1, lastErrorKind: kind });
}

function withFields(state, changes) {
  return Object.assign({}, state, changes);
}

function checkTime(nowMs) {
  if (typeof nowMs !== 'number' || !isFinite(nowMs)) {
    throw new TypeError(`the time of a transition is a finite number of milliseconds, got ${String(nowMs)}`);
  }
}

/**
 * Whether the account is the host of the room a `room.assigned` frame announces: only the host's agent reads the game name
 * first (LBR-03), so the host observes at the assignment and a member observes once the room is `created`.
 * @param {{ members?: unknown }} frame
 * @param {string} accountId
 * @returns {boolean}
 */
export function isHostIn(frame, accountId) {
  const members = frame && Array.isArray(frame.members) ? frame.members : [];
  for (let position = 0; position < members.length; position += 1) {
    const member = members[position];
    if (member && member.role === 'host') return member.accountId === accountId;
  }
  return false;
}

// The bytes of each stream event type (stream-egress SEG-02). The frame is counted as the API writes it, so the sum of the
// event types plus "other" (HTTP bodies, headers, framing) is the metered total.

/** The event types the API streams (`apps/api/src/platform/stream-projection.ts`); any other name is counted as `unlisted`. */
export const EVENT_NAMES = [
  'agent.presence_changed',
  'characters.updated',
  'queue.updated',
  'ready_check.resolved',
  'ready_check.started',
  'ready_check.updated',
  'room.assigned',
  // The end of a held room for the agent of a member who left it (agent-rejoin-fix ARJ-01).
  'room.assignment_ended',
  'room.member_changed',
  'room.run_opened',
  'room.stage_changed',
  // The room list a site stream watches (room-list): the list on connect, then its changes.
  'rooms.changed',
  'rooms.snapshot',
];

/** The two streams a player holds: the site's (cookie) and the agent's (token). */
export const STREAMS = ['site', 'agent'];

/**
 * The bucket of an event name: the name itself when the API streams it, else `unlisted`.
 * @param {string} name
 * @returns {string}
 */
export function eventKeyOf(name) {
  return EVENT_NAMES.indexOf(String(name)) >= 0 ? String(name) : 'unlisted';
}

/**
 * The k6 counter of one stream and event type: `journey_event_bytes_site_room_stage_changed`.
 * @param {'site' | 'agent'} stream
 * @param {string} name an event name, or `unlisted`
 * @returns {string}
 */
export function eventCounterName(stream, name) {
  return 'journey_event_bytes_' + stream + '_' + eventKeyOf(name).replace(/\./g, '_');
}

/**
 * The UTF-8 length of a text, without TextEncoder (plain ES2015: k6 and Node run this file).
 * @param {string} text
 * @returns {number}
 */
export function utf8Length(text) {
  let bytes = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      i += 1;
    } else bytes += 3;
  }
  return bytes;
}

/**
 * The bytes of one server-sent event frame as written on the wire: `event: <name>`, `data: <data>`, and the blank line.
 * @param {string} name
 * @param {string} data
 * @returns {number}
 */
export function frameBytes(name, data) {
  return utf8Length('event: ' + String(name) + '\ndata: ' + String(data) + '\n\n');
}

/**
 * How often the site reads an online agent's presence, in seconds: 12 reads an hour (stream-egress SEG-05, SEG-06). The
 * journey makes the same reads, so the metered bytes include them; the site's constant is checked against this one.
 */
export const PRESENCE_EVERY_SECONDS = 300;

// The HTTP bytes of each route group (stream-budget SBG-01): what the API answers to the journey's requests, headers and
// body, counted where k6 reads the answer. The rest of the metered "other" bytes is the stream's own overhead (keep-alive
// comments, response head, chunk framing).

/** The route groups of the journey's HTTP calls; any other route is counted as `other`. */
export const ROUTE_GROUPS = ['characters', 'queue', 'ready-check', 'lobby-room', 'agents', 'rooms', 'other'];

const GROUP_OF_ROUTE = {
  'characters-register': 'characters',
  'characters-list': 'characters',
  'characters-declare': 'characters',
  me: 'characters',
  'queue-join': 'queue',
  'ready-check-accept': 'ready-check',
  'room-close': 'lobby-room',
  observation: 'lobby-room',
  heartbeat: 'agents',
  presence: 'agents',
  rooms: 'rooms',
};

/**
 * The route group of a journey route name (`queue-join` is `queue`), `other` for a name the journey does not know.
 * @param {string} route
 * @returns {string}
 */
export function routeGroupOf(route) {
  return Object.prototype.hasOwnProperty.call(GROUP_OF_ROUTE, route) ? GROUP_OF_ROUTE[route] : 'other';
}

/**
 * The k6 counter of the header or body bytes of one route group: `journey_http_headers_ready_check`.
 * @param {'headers' | 'body'} part
 * @param {string} group
 * @returns {string}
 */
export function httpCounterName(part, group) {
  return 'journey_http_' + part + '_' + String(group).replace(/-/g, '_');
}

/**
 * The bytes of an HTTP answer's head as written: the status line, each header as `Name: value` and its line end, and the
 * blank line. k6 gives the headers as a name to value map, so a header sent twice counts as one line (a small undercount).
 * @param {{ status: number, status_text?: string, proto?: string, headers?: Record<string, string> }} res
 * @returns {number}
 */
export function httpHeaderBytes(res) {
  const proto = typeof res.proto === 'string' && res.proto !== '' ? res.proto : 'HTTP/1.1';
  const text = typeof res.status_text === 'string' ? res.status_text : '';
  let bytes = utf8Length(proto + ' ' + String(res.status) + ' ' + text) + 2;
  const headers = res.headers ?? {};
  for (const name of Object.keys(headers)) bytes += utf8Length(name + ': ' + String(headers[name])) + 2;
  return bytes + 2;
}

/**
 * The bytes of an HTTP answer's body (a string, or nothing when k6 discarded it).
 * @param {{ body?: string | null }} res
 * @returns {number}
 */
export function httpBodyBytes(res) {
  return typeof res.body === 'string' ? utf8Length(res.body) : 0;
}
