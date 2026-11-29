// stream-budget T3 (SBG-04), a spike and nothing shipped: how many bytes a stream saves when each event is compressed on
// its own connection with a flush after every event (so the event is readable at once, NFR-01). It builds the events of
// one player-hour as the load journey plays them (60 matches), writes them as frames, and compresses the hour per
// connection with gzip and with brotli. The numbers go in `.specs/features/stream-budget/measure.md`.
//
//   node scripts/load/spike-gzip.mjs
//
// The pure functions are exported for the test of the same name.
import { createServer } from 'node:http';
import { constants, createBrotliCompress, createGzip, gunzipSync } from 'node:zlib';
import { pathToFileURL } from 'node:url';

const MATCHES_PER_HOUR = 60;
const KEEP_ALIVE = ': ka\n\n';
const KEEP_ALIVES_PER_HOUR = 3600 / 25;

/** A small deterministic generator, so a run is the same every time. */
function random(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

/** A UUID-shaped id from the generator (a random one: ids do not repeat between matches, which is the hard case). */
function uuid(next) {
  const hex = () => Math.floor(next() * 16).toString(16);
  const part = (length) => Array.from({ length }, hex).join('');
  return `${part(8)}-${part(4)}-4${part(3)}-a${part(3)}-${part(12)}`;
}

/** One person of a match: the ids do not change between the events of the match (and the player's own do not change at all). */
function person(next) {
  return { accountId: uuid(next), characterId: uuid(next) };
}

function member(who, role, order, confirmed, full) {
  const base = { accountId: who.accountId, joinOrder: order, role, confirmed };
  return full ? { ...base, characterId: who.characterId, team: order === 1 ? 'a' : 'b' } : base;
}

/**
 * The frames (`{ name, data }`) of one site stream for `matches` matches, in the order a player sees them. `cut` applies
 * SBG-02 and SBG-03: a stage change lists no member except for `created`, `expired` and `closed`, and a member carries no
 * `characterId` and no `team`.
 * @param {{ matches?: number, cut?: boolean, seed?: number }} [options]
 */
export function siteFrames({ matches = MATCHES_PER_HOUR, cut = false, seed = 7 } = {}) {
  const next = random(seed);
  const frames = [];
  const push = (name, data) => frames.push({ name, data: JSON.stringify(data) });
  const self = person(next);
  for (let match = 0; match < matches; match += 1) {
    const roomId = uuid(next);
    const checkId = uuid(next);
    const full = !cut;
    const other = person(next);
    // The player hosts every other match, as the queue's oldest ticket does.
    const [first, second] = match % 2 === 0 ? [self, other] : [other, self];
    const members = (confirmedHost, confirmedGuest) => [
      member(first, 'host', 1, confirmedHost, full),
      member(second, 'member', 2, confirmedGuest, full),
    ];
    const stage = (name, listed, confirmedHost, confirmedGuest) =>
      push('room.stage_changed', {
        roomId,
        stage: name,
        members: cut && !listed ? [] : members(confirmedHost, confirmedGuest),
      });
    const joined = new Date(Date.UTC(2026, 10, 29, 12, match % 60, 0)).toISOString();
    push('queue.updated', {
      id: uuid(next),
      status: 'waiting',
      mode: 'pvp',
      options: { format: 'duel', rules: 'gm', difficulty: 'hell', region: 'americas' },
      joinedAt: joined,
      band: 5,
      poolSize: 12,
    });
    const view = (marks) => ({
      id: checkId,
      mode: 'pvp',
      difficulty: 'hell',
      deadline: joined,
      now: joined,
      members: marks.map((accepted, index) => ({
        accountId: [first, second][index].accountId,
        accepted,
        ...(full ? { characterId: [first, second][index].characterId, team: index === 0 ? 'a' : 'b' } : {}),
      })),
    });
    push('ready_check.started', view([false, false]));
    push('ready_check.updated', view([true, false]));
    push('ready_check.resolved', { id: checkId, outcome: 'accepted' });
    push('room.assigned', {
      roomId,
      run: 1,
      expectedGameName: `mmpvph-${100 + match}`,
      members: members(false, false),
    });
    stage('formed', false, false, false);
    stage('awaiting_host', false, false, false);
    stage('created', true, true, false);
    push('room.member_changed', {
      roomId,
      change: 'confirmed',
      accountId: second.accountId,
      members: members(true, true),
    });
    stage('active', false, true, true);
    stage('closed', true, true, true);
  }
  return frames;
}

/** The frames of one agent stream for `matches` matches (the agent's copies, with `members` emptied, SEG-03). */
export function agentFrames({ matches = MATCHES_PER_HOUR, seed = 11 } = {}) {
  const next = random(seed);
  const frames = [];
  const push = (name, data) => frames.push({ name, data: JSON.stringify(data) });
  for (let match = 0; match < matches; match += 1) {
    const roomId = uuid(next);
    const checkId = uuid(next);
    const at = new Date(Date.UTC(2026, 10, 29, 12, match % 60, 0)).toISOString();
    push('ready_check.started', {
      id: checkId,
      mode: 'pvp',
      difficulty: 'hell',
      deadline: at,
      now: at,
      members: [],
    });
    push('ready_check.resolved', { id: checkId, outcome: 'accepted' });
    push('room.assigned', { roomId, run: 1, expectedGameName: `mmpvph-${100 + match}`, members: [] });
    push('room.stage_changed', { roomId, stage: 'closed' });
  }
  return frames;
}

/** The text of a frame as the API writes it. */
export function frameText({ name, data }) {
  return `event: ${name}\ndata: ${data}\n\n`;
}

/** The keep-alive comments of an hour, spread evenly between the frames: the stream is quiet between matches. */
export function withKeepAlives(texts, count = Math.round(KEEP_ALIVES_PER_HOUR)) {
  const every = Math.max(1, Math.floor(texts.length / count));
  const out = [];
  texts.forEach((text, index) => {
    out.push(text);
    if ((index + 1) % every === 0) out.push(KEEP_ALIVE);
  });
  return out;
}

/**
 * The bytes one connection sends when every write is compressed on its own and flushed (so the client can read it at once),
 * and the byte count after each flush (`ends`), where a client that has read that far has every write so far.
 * @param {string[]} writes
 * @param {'gzip' | 'brotli'} kind
 * @param {number} [level]
 */
export async function compressWithFlush(writes, kind, level = 6) {
  const compressor =
    kind === 'gzip'
      ? createGzip({ level, flush: constants.Z_SYNC_FLUSH })
      : createBrotliCompress({
          params: {
            [constants.BROTLI_PARAM_QUALITY]: level,
            [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_TEXT,
          },
          flush: constants.BROTLI_OPERATION_FLUSH,
        });
  const chunks = [];
  const ends = [];
  let total = 0;
  compressor.on('data', (chunk) => {
    chunks.push(chunk);
    total += chunk.length;
  });
  for (const write of writes) {
    compressor.write(write);
    // A sync flush keeps the window: `flush()` alone is a full flush, which forgets what the stream said before.
    await new Promise((resolve) =>
      compressor.flush(kind === 'gzip' ? constants.Z_SYNC_FLUSH : constants.BROTLI_OPERATION_FLUSH, resolve),
    );
    ends.push(total);
  }
  await new Promise((resolve) => compressor.end(resolve));
  const wire = Buffer.concat(chunks);
  return { bytes: wire.length, wire, ends };
}

/** The plain bytes of the same writes. */
export function plainBytes(writes) {
  return writes.reduce((sum, text) => sum + Buffer.byteLength(text), 0);
}

/** Inflates a gzip wire back to its text (a stream cut after any flush is readable up to it). */
export function inflate(wire) {
  return gunzipSync(wire, { finishFlush: constants.Z_SYNC_FLUSH }).toString('utf8');
}

/**
 * The time an event takes from the write on the server to the read on the client over loopback, with the stream gzip-compressed
 * and flushed after each event: `count` events of the site's size, one every `everyMs`. Node's `fetch` inflates as bytes
 * arrive. Returns the delays in milliseconds, sorted.
 * @param {{ count?: number, everyMs?: number }} [options]
 */
export async function eventDelaysMs({ count = 60, everyMs = 20 } = {}) {
  const frames = siteFrames({ matches: 12 }).map(frameText);
  const wrote = [];
  const server = createServer((request, response) => {
    response.writeHead(200, { 'Content-Type': 'text/event-stream', 'Content-Encoding': 'gzip' });
    const gzip = createGzip({ level: 6 });
    gzip.pipe(response);
    let sent = 0;
    const timer = setInterval(() => {
      if (sent >= count) {
        clearInterval(timer);
        gzip.end();
        return;
      }
      wrote.push(process.hrtime.bigint());
      gzip.write(frames[sent % frames.length].replace('\n\n', `\n\n: n${sent}\n\n`));
      gzip.flush(constants.Z_SYNC_FLUSH);
      sent += 1;
    }, everyMs);
    request.on('close', () => clearInterval(timer));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const delays = [];
  const response = await fetch(`http://127.0.0.1:${port}/`, { headers: { 'Accept-Encoding': 'gzip' } });
  const decoder = new TextDecoder();
  let seen = 0;
  let pending = '';
  for await (const chunk of response.body) {
    const arrived = process.hrtime.bigint();
    pending += decoder.decode(chunk, { stream: true });
    for (;;) {
      const marker = pending.indexOf(`: n${seen}\n\n`);
      if (marker === -1) break;
      pending = pending.slice(marker + 1);
      delays.push(Number(arrived - wrote[seen]) / 1e6);
      seen += 1;
    }
  }
  server.close();
  return delays.sort((a, b) => a - b);
}

async function report() {
  const rows = [];
  const cases = [
    ['site stream, today', withKeepAlives(siteFrames().map(frameText))],
    ['site stream, after SBG-02 and SBG-03', withKeepAlives(siteFrames({ cut: true }).map(frameText))],
    ['agent stream', withKeepAlives(agentFrames().map(frameText))],
  ];
  for (const [label, writes] of cases) {
    const plain = plainBytes(writes);
    const gzip = await compressWithFlush(writes, 'gzip');
    const gzipFast = await compressWithFlush(writes, 'gzip', 1);
    const brotli = await compressWithFlush(writes, 'brotli', 4);
    const check = inflate(gzip.wire) === writes.join('');
    rows.push({ label, plain, gzip: gzip.bytes, gzipFast: gzipFast.bytes, brotli: brotli.bytes, check });
  }
  const frames = siteFrames().length;
  const delays = await eventDelaysMs();
  const at = (fraction) => delays[Math.min(delays.length - 1, Math.floor(delays.length * fraction))];
  const latency = { events: delays.length, p50Ms: at(0.5), p95Ms: at(0.95), maxMs: delays.at(-1) };
  console.log(JSON.stringify({ frames, matches: MATCHES_PER_HOUR, rows, latency }, null, 2));
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await report();
}
