# Room list — Design

Relies on ADR 002 (five modules), 003 (hexagonal layers), 006 (no Redis, one instance), 007 (SSE), 008 (outbox), 013
(OTLP), 017 (game names), 020 (contracts), 032 (twelve factors), 036 (no names), 039 (`origin` only; Proposed) and on the
features `lobby-rooms` (the room and its stages), `stream-egress` (what an event may carry) and `site-stale-read-fix`
(a late answer never undoes a stream event). It conflicts with no accepted ADR. One point for the architecture
reviewer: the fit rule is mirrored in the site (§ Fit), a choice made because `domain` may import nothing from
`contracts` (rule 1).

## Who owns what

**Lobby Room owns the room list** (`docs/domain/contexts.md`, "Room list and spotted rooms"). No sixth module.

| Layer       | What                                                                                                                                                                                                                                                                                                                                                                                                  |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| domain      | `LobbyRoom` keeps `region`, `ladder`, `era`, `capacity` (restored as optional). New pure files in `domain/`: `room-listing.ts` (`RoomListing` value: the row's facts; `listingOf(room, now)` returns a row or `null`; `activityOf(mode, activity, capacity)`; `acceptsJoin(room)` = free slot and the FR-26 stage rule), `room-fit.ts` (`fitOf(roomFacts, characterFacts)` → `Fit`). No clock, no I/O |
| application | `RoomListUseCases.listRooms({accountId, filters, characterId?})`, `RoomListUseCases.snapshot(region)`; `ListingProjector` (§ Projection). Ports in `ports.ts`: `RoomListReader`, `CharacterEligibility`, `AccountRegions`                                                                                                                                                                             |
| adapters    | `postgres-room-list-reader.ts` (one query, § Data); `http/room-list-routes.ts` (`GET /v1/rooms`); the stream side lives in `platform/` (hub and projection), not in the module                                                                                                                                                                                                                        |
| main        | `main/` wires the ports: `AccountRegions` over Identity, `CharacterEligibility` over Identity's `characterOf` and Matchmaking's `checkEntry`, the projector subscribing to the bus, the 1 s window from the `Scheduler`                                                                                                                                                                               |

Cross-module access goes through public `index.ts` only: Identity exports `regionOf(accountId)` (new); Matchmaking
exports its existing entry rule `checkEntry` and `LEVEL_FLOORS` (one added line in its `index.ts`); `platform/` imports
Lobby Room's `RoomListPort` type, not its internals. `pnpm arch` enforces it.

## Contract

`packages/contracts` (held by this feature for F3 until Part A merges).

- **Row** `RoomListRow`: `id` (uuid), `origin` (`platform` | `spotted`), `gameName`, `activity`, `difficulty`,
  `ladder` (`ladder` | `non-ladder`), `core` (`softcore` | `hardcore`), `era`, `stage`, `members` (int), `capacity`
  (int), `fit?` (`{ok:true}` | `{ok:false, reasons[]}`, only on `GET` with `characterId`), `acceptsJoin` (boolean, only on `GET`).
  `RoomOrigin` is a shared enum so F4 adds no route; F3 builds no `spotted` row.
- **`GET /v1/rooms`** (session cookie, no same-origin check, it reads): query `origin`, `activity`, `difficulty`, `ladder`,
  `core`, `freeSlot`, `joinable`, `characterId`; a `region` parameter or an unknown one is 400 (strict schema). Answers
  `{ region, rooms: RoomListRow[] }`; 401, 400, 404 (`characterId` not the player's). `Cache-Control: no-store`.
- **Stream** (`GET /v1/stream?rooms=1`, a site stream only; ignored on an agent stream):
  - `rooms.snapshot` `{ region, seq, rooms: RoomListRow[] }` (no `fit`, no `acceptsJoin`: § Fit).
  - `rooms.changed` `{ seq, added: RoomListRow[], changed: {id, members, stage}[], removed: {id, reason}[] }`, with
    `reason` one of `full`, `closed`, `expired`. Empty arrays are sent as `[]`; a batch with all three empty is never sent.
  - Both are transient (`<cursor>.<k>` ids, AWS-39): never in the outbox, never replayed; a reconnect gets a new snapshot.
- `members` in a room's own events (`room.*`) is untouched: the list never carries the member list (RLS-10).
- `asyncapi.json` and `openapi.json` regenerated (`pnpm contracts:openapi`), and the Rust types
  (`cargo run -p xtask -- contracts`) unchanged because the agent does not read these events; `openapi.int.test.ts` lists the route.

## Data

New migration `0012_room_listing.ts` (committed migrations are never edited):

- `lobby.rooms`: `region text null`, `ladder text null`, `era text null`, `capacity smallint null`, with checks on the
  value sets. **Nullable on purpose**: rows from before are never listed (RLS-01) and no value is invented for them.
- Partial index `lobby_rooms_listed_idx on lobby.rooms (region, created_at) where stage not in ('closed','expired') and capacity is not null`
  (the list reads only live rooms, oldest first).
- `identity.accounts`: `region text not null default 'americas'` with a check on the three regions (D-02). Exposed read
  only: `GET /v1/me` gains `region`. No route sets it in this feature.

The room is written with its facts when `onMatchFormed` opens it (`MatchFormed` already carries region, ladder, era and
the members; capacity is `members.length`).

**Query** (`RoomListReader.listLive(region)`): one statement over `lobby.rooms` with the member count as
`(select count(*) from lobby.members m where m.room_id = r.id and m.left_at is null)`, keeping rooms whose count is
below `capacity`, ordered by `created_at, id`. The row is built in the domain from that record. Filters apply in the
application (rooms in one region number tens); none is a SQL option, so one statement serves the GET, the snapshot and
the projector.

## Fit

`fitOf` is pure and lists every reason that applies, in this order: `undeclared-character`, `difficulty-locked`,
`below-floor` (leveling only), `ladder-mismatch`, `era-mismatch`.

- Server (authoritative, used by `GET` and its `joinable` filter): `CharacterEligibility` calls Identity's `characterOf`
  and Matchmaking's `checkEntry` for the first three reasons, then compares the character's combined ladder (hardcore
  flag + declared ladder) and era to the room's.
- Site: the stream carries room facts only (D-08); the site applies a TypeScript mirror of the rule
  (`apps/web/src/features/room-list/room-fit.ts`) to each row and its active character. **Both run one case table**,
  `packages/contracts/fixtures/room-fit-cases.json`, so a divergence fails a test on either side. The conflict with
  "one implementation" is the layering: the domain cannot import `contracts`, and the site cannot import the API.

## Projection and coalescing

`ListingProjector` (application, Lobby Room) subscribes to the durable events that change a listed room's row:
`MatchFormed` is not one (the room opens in the same transaction and emits `RoomAssignmentChanged`), so it listens to
`RoomAssignmentChanged` (a room appears), `RoomStageChanged`, `RoomMemberChanged` and `RoomRunOpened`.

1. Each event marks its `roomId` dirty in a map and, if none is pending, schedules one flush **1 s** later through the
   injected `Scheduler` (D-10). Nothing else is kept between flushes besides the last row sent per room (`sent:
Map<roomId, {region, members, stage}>`, bounded by the rooms listed; rebuilt empty at start and by the first flush).
2. A flush, serialised on one queue with snapshots: takes `seq = ++counter[region]`, reads each dirty room (one
   `findById` each, or one `IN` query), and compares with `sent`: new in the list → `added`; listed before and now
   different in `members` or `stage` only → `changed`; different in any other fact (a new run's game name) → `added` again, which the client takes as a replacement; listed before and no longer (full, closed, expired) → `removed` with
   the reason; equal → nothing. An empty result sends nothing and gives the `seq` back.
3. A flush publishes one **transient** bus event `RoomListingChanged {region, seq, added, changed, removed}` per
   region touched. The hub projects it to every watching site stream of that region (§ Stream hub).
4. A snapshot is a job on the same queue: it first sends what is waiting for its window, then it takes the region's current `seq` and reads `listLive` between two flushes,
   so its rows include every event with a `seq` at or below the one it carries, and none above it (RLS-14). The site
   applies an event only if its `seq` is greater than its snapshot's.

Process-local state only, rebuilt from the database on reconnect: no Redis, one instance (ADR 006, rule 13). A restart
closes every stream (the client takes a new snapshot), so `seq` needs no persistence and is compared inside one connection.

## Stream hub

`stream-hub.ts` reads `rooms=1` once at open, marks the connection `watchesRooms`, resolves the account's region through
`AccountRegions` once (cached on the connection), and sends `rooms.snapshot` as its first event (after a resume's
replay, never inside it). `RoomListingChanged` is added to `SUBSCRIBED_TYPES` and **not** to `STREAMED_DURABLE_TYPES`
(transient). `stream-projection.ts` maps it to one delivery per watching site connection of the region: the projector
cannot name accounts, so the hub filters by `connection.watchesRooms && connection.region === event.region`. An agent
stream, a stream without the flag and a stream of another region get nothing and the hub computes nothing for them
(RLS-15). Account region changes while connected apply on the next connect (the only writer is `profile`, later).

## Telemetry (rule 10)

Spans, all `lobby.*` with bounded attributes (`d2r.region`, counts; no id of a person, no name, no game name):
`lobby.room-list.query` (the GET: filters present as booleans, rows returned), `lobby.room-list.flush` (region, dirty,
added, changed, removed, seq), `lobby.room-list.snapshot` (region, rows). The stream delivery keeps its existing child span
`platform.stream.deliver`. Counter `d2r.room_list.changes` by `kind` (`added` | `changed` | `removed`) is added to the AD-087
list with a dashboard panel. The route and the hub reuse the existing request and connection instrumentation.

## Bytes: what a listed player costs

Measured with `frameBytes`-style framing on a sample (UUID ids, `mmbaalh-12`): a full row is **218 bytes** (measured from the hub's framing); `changed`
entries about 75; `removed` about 55; `rooms.snapshot` is 85 bytes empty and about 85 + 218 × N; a `rooms.changed` frame adds
about 110 bytes of framing and `seq`. A player watching the list pays for nothing else: no per-player event, and keep-alive
comments are already counted elsewhere.

| Assumption (per listed player-hour)                                                                 | Bytes                              |
| --------------------------------------------------------------------------------------------------- | ---------------------------------- |
| 10 open rooms, one snapshot at each of 1.5 connects an hour                                         | 85 + 2,180 = ~2,270 × 1.5 = ~3,400 |
| 10 rooms × 6 changes an hour = 60 changes; 1 s window, 1.3 per frame ≈ 46 frames × (110 + 75 × 1.3) | ~9,500                             |
| **Total at 10 open rooms**                                                                          | **~13,000 (10.5 % of 125,000)**    |
| Same at 20 open rooms (snapshot doubles, changes double)                                            | ~26,000 (21 %)                     |

RLS-18 fixes the ceiling at 15,000 for the first row. The list is therefore not what makes 125,000 unreachable; the other
416,567 are (`stream-budget`). Levers `stream-budget` can still pull, none built here: a 2 s window (halves frames),
dropping `era` from rows of a one-era world, an `If-Modified`-style resume that skips the snapshot when `seq` is unchanged,
and sending `rooms.changed` only to players on the list screen (already so by D-09). A watching player costs the API one
read at connect and one in-memory fan-out per window: no per-player query after the snapshot.

## Load journey (Part A, last task)

`scripts/load/k6/journey.mjs`: every site VU opens its stream with `rooms=1`; the orchestrator keeps 10 open rooms listed
for the step through a test control (`POST /__test/rooms/seed`, `local.ts` only, as the other `__test` controls) and
churns each 6 times an hour. The step summary adds `rooms.snapshot` and `rooms.changed` to the bytes by event type (SEG-02)
and the per-player-hour figure of the list, which `full-summary.check.mjs` checks against 15,000.

## Site (Part B, `room-list-screen`)

`apps/web/src/features/room-list/`: `RoomListScreen.tsx`, `RoomRow.tsx`, `RoomFilters.tsx`, `EmptyState.tsx`,
`room-list-state.ts` (a pure reducer: `snapshot`, `changed`; applies an event only when `seq` exceeds the snapshot's;
filters and fit are selectors), `room-fit.ts` (the mirror). Built from `packages/design-system` tokens and components
(table row, chip, select, switch, status dot, page shell), never the canvas's inline styles (ADR 041); strings in `i18n`
(en, pt-BR). The site opens its stream with `rooms=1` while the screen is shown and reopens it without the flag when the
player leaves for the room or in-game screen (D-09). The list state comes from the stream only, so a read cannot undo an
event (SSR-01 does not apply to it).
