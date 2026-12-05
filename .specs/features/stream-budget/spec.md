# Stream budget — Specification

**Phase**: F3 (covered by the brief's approval, ADR 029) · **Size**: Medium · **Security review**: yes (a rate limit on
two authenticated calls, and, if SBG-04 is adopted, a change to how the stream's bytes are framed). No new endpoint, no
new secret.

## Problem

NFR-14 asks for 100 players at once on Render's free plan (5 GB of egress a month, ADR 005). The phase's exit target is
**125,000 bytes per player-hour** (brief, input 3; AD-186). The last full load run (nightly 46275434590, branch
`feat/F3-room-list`, 100 players) measured **418,755**; the end of F2 measured 416,567; `stream-egress` took F1's 429,398
down by 5.6 % with the cheap cuts and listed what was left (`.specs/features/stream-egress/load-T9.md`). The target
is 30 % of today's number: the cheap cuts are gone.

Where the 418,755 go (nightly 46275434590, bytes per player-hour at 100 players, 60 matches a player-hour):

| Where                                     | Bytes   | Share  | Per match |
| ----------------------------------------- | ------- | ------ | --------- |
| site `room.stage_changed`                 | 128,267 | 30.6 % | 2,138     |
| other (HTTP bodies, headers, keep-alives) | 121,928 | 29.1 % | 2,032     |
| site `room.member_changed`                | 30,480  | 7.3 %  | 508       |
| site `queue.updated`                      | 24,060  | 5.7 %  | 401       |
| site `room.assigned`                      | 24,000  | 5.7 %  | 400       |
| site `ready_check.started`                | 20,700  | 4.9 %  | 345       |
| site `ready_check.updated`                | 20,640  | 4.9 %  | 344       |
| agent `ready_check.started`               | 11,820  | 2.8 %  | 197       |
| agent `room.assigned`                     | 7,860   | 1.9 %  | 131       |
| site `ready_check.resolved`               | 6,120   | 1.5 %  | 102       |
| agent `ready_check.resolved`              | 6,120   | 1.5 %  | 102       |
| site `rooms.changed` (measured, 40/h)     | 5,960   | 1.4 %  | —         |
| agent `room.stage_changed`                | 6,000   | 1.4 %  | 100       |
| unlisted (site 2,400 + agent 2,400)       | 4,800   | 1.1 %  | —         |

The site stream is 262,627 (62.7 %), the agent stream 34,200 (8.2 %), the rest 121,928. A site `room.stage_changed` frame
is about 419 bytes and a room goes through about five stages, each sent to both players with the whole member list; the
site's reducer already refreshes the marks from `room.member_changed` (`apps/web/src/app/site-state.ts`).

**Arithmetic of the target.** 418,755 → 125,000 is −293,755. Cuts that keep every event's content:

| Cut                                                                                                        | Saves (about) | Contract edit |
| ---------------------------------------------------------------------------------------------------------- | ------------- | ------------- |
| SBG-02: site `room.stage_changed` without the member list (419 → ~101 B)                                   | −97,000       | no            |
| SBG-03: drop `characterId`, `team` from every member the site is sent (≈ −3,000 to −5,000 once compressed) | −20,000 plain | yes           |
| agent events, unlisted, queue and ready-check frames: no cut proposed                                      | 0             | —             |
| Subtotal without compression and without touching "other"                                                  | ≈ 263,000     |               |

That is more than twice the target. Reaching 125,000 needs **both** the stream's framing (SBG-04) and the 121,928 of "other"
(SBG-01 measures it, SBG-05 cuts it): the "other" share alone is 97.5 % of the target. This is the main risk of the
feature (see Decisions, Q1). If the run still ends above 125,000, SBG-07 asks for what remains by event type, as
`stream-egress` did, and the maintainer decides.

## Out of scope

| Out of scope                                                          | Why / who                                                              |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Changing what the player sees or when (NFR-01 stays 2 s)              | a cut that removes information is not a cut; each field has a reader   |
| Fewer matches per player-hour in the journey (60 stays)               | the journey is the yardstick; shrinking it hides bytes (load-baseline) |
| Removing the room list from the journey (RLS-18 stays, 15,000 for it) | brief: "with the room list in the load journey"                        |
| A second instance, Redis, a CDN for the stream                        | ADR 006; rule "Never do"                                               |
| Editing `.quality-baseline.json` (new ceiling and baseline)           | maintainer's (rule 4); proposed in `decisions.md`                      |
| The agent's own telemetry bytes (the 10 % share, `telemetry-share`)   | already metered and checked apart (LB-21)                              |

## Requirements

- **SBG-01** — The load summary SHALL split "other" (the metered bytes that are not a stream frame) into stream
  keep-alive comments, HTTP response headers and HTTP response bodies, the last two by route group of the journey
  (`characters`, `queue`, `ready-check`, `lobby-room`, `agents`, `rooms`, other). Each step SHALL carry it as bytes
  per player-hour, and `load:publish` and the nightly report SHALL show it next to the bytes by event type. The measure
  SHALL come before any cut of "other" is chosen.
- **SBG-02** — WHEN a room's stage changes THEN the API SHALL send the site's `room.stage_changed` with `roomId`,
  `stage` and the member list only for the stages `created` and `expired`, and with `members: []` for every other
  stage (the key stays, so a site from before the cut keeps reading it, as for the agent's copy). The site SHALL keep the
  members and marks it already holds when it receives an empty list. `created` lists the members because the host's
  observation confirms the host in that one change, with no other message; `expired` lists them because
  stream-egress SEG-01 pins them (a `closed` room needs no marks: it ends the room). For every other stage change, `room.assigned`, `room.run_opened` and `room.member_changed`
  carry every change of a mark, and a unit test over the room's domain SHALL prove it for every transition that emits
  `RoomStageChanged`. The agent's copy and the events that list members are unchanged.
- **SBG-03** — Every event of the site's stream that lists members (`room.assigned`, `room.run_opened`, `room.stage_changed`,
  `room.member_changed`) SHALL list each member with only what the site reads: `accountId`, `joinOrder`, `role` and the marks
  `confirmed` and `elsewhere` when the room has them. It SHALL send neither `characterId` nor `team`: a grep of `apps/web`,
  `tests/acceptance` and `scripts/load` finds no reader of either, and a character id is a new id for each member of each match
  that gzip cannot fold. The HTTP shapes (`Assignment`, the room view) and the agent's copies keep the full `Member`; the contract
  gains `SiteMember` for the site's events and `asyncapi.json` is regenerated. _Dropped on 2026-11-29 when the estimate was 3,000
  bytes once compressed, and taken back the same day, after the load run of `8d845354` ended 108 bytes over the target (the
  estimate is a range of 3 to 5K until a run says)._ **Accepted break across a deploy**: a site bundle loaded before the API deploy parses
  `room.assigned`, `room.run_opened` and `room.member_changed` with a schema that requires `characterId` and drops them until the
  page is reloaded. The window is the minutes between the Pages and the Render deploys, there are no users before the launch, a
  reload cures it, and the contract is pre-1.0 (architecture review of #237, 2026-11-29). The new site's defence is SBG-09.
- **SBG-04** — WHEN a stream request carries `Accept-Encoding: gzip` THEN the API SHALL answer with
  `Content-Encoding: gzip` and flush every write (an event or a keep-alive comment) with a sync flush the moment it is
  written, so no event waits for a buffer: the event reaches the client within the same 2 s as without compression
  (NFR-01). A request without it SHALL get the stream as today. The agent SHALL ask for it (the HTTP client's `gzip`
  feature) and read the stream through it. Confirmed by the orchestrator (2026-11-29) after the spike of `measure.md`: gzip with
  a sync flush saves 91 % of the site stream and 70 % of the agent's, with p95 1 ms to read an event. The time to first byte
  through Render and the Cloudflare Pages proxy is an **open check** for the staging environment, not a proved fact.
- **SBG-05** — `POST /v1/queue/tickets` SHALL answer the id of the ticket and its status and nothing else (`{ "id": …, "status": "waiting" }`; queues QUE-01 pins "a waiting ticket"), because the view of the
  ticket reaches the site twice already: as `queue.updated` on its stream and from `GET /v1/queue/tickets/me`, which the site reads
  right after a join. The site keeps its join form sending until that read has returned (NFR-01: the player sees the waiting panel
  as soon as the view is read, no later than the stream's event). `openapi.json` SHALL be regenerated. The other HTTP answers keep
  their bodies. The `Connection` and `Keep-Alive` heads Node writes on every answer are a **held** cut (T7, about 28,000 bytes on
  the meter): Render's proxy writes its own heads, so the gain may be the meter's and not the bill's, and it waits for a staging
  check. No security header is removed.
  **Accepted break across a deploy**: a site bundle loaded before the API deploy parses the join answer with `QueueTicketView`, which
  needs the whole view, and shows a failure although the ticket exists. Same window, same cure (a reload), same acceptance as SBG-03
  (architecture review of #237, 2026-11-29); the new site treats a 2xx answer it cannot parse as a join (SBG-09).
- **SBG-06** — The API SHALL limit, per account for the site's streams and per agent for the agent's, the stream connections
  (`GET /v1/stream`), and per account `GET /v1/rooms`, and SHALL answer 429 `rate-limited` with `Retry-After` over the
  limit. The conservative defaults are 10 connections and 60 list reads a minute (`.specs/phases/F3/decisions.md`, "Two
  minor security findings of #225"); a normal journey (one stream per site tab and per agent, a reconnect after a drop,
  one read per screen) SHALL never reach them, in the load journey, the acceptance suite and the staging bots. A
  refusal SHALL be counted by the request metrics (route and status class) and SHALL mark its span with the limit's group,
  never with a person (rule 10), and the limit SHALL use no new store (ADR 006: in process). The 429 is not added to
  `openapi.json` (like the other route limits).
- **SBG-07** — The nightly's `load` run on the feature's last commit SHALL keep 100 or more players with 0 errors and
  every existing load check green (RLS-18 and its 15,000 bytes for the list included), and SHALL report bytes per
  player-hour at 100 players at or below 125,000. IF it ends above 125,000 THEN the feature's last PR SHALL list what
  remains by event type and by route group with its cost and what each costs to cut, and SHALL propose the new
  `load.bytes_per_player_hour` ceiling and baseline in `decisions.md → To confirm`, for the maintainer.
- **SBG-08** — `docs/engineering/stream-events.md` SHALL show, for each event after the cuts, its fields, its readers and
  its measured bytes, and SHALL record each cut with its saving; each contract edit SHALL be regenerated and committed
  (rule 2, ADR 020).

- **SBG-09** — The site SHALL NOT drop a stream event that fails its contract in silence: it SHALL read its state again with the
  same read as an `open` (`refreshSite`) and record a span named for the event's type (never a person's data). A 2xx answer to a queue
  join whose body does not parse SHALL be a join followed by a read of the ticket, not a failure. The next deploy that changes an
  event's or an answer's shape then costs an old tab one read, not a stale screen. Proved by unit tests of the stream, the client and
  the app.

## Decisions

- **Q1 — compression of the stream (SBG-04) and the 125,000 target (decided: build it).** Without it the arithmetic above stops near
  263,000. Recommendation: build the spike first (T3, measurement only, nothing shipped); adopt SBG-04 only if the two
  conditions of SBG-04 hold; otherwise report what remains (SBG-07) and ask the maintainer whether to move the target.
- **Q2 — SBG-06 limits.** Conservative defaults taken: 10 stream connections and 60 list reads a minute per account.
- **Q3 — SBG-02 keeps the key, and edits the contract after all.** `members: []` instead of omitting `members` keeps an old
  site reading the event, but the site parses `room.stage_changed` with `members: z.array(Member).min(1)`: an empty list is
  dropped. SBG-02's projection therefore waits for the contracts batch (T8b); the proof and the site's reducer are in.
- **Q4 — contract order (AD-035).** SBG-02 (the empty list) and SBG-05 (the join answer) edit `packages/contracts`; they were one batch, run in the
  turn the orchestrator gave (2026-11-29). SBG-01,
  SBG-04 and SBG-06 do not edit `packages/contracts`.

## Sources

| ID     | Source                                                                                                                        |
| ------ | ----------------------------------------------------------------------------------------------------------------------------- |
| SBG-01 | NFR-14; brief (stream-budget: "the cuts that bring bytes per player-hour to the target"); `load-baseline` LB-10, SEG-02       |
| SBG-02 | NFR-14; `docs/engineering/stream-events.md` ("The site's `room.stage_changed` carries the members only so the marks…")        |
| SBG-03 | NFR-14; `stream-events.md` ("member `characterId` and `team`, in every event that lists members"); the load run of `8d845354` |
| SBG-04 | NFR-14, NFR-01; ADR 005, ADR 007 (the stream); load-T9.md ("the 70,000 target needs both and more")                           |
| SBG-05 | NFR-14; the "other" bytes of nightly 46275434590 (121,928)                                                                    |
| SBG-06 | `.specs/phases/F3/decisions.md` row of `room-list` (two minor security findings of #225); AD-186; rule 10                     |
| SBG-07 | NFR-14; brief, exit criterion (125,000); RLS-18; `stream-egress` SEG-09 (the precedent for "what remains")                    |
| SBG-08 | AGENTS.md rule 2; `stream-events.md` "Rules for a change"                                                                     |
| SBG-09 | architecture review of #237 (the two cross-version breaks of SBG-03 and SBG-05); `shared/stream.ts`; `api-client.ts`          |
