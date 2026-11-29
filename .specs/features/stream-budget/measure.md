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
  two cuts that edit nothing shipped save about 3K once compression is on. SBG-03 (a contract edit) is then not worth its
  turn on `packages/contracts`; SBG-02 is built already and costs nothing.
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

## T2 — "other"

Pending the nightly `load` run on the branch with T1: the split of "other" (heads and bodies by route group, and the stream's
overhead) comes from the run, not from a model. It will be written here when the run is in.
