# Room list — Specification

**Phase**: F3 (covered by the brief's approval, ADR 029) · **Size**: Large · **Security review**: yes for Part A (a new
authenticated route and a new stream subscription that reads the account's region and, with `characterId`, one of the
account's characters).

## Problem

The product launches with a list of open rooms as its main screen (FR-25, `docs/product/direction-2026-11.md`). Today a
player can only queue; a room exists only after a ready check, its facts (region, ladder, era, capacity) are not kept on
it, and nothing lists rooms or streams the list. The list has to be live within NFR-01 (2 s) and cheap on the free tier:
the stream already costs 416,567 bytes per player-hour against the 125,000 that F3 must reach (NFR-14, AD-186), so the
list is a snapshot plus coalesced changes, never one event per change.

## Parts (how the feature is delivered)

| Part  | Prefix | What                                                                                                        | Needs                      |
| ----- | ------ | ----------------------------------------------------------------------------------------------------------- | -------------------------- |
| **A** | `RLS-` | Lobby Room's list query, the room facts it needs, the stream (snapshot + changes), contracts, the load step | nothing; mergeable alone   |
| **B** | `RLU-` | The list screen on the site: rows, filters, fit badge, empty state, live update, i18n, keyboard, phone      | `design-system` components |

Part A merges first so `open-rooms` and `stream-budget` can start. Part B is split into its own feature directory,
`room-list-screen`, when Part A's PR opens (see `tasks.md`, T7), so that Part A's PR carries no scenario whose steps need
the unbuilt screen.

## Out of scope

| Out of scope                                                              | Why / who                                                              |
| ------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Creating a room from the list, the direct join, tags, slots that reopen   | `open-rooms` (FR-37, FR-26); this feature only lists what exists       |
| Quick match, the ready check over the list                                | `quick-match` (FR-06, FR-07, FR-12); here the button is an entry point |
| Rooms spotted in game (rows with `origin: spotted`), the sightings switch | F4 (FR-33…FR-36, ADR 039/040, Proposed); only the `origin` field       |
| A public, signed-out view; a region filter; a light theme                 | brief, "Out of scope"                                                  |
| Cutting the stream's bytes elsewhere (the other 416,567 → 125,000)        | `stream-budget`; this feature only keeps the target reachable          |
| Free text, tags and the host's name in a row                              | open-rooms (tags), F6 (moderation); no personal data in a row          |
| Tuning the account's region from the profile                              | `profile` (see Decisions, D-02)                                        |

## Requirements

### Part A — API, stream, contracts, load (`RLS-`)

- **RLS-01** — WHEN a room opens from a match THEN Lobby Room SHALL keep on the room the match's region, ladder and era
  and the room's capacity (2, 4 or 6 for PvP by format; 8 for leveling). A room opened before this change has none of
  them and SHALL never be listed.
- **RLS-02** — WHEN a signed-in player asks for the open rooms (`GET /v1/rooms`) THEN the API SHALL answer the platform
  rooms of the player's region that are not `closed` or `expired` and have a free slot, each as a row with `id`, `origin`,
  `gameName`, `activity`, `difficulty`, `ladder` (`ladder` | `non-ladder`), `core` (`softcore` | `hardcore`), `era`,
  `stage`, `members` (a count) and `capacity`, oldest room first.
- **RLS-03** — IF the request has no valid session THEN the API SHALL answer 401 and list nothing (signed-in players only).
- **RLS-04** — The list SHALL be of the player's region only. The player's region is the account's region
  (default `americas`, D-02). The route SHALL refuse a `region` parameter with 400, and the answer SHALL name the region
  it lists.
- **RLS-05** — WHEN the request carries any of `origin`, `activity`, `difficulty`, `ladder`, `core` THEN the API SHALL
  keep only the rows that match every one given. `activity` is one of the glossary's: `baal`, `chaos`, `cows`, `tz`,
  `heralds`, `duel1v1`, `duel2v2`, `arena6` (a value outside them is refused with 400).
- **RLS-06** — WHEN the request carries `freeSlot=true` THEN the API SHALL keep only the rooms that accept a join now: a
  free slot, in a leveling room at any live stage, in a PvP room only before `active` (FR-26).
- **RLS-07** — WHEN the request carries `characterId` of one of the player's characters THEN each row SHALL carry `fit`:
  `{ ok: true }` or `{ ok: false, reasons }` with every reason that applies out of `undeclared-character`,
  `ladder-mismatch`, `era-mismatch`, `difficulty-locked` and `below-floor` (the entry rules of INV-02 and the pool facts of
  INV-01). A `characterId` that is not the player's SHALL answer 404.
- **RLS-08** — WHEN the request carries `joinable=true` THEN the API SHALL keep only the rows whose `fit` is ok, and SHALL
  refuse the request with 400 when it names no `characterId`.
- **RLS-09** — Every row SHALL carry `origin`. In F3 every row is `platform`; a request for `origin=spotted` SHALL answer
  an empty list. Nothing of spotted rooms is built (ADR 039 stays Proposed).
- **RLS-10** — A row, a snapshot and a change SHALL carry no account id, BattleTag, character name or member list, only
  counts; the route's span SHALL carry none either.
- **RLS-11** — WHEN a site stream opens with `rooms=1` THEN the first event SHALL be `rooms.snapshot`: the player's region,
  a `seq` and the same rows `GET /v1/rooms` gives with no filter. A stream opened without `rooms=1` SHALL receive no
  `rooms.*` event and no snapshot.
- **RLS-12** — WHEN a listed room's members, stage or listing facts change, or a room enters or leaves the list, THEN
  every watching site stream of that region SHALL receive one `rooms.changed` within 2 s of the change (NFR-01). Changes
  inside one second SHALL leave in one event, a room that changed several times appearing once with its last state, and a
  change that leaves a row as the stream last showed it SHALL send nothing.
- **RLS-13** — A `rooms.changed` event SHALL carry `seq`, the full rows of rooms that entered the list or whose facts
  other than the count and the stage changed, such as the game name of a new run (`added`), for a room already listed only
  `id`, `members` and `stage` (`changed`), and for a room that left only `id` and `reason` (`removed`; `full`, `closed` or
  `expired`). A client puts an `added` row in place of any it holds with that `id`.
- **RLS-14** — The `seq` of a region's events SHALL rise by one for each `rooms.changed` the process sends, and a snapshot
  SHALL carry the `seq` of the last event its rows already include, so a client applies an event only when its `seq` is
  higher than its snapshot's.
- **RLS-15** — WHEN a stream is not watching THEN the hub SHALL compute nothing and send nothing of the list for it, and
  a watching stream of another region SHALL not receive the region's events.
- **RLS-16** — The query, the flush of a window and the snapshot SHALL each have a span with bounded attributes (region,
  counts, never a name or an id of a person), and a counter SHALL count the changes sent by kind (rule 10).
- **RLS-17** — `openapi.json` SHALL list `GET /v1/rooms` and `asyncapi.json` SHALL list `rooms.snapshot` and
  `rooms.changed`, with `origin` required on every row; both SHALL be regenerated and committed (rule 2, ADR 020).
- **RLS-18** — The nightly's load journey SHALL open every player's site stream watching the list, with open rooms listed
  and changing during the step, SHALL report the bytes of `rooms.snapshot` and `rooms.changed` per player-hour, and SHALL
  keep 100 or more players with 0 errors. The list SHALL cost at most 15,000 bytes per listed player-hour with 10 open
  rooms changing 6 times an hour each (`design.md § Bytes`).

### Part B — the list screen (`RLU-`), delivered as `room-list-screen`

- **RLU-01** — WHEN a signed-in player opens the site THEN the room list SHALL be the screen they land on, in the page
  shell with the agent status and the profile chip.
- **RLU-02** — Each row SHALL show the origin mark, the game name, the activity, the difficulty, the ladder and core, the
  era, the stage and the slots taken of the capacity, and SHALL show a full or not-joinable room as such.
- **RLU-03** — The screen SHALL offer the filters origin, activity, difficulty, ladder and core, "only rooms with a free
  slot" and "only rooms my character can join", and SHALL show the rooms that match all of them as the stream changes.
- **RLU-04** — The screen SHALL show, per row, whether the active character fits, with the reason when it does not,
  and SHALL show it for the same rule as RLS-07 on rows that arrive from the stream.
- **RLU-05** — WHEN no room matches THEN the screen SHALL show the empty state with its two calls, "Create a room" and
  "Quick match", which here are entry points the `open-rooms` and `quick-match` features connect; until they merge the
  two buttons are disabled with their reason shown.
- **RLU-06** — The screen SHALL follow the stream: the snapshot replaces the list, each `rooms.changed` applies only when
  its `seq` is higher than the snapshot's, and a reconnect takes a new snapshot.
- **RLU-07** — Every string of the screen SHALL exist in English and pt-BR.
- **RLU-08** — The screen SHALL be operable by keyboard alone, and at 390 px wide SHALL not scroll sideways except the
  room table inside its own box (NFR-13).

## Sources

| ID     | Source                                                                                                                       |
| ------ | ---------------------------------------------------------------------------------------------------------------------------- |
| RLS-01 | FR-25, FR-08 (region, ladder, era are pool facts); `domain/events.md` (`RoomListed`); contexts.md (Lobby Room owns the list) |
| RLS-02 | FR-25; FR-37 ("listed while it has a free slot"); glossary `RoomList`                                                        |
| RLS-03 | FR-25 ("para o jogador logado"); brief, decisions taken (signed-in only)                                                     |
| RLS-04 | FR-25 ("sempre na região do jogador"); FR-08; brief ("no region filter"); INV-01                                             |
| RLS-05 | FR-25; glossary `Activity` (Heralds included, no generic rush, no 4v4); brief                                                |
| RLS-06 | FR-25; FR-26; INV-06 as revised                                                                                              |
| RLS-07 | FR-25 ("indicar a compatibilidade do personagem"); FR-09, INV-01, INV-02; `matchmaking/domain/entry-rules.ts`                |
| RLS-08 | FR-25 ("só as que meu personagem pode entrar")                                                                               |
| RLS-09 | FR-25; ADR 039 (decision 5: `origin` on every row from F3); glossary `RoomOrigin`                                            |
| RLS-10 | FR-25; NFR-04; ADR 036, ADR 040 (no names in lists); CHR-13                                                                  |
| RLS-11 | FR-25; NFR-01; ADR 007 (SSE); `events.md` (snapshot plus coarse changes)                                                     |
| RLS-12 | NFR-01; NFR-14; `events.md` (`RoomListed`, `RoomListingChanged`, `RoomUnlisted`)                                             |
| RLS-13 | NFR-14; `events.md`; stream-egress SEG-03 (a field only when a consumer reads it)                                            |
| RLS-14 | NFR-01 (a stale batch must not undo a newer state); `site-stale-read-fix` SSR-01 (same class of defect)                      |
| RLS-15 | NFR-14; brief exit criterion "Load (NFR-14)"                                                                                 |
| RLS-16 | AGENTS.md rule 10; `docs/engineering/telemetry.md`                                                                           |
| RLS-17 | AGENTS.md rule 2; ADR 020; ADR 039 (decision 5)                                                                              |
| RLS-18 | NFR-14; brief exit criterion "Load (NFR-14)" (the nightly's journey includes the list; 125,000 target); AD-186               |
| RLU-01 | FR-25; brief exit criterion "The room list is the main screen"; ADR 041; canvas 03                                           |
| RLU-02 | FR-25; FR-35 (origin mark); canvas 03; ADR 041                                                                               |
| RLU-03 | FR-25                                                                                                                        |
| RLU-04 | FR-25; RLS-07                                                                                                                |
| RLU-05 | FR-25; brief ("the empty state with its two calls"; entry points only); canvas 03                                            |
| RLU-06 | NFR-01; RLS-14                                                                                                               |
| RLU-07 | NFR-12; AGENTS.md rule 9                                                                                                     |
| RLU-08 | NFR-13; ADR 041; brief exit criterion "Identity and design system"                                                           |

## Requirement Traceability

| Requirement ID | Story                     | Proof                                                                                     |
| -------------- | ------------------------- | ----------------------------------------------------------------------------------------- |
| RLS-01         | Rooms know where they are | domain unit tests + integration (migration, insert) + acceptance `@RLS-01`                |
| RLS-02         | The list                  | unit tests on the query + integration + acceptance `@RLS-02`                              |
| RLS-03         | Signed in only            | route unit test + acceptance `@RLS-03`                                                    |
| RLS-04         | My region only            | unit tests + acceptance `@RLS-04`                                                         |
| RLS-05         | Filters                   | unit tests on the filter + acceptance `@RLS-05` (outline over every filter)               |
| RLS-06         | Free slot                 | domain unit tests (stage rule) + acceptance `@RLS-06`                                     |
| RLS-07         | Fit of my character       | domain unit tests (case table) + acceptance `@RLS-07`                                     |
| RLS-08         | Rooms I can join          | unit tests + acceptance `@RLS-08`                                                         |
| RLS-09         | Origin on every row       | contract test + acceptance `@RLS-09`                                                      |
| RLS-10         | No personal data          | unit tests on the row mapper and the span + acceptance `@RLS-10`                          |
| RLS-11         | Snapshot on connect       | stream-hub integration test + acceptance `@RLS-11`                                        |
| RLS-12         | Live within 2 s           | coalescer unit tests on a fake clock + integration + acceptance `@RLS-12 @NFR-01`         |
| RLS-13         | Lean changes              | projection unit tests + acceptance `@RLS-13`                                              |
| RLS-14         | Ordered by seq            | unit tests (seq, snapshot between flushes) + integration + acceptance `@RLS-14`           |
| RLS-15         | Only who watches          | stream-hub integration test + acceptance `@RLS-15`                                        |
| RLS-16         | Telemetry                 | unit tests with an in-memory span exporter + counter via `reader.collect()` (no scenario) |
| RLS-17         | Contracts first           | `pnpm contracts:check` + `openapi.int.test.ts` (no scenario)                              |
| RLS-18         | Load                      | `pnpm test:load` summary + `full-summary.check.mjs` + the nightly (no scenario)           |
| RLU-01         | Main screen               | component test + acceptance `@RLU-01`                                                     |
| RLU-02         | Row                       | component tests + acceptance `@RLU-02`                                                    |
| RLU-03         | Filters on screen         | component tests + acceptance `@RLU-03`                                                    |
| RLU-04         | Fit badge                 | component tests + shared case table + acceptance `@RLU-04`                                |
| RLU-05         | Empty state               | component test + acceptance `@RLU-05`                                                     |
| RLU-06         | Live                      | reducer unit tests + acceptance `@RLU-06 @NFR-01`                                         |
| RLU-07         | Language                  | i18n key test (en and pt-BR have the same keys) + acceptance `@RLU-07`                    |
| RLU-08         | Keyboard and phone        | Playwright viewport check + keyboard test + acceptance `@RLU-08 @NFR-13`                  |

## Decisions (conservative defaults; ★ = the maintainer should see it)

- **D-01 ★ The list is rooms with a free slot; "only rooms with a free slot" means "joins accepted now".** FR-37 lists a
  room "while it has a free slot", so a full room leaves the list (`removed`, reason `full`) and, taken literally, the
  filter would never filter. A listed PvP room that is `active` with a slot freed by a departure cannot take a join
  (FR-26); the filter hides it, the unfiltered list shows it with "not joinable". Reversal: one predicate.
- **D-02 ★ The player's region is a new account field, `americas` by default, read by the list and set by nobody in this
  feature.** Region is today chosen on each queue join and the account stores none. The conservative way to get one
  "player's region" (FR-25, brief) with no data the player did not give is a column `identity.accounts.region` with a
  default; `profile` adds the way to change it (FR-08). Until then every player sees the Americas list. Reversal: drop
  the column (additive migration, no data of value in it).
- **D-03 The active character is the one the site names with `characterId`.** The server keeps no "active character"; the
  site holds the player's selection (as the queue form does). A `characterId` that is not the player's is 404.
- **D-04 Fit is the entry rule plus the pool facts.** The reasons are the matchmaking entry rule's (`undeclared-character`,
  `difficulty-locked`, `below-floor`, for leveling) plus `ladder-mismatch` and `era-mismatch` (INV-01). Agent online and
  the one-active-room rule (FR-31, INV-04) are the join's, not the list's: they are `open-rooms`'. The site mirrors the rule
  for rows from the stream; both run one shared case table (`design.md § Fit`).
- **D-05 A room carries its activity as the glossary names it.** A PvP room is stored with activity `pvp`; the list
  derives `duel1v1`, `duel2v2` or `arena6` from its capacity (2, 4, 6). No stored value changes.
- **D-06 ★ The origin filter shows "All" and "D2RMM rooms" in F3**; "Spotted in game" is added by F4. The contract and the
  query accept `spotted` already (empty answer), so F4 changes no route.
- **D-07 Rows have no tags, host or age yet.** Tags are `open-rooms'`, the host and the age are not in FR-25; adding a
  field later is additive.
- **D-08 Streamed changes are not per recipient.** The stream sends room facts; each player's fit is computed from the room
  and their own character (D-04), so one event serves every watcher of a region.
- **D-09 The list stream is opt-in per stream (`rooms=1`).** A player inside a room or in game does not pay for the
  list; the site reopens its stream (resuming by `Last-Event-ID`) when it enters or leaves the list screen.
- **D-10 Window of 1 s.** Coalescing waits up to 1 s after the first change, leaving 1 s of NFR-01's 2 s for the outbox
  relay, the write and the network. A shorter window costs bytes; a longer one fails NFR-01.

## Edge cases

- A room whose last free slot is taken inside a window and freed again inside it sends nothing (RLS-12, "leaves a row as
  the stream last showed it").
- A room that enters and leaves inside one window sends nothing.
- A process restart closes every stream; each reconnect takes a new snapshot with a new `seq` (RLS-14), and `seq` is
  compared only within one connection.
- An account with no character has no `fit` (no `characterId`); `joinable=true` without one is 400 (RLS-08).
- Rooms opened before the migration have no facts and are never listed (RLS-01); in production they are all
  `closed` or `expired` by then.
