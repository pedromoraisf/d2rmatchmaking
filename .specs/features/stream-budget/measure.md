# Stream budget — Measure (T2, T3)

Numbers behind the choice of cuts (spec Q1). Bytes are per player-hour at 100 players, 60 matches a player-hour (the
journey), from nightly run 46275434590 (`feat/F3-room-list`, 418,755 in all). T3 is a spike: nothing in it ships.

## T3 — compressing the stream (SBG-04)

`node scripts/load/spike-gzip.mjs` builds the frames of one player-hour as the journey plays them (60 matches: queue,
ready check, assignment, five stage changes, a member change; ids repeat inside a match as they do on the wire), writes them
as the API does, and compresses each connection with a flush after every event. Its model is held to the run: with its
keep-alive comments the site stream is within 5 % of the measured 262,627 and the agent stream of the measured 34,200
(`scripts/test/load/spike-gzip.test.mjs`).

| Stream (one player-hour)        | Plain   | gzip, sync flush | brotli, flush | gzip saves |
| ------------------------------- | ------- | ---------------- | ------------- | ---------- |
| site, today                     | 266,910 | **24,115**       | 26,548        | 91 %       |
| site, after SBG-02 and SBG-03   | 162,090 | **21,013**       | 23,327        | 87 %       |
| agent (members already emptied) | 33,240  | **9,908**        | 9,612         | 70 %       |

- **The flush kind decides it.** Node's `flush()` with no argument is a _full_ flush and forgets the window: the same hour
  then compresses to 177,080 bytes (34 %). `Z_SYNC_FLUSH` keeps the window, and a stream cut after any flush inflates to
  every event written before it (tested), so no event waits for a buffer.
- **Time to read an event** (loopback, flush after each write, Node `fetch` inflating): p50 0.4 ms, p95 1.0 ms, max 12 ms
  over 60 events. The budget is NFR-01's 2 s; the sandbox measures the codec, not the network.
- **What compression does to the cuts.** Compressed, the site stream costs 24.1K today and 21.0K after SBG-02 and SBG-03: the
  two cuts save about 3K once compression is on. SBG-03 (a contract edit) was dropped for that reason (orchestrator,
  2026-11-29); SBG-02 costs nothing more.
- **What is left.** Both streams compressed come to about 34.0K (site 24.1K + agent 9.9K) against 296.8K now, so 418,755
  becomes about 156,000. **125,000 still needs about 31,000 off the 121,928 of "other"** (SBG-05). The split of "other" is
  the run that T1 asks for.

### What this sandbox cannot measure

- **Time to first byte through Render and through the Cloudflare Pages proxy**: there is no route from this session to
  staging with the spike. It needs a staging build of the API with SBG-04 and a read of one stream through
  `/api/v1/stream` (T6, after the orchestrator confirms Q1).
- **Does Cloudflare already compress the proxied stream?** The Pages Function (`apps/web/functions/api/[[path]].ts`) forwards
  only an allow-list of request headers: `accept-encoding` is not on it. A Worker's own `fetch` adds `Accept-Encoding` to the
  upstream request and inflates the answer before the Function sees it, so the API would compress for the Function (what
  Render counts as egress) and the Function would hand the browser plain bytes (to be confirmed on staging, with
  `Cache-Control: no-store, no-transform` as the API sends it today). The Render-side egress is what NFR-14 counts, so this is
  the right side to cut. To check on staging: the `content-encoding` the API answers the Function with, and the one the browser
  gets.
- **The agent**: its stream is read by `reqwest` straight from the API. It sends `Accept-Encoding` only with the crate's
  `gzip` feature; without it the agent's 34K stays plain (9.9K compressed). A Rust change with a `cargo deny` gate, for T6 if Q1
  is confirmed.

### Why compressing here is safe (BREACH, for the security review)

BREACH needs a secret and text the attacker chooses in the same compressed body, and a way to see the compressed length.
The stream body holds neither: a frame carries ids (accounts, rooms, checks), stages, counts and game names, no cookie, token
or secret, and no frame echoes text the requester sent (the player's own query reaches the API as a header and a query
string, never in a frame). The session cookie and the agent token are request headers and are never in the body. Response
headers are not compressed. Compression is per connection: no two principals share a compressor, so one player's events
never feed another's dictionary (CRIME-style cross-user leaks need a shared context).

## T2 — "other" (run 46284401211, `20ac6cf8`, 100 players, 418,370 bytes a player-hour, 60 matches)

The nightly's load log printed the split T1 added. "Other" is **121,871** bytes a player-hour: 74,022 of response heads, 35,879 of
response bodies, 11,970 of stream overhead (keep-alive comments, the stream's response head, chunk framing).

| Route group (calls the journey makes)                            | Heads  | Bodies | Both    | About, per call    |
| ---------------------------------------------------------------- | ------ | ------ | ------- | ------------------ |
| agents (heartbeat every 15 s = 240 an hour, presence 12 an hour) | 31,344 | 1,920  | 33,264  | head 124, body 8   |
| characters (`GET /v1/me/characters`, once per match)             | 10,560 | 14,640 | 25,200  | head 176, body 244 |
| queue (`POST /v1/queue/tickets`, once per match)                 | 10,860 | 18,420 | 29,280  | head 181, body 307 |
| lobby-room (observation, close)                                  | 14,340 | 900    | 15,240  | head about 160     |
| ready-check (`POST …/accept`, once per match)                    | 6,960  | 0      | 6,960   | head 116           |
| stream overhead (two streams)                                    |        |        | 11,970  |                    |
| **Total**                                                        | 74,022 | 35,879 | 121,871 |                    |

What it says:

- **A head is 116 to 181 bytes: already near the least HTTP/1.1 can send.** What a head holds that Node adds on its own is
  `Connection: keep-alive` (24 bytes) and `Keep-Alive: timeout=…` (about 22): about 46 of the 124 of a heartbeat's. Both are
  redundant on HTTP/1.1, and `response.removeHeader('connection')` stops Node writing them. Over the 612 calls a player-hour makes
  that is about **28,000** bytes of the meter, **but only if Render counts the API-to-proxy leg**: the browser and the agent are
  served by Render's proxy, which writes its own heads. Whether the bill counts this leg is not known here: it is an **open
  check** (a staging read of what the proxy sends the client), and the gain is the meter's, not necessarily the bill's.
- **The bodies of `queue` (18,420) and `characters` (14,640) are the two big ones: 33,060 together, the size of the gap to
  125,000 (about 31,000).**
  - `GET /v1/me/characters` once per match is **the journey's own habit, not the site's**: the site's queue form takes
    `characters` from its state (`QueuePanel.tsx`, a prop) and re-reads the list only on `characters.updated`. The journey
    reads it before every join to take the character id, so it is heavier than the product by 25,200 bytes. Reading it once
    per player, as the site does, makes the yardstick match the product. That is a change to the journey, so it needs the
    orchestrator's word (the yardstick must not shrink just to pass).
  - `POST /v1/queue/tickets` answers with the whole ticket view and the site **reads it** (`onJoined(joined.value)`);
    `queue.updated` sends the same view on the stream. Cutting the body (up to 18,420) means the site takes the ticket from the
    stream instead: a site change with an NFR-01 risk, and an `openapi.json` edit (a contracts-batch task, T9). Compressed, the
    stream's copy costs about 4,000, so the cheaper cut is the body, not the event.
- **Heartbeats are the biggest single call** (33,264 with presence) and the product's own cadence (15 s, with a 45 s offline limit):
  not a cut to make here.

### The way to 125,000 (before the next run)

| Step                                                                  | Bytes a player-hour | Total (about) |
| --------------------------------------------------------------------- | ------------------- | ------------- |
| Run 46284401211                                                       |                     | 418,370       |
| Streams compressed (SBG-04; site 24.1K, agent 9.9K, from the spike)   | −262,800            | ≈ 155,600     |
| `Connection` / `Keep-Alive` heads dropped (T7, if the bill counts it) | −28,000             | ≈ 127,600     |
| `POST /v1/queue/tickets` with an empty body (T9, contract)            | −18,400             | ≈ 109,200     |
| (or) the journey reading the character list once, like the site       | −25,200             |               |

Estimates from the spike's model and the run's split; the next run on the branch says what compression really does. The stream
overhead (11,970) is inside the compressed streams from now on.

## T7b — the journey reads the character list once (the site does)

The site's queue form takes `characters` from its state (`apps/web/src/features/matchmaking/QueuePanel.tsx`, a prop) and re-reads
the list only on the stream's `characters.updated`. The journey read `GET /v1/me/characters` before every join. It now reads it
once per player, in the provisioner, with the account id (`scripts/load/provision.mjs`; the plan carries `characterId` and
`accountId`). The calls were never in a measuring window before (they ran in the ramp), so the change touches only the per-join
read:

| Journey                         | `characters` heads | `characters` bodies | Both   | Bytes per player-hour                           |
| ------------------------------- | ------------------ | ------------------- | ------ | ----------------------------------------------- |
| Per-join read (run 46284401211) | 10,560             | 14,640              | 25,200 | 418,370                                         |
| Once per player (this change)   | 0                  | 0                   | 0      | about 393,170 (to be confirmed by the next run) |

## Held: `Connection` and `Keep-Alive` heads (T7)

Node writes `Connection: keep-alive` (24 bytes) and `Keep-Alive: timeout=…` (about 22) on every answer. Both are redundant on
HTTP/1.1, and `response.removeHeader('connection')` stops Node writing them: about **28,000** bytes a player-hour on the meter
(612 calls). It is held (orchestrator, 2026-11-29) until a **staging check**: the browser and the agent are served by Render's
proxy, which writes its own heads, so the gain may be the meter's and not the bill's.

## Does k6 ask for gzip on the stream?

By default, yes, and it must not be told to. The load image's SSE extension (`xk6-sse` v0.2.0, `sse.go` lines 197 to 205 and 233 to 238) opens the stream with a
plain Go `http.Transport` (compression not disabled) and sets only the headers the script gives it. Go then sends
`Accept-Encoding: gzip` itself and inflates the body as it reads it. An explicit `Accept-Encoding` header in the script would turn
that off (Go does not inflate a body it did not ask for) and the journey would read compressed bytes as events. So the journey sets
no `Accept-Encoding`, and the first run that has the gzip head says in `streamWireRatio` what the compression did to the frames.
The extension reports no wire bytes of its own, so the by-event numbers of a compressed run stay an estimate (the report says
so), and the total is the meter's, exact. The run's report says in a line under the by-event table whether gzip was negotiated
(`streamWireRatio` below 1) or the streams were plain (1), and the log prints the ratio of each step.

## Run 46288201529 (`82e9ea3b`: gzip on the stream, T7b) — 100 players

| Measure                              | Run 46284401211 (`20ac6cf8`)            | Run 46288201529 (`82e9ea3b`)                                     |
| ------------------------------------ | --------------------------------------- | ---------------------------------------------------------------- |
| Bytes per player-hour (the meter)    | 418,370                                 | **140,482**                                                      |
| Matches per player-hour              | 60.0                                    | 60.0                                                             |
| Site stream (events, scaled to wire) | 262,627 plain                           | 49,471 (about 0.19 of the frames)                                |
| Agent stream (events, scaled)        | 34,200 plain                            | 6,266                                                            |
| "Other" (the HTTP answers)           | 121,871 (stream overhead 11,970 inside) | 84,743 (no stream overhead: it is inside the compressed streams) |
| Checks of `full-summary.check.mjs`   | 10 of 10                                | 10 of 10, RLS-18 included                                        |

gzip was negotiated: the streams cost 55,737 bytes a player-hour against 296,827 of frames. (The step's `streamWireRatio` is
not in this run's log; the log of the next run prints it, and the report says it under the by-event table.) The compression is
less than the spike modelled (0.19, not 0.11): the real journey's events carry more different ids than the model's.

"Other" by route group, per player-hour:

| Group       | Heads  | Bodies | Both                |
| ----------- | ------ | ------ | ------------------- |
| agents      | 31,344 | 1,920  | 33,264              |
| queue       | 10,860 | 18,420 | 29,280              |
| lobby-room  | 14,340 | 900    | 15,240              |
| ready-check | 6,960  | 0      | 6,960               |
| characters  | 0      | 0      | 0 (T7b: was 25,200) |

**The gap to 125,000 is 15,482 bytes.** What could close it:

| Cut                                             | Saves (about)    | Cost / risk                                                              |
| ----------------------------------------------- | ---------------- | ------------------------------------------------------------------------ |
| `Connection` and `Keep-Alive` heads (T7, held)  | 28,000           | small; may change the meter and not Render's bill; needs a staging check |
| `POST /v1/queue/tickets` without a body         | 18,400           | contract edit and a site change (the site reads the body)                |
| SBG-02 lean stage change (T8b)                  | 2,000 to 4,000   | contracts turn; the spike put the compressed gain at 3K for the two cuts |
| `rooms.changed` and the rest of the site events | under 1,000 each | not worth a change                                                       |

## Run 46292723867 (`8d845354`: the cuts B and C) — 100 players, the final shape

**125,108 bytes a player-hour** (target 125,000: 108 over), 60.0 matches, all checks green. The by-event rows are scaled to the wire
by `streamWireRatio` 0.226 (the run before had about 0.19: the lean stage change removed the most compressible frames).

| Where                       | Run 46288201529 (`82e9ea3b`) | Run 46292723867 (`8d845354`)                      |
| --------------------------- | ---------------------------- | ------------------------------------------------- |
| Total                       | 140,482                      | **125,108**                                       |
| Site stream                 | 49,471                       | 47,281                                            |
| `room.stage_changed` (site) | 24,853                       | 16,941                                            |
| Agent stream                | 6,266                        | 7,723                                             |
| "Other" (the HTTP answers)  | 84,743                       | 70,104                                            |
| of which heads              | 63,503                       | 63,444                                            |
| of which bodies             | 21,240                       | 6,660 (queue 3,840, agents 1,920, lobby-room 900) |

Heads by group, a player-hour: agents 31,344, lobby-room 14,340, queue 10,800, ready-check 6,960. **The heads are 51 % of the
total.** They are Node's own set and nothing the API adds: the heartbeat answers `204` with `Date`, `Connection: keep-alive` and
`Keep-Alive: timeout=…` only (about 112 bytes, 124 with the presence reads), no route adds a `Cache-Control` to the agent's answers
(only the pairing and the configuration routes do, and the agent makes them once). No header of an agent route is unread content
to cut: what is left is the calls themselves.

## P2 — the content cut after run 46292723867 (orchestrator, 2026-11-29)

The run ended 108 bytes over the target, and no header of an agent route is content the API adds (above). Two cuts, no behaviour
change, both estimated from the model (a range, to be read from the next run):

- **SBG-03, the site's members without `characterId` and `team`.** A grep of `apps/web`, `tests/acceptance` and `scripts/load`
  finds no reader of either field in a stream event. The room keeps them and the HTTP shapes (`Assignment`, the room view) and the
  agent's copies keep the full `Member`; the contract gains `SiteMember` for the site's events, and the projection builds it
  (`siteMember`). Estimate: 3,000 to 5,000 once compressed (one new opponent character id for each match, the player's own is
  folded by the window, plus the references and the `team` key).
- **`closed` without the member list (SBG-02).** `expired` stays as stream-egress SEG-01 pins it. Estimate: about 1,800.

Both together: about 4,800 to 6,800 before the next run, from 125,108.

## Run 46297463443 (`1d417e2b`: P2) — the number of the exit criterion

**123,925 bytes a player-hour at 100 players**, 60.0 matches, every check of `full-summary.check.mjs` green, RLS-18 included. The target
is 125,000: **1,075 under (0.9 %)**.

| Run (commit)                                             | Total   | Streams on the wire | "Other" (HTTP) | `streamWireRatio` |
| -------------------------------------------------------- | ------- | ------------------- | -------------- | ----------------- |
| 46275434590 (`31fb85ee`, before this feature)            | 418,755 | 296,827 plain       | 121,928        | —                 |
| 46284401211 (`20ac6cf8`, the split of "other")           | 418,370 | 296,500 plain       | 121,871        | —                 |
| 46288201529 (`82e9ea3b`, gzip, T7b)                      | 140,482 | 55,737              | 84,743         | about 0.19        |
| 46292723867 (`8d845354`, lean stage change, join answer) | 125,108 | 55,004              | 70,104         | 0.226             |
| 46297463443 (`1d417e2b`, P2)                             | 123,925 | 53,821              | 70,104         | 0.264             |

P2 took **1,183 bytes**, not the 4,800 to 6,800 of the estimate: the model folded the character ids better than the real events do,
and the ratio of what reaches the wire went up (0.226 to 0.264) as the frames that compress best left. The site's
`room.stage_changed` fell from 16,941 to 12,642. The margin under the target is about the run-to-run spread of the total (two runs of
the same code on `feat/F3-room-list` differed by 0.7 %, about 900 bytes at this level), so the exit criterion is met with no
margin to spare; what would give margin (P1, the heartbeat cadence, about 7,200 bytes; cut A, the `Connection` and `Keep-Alive` heads,
about 28,000 bytes on the meter) is listed for the maintainer in the PR.

## Deploy order, and what an old tab does (architecture review of #237)

Two changes of this feature break a site bundle loaded **before** the API deploys, and both are accepted (SBG-03, SBG-05): a tab opened
before the deploy of the Pages site and left open across the deploy of the API on Render.

- **SBG-03**: the old bundle parses every site event with `SiteStreamEvent`, whose `Member` needed `characterId`; the new API no longer
  sends it, so `room.assigned`, `room.run_opened` and `room.member_changed` are dropped until the page is reloaded.
- **SBG-05**: the old bundle parses the join answer `{ id, status }` with `QueueTicketView` and shows a failure although the ticket exists.

Accepted because the window is the minutes between the two deploys, there are no users before the launch, a reload cures it, and the
contract is pre-1.0. Not repeated: from this change the site reads its state again when an event does not parse, and takes an unparseable
2xx join answer as a join (SBG-09), so the next deploy that changes a shape costs an old tab one read.

## Backpressure of the compressed stream

`gzipWriter.write` (`apps/api/src/platform/stream-compression.ts`) ignores the compressor's backpressure: it writes the text and asks for a
sync flush without waiting for `drain`. The plain stream never did either (`raw.write`). It is bounded by the caps that already exist: five
streams for each account or agent, and a per-account limit of ten connections a minute (SBG-06), and each write is one event of a few hundred
bytes, so a client that stops reading holds a few buffers of the single instance, not an unbounded queue. A slow-client policy (a cap
on `writableLength`, then close) is a hardening to add if a staging run ever shows it.
