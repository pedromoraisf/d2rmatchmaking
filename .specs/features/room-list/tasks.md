# Room list — Tasks

Spec: `spec.md` · Design: `design.md` · Scenarios: `acceptance.feature` · Branch: `feat/F3-room-list` → `phase/F3`

Rules: domain pure (`now` passed in); contracts regenerated and committed in the task that changes a route or an event;
a route task runs the whole API integration suite; committed migrations never edited; no test weakened;
`acceptance.feature` not edited to pass; no game screenshot; no mutation in any gate (rule 12, ADR 029). Prefix Node
commands with `PATH=/opt/node26/bin:$PATH`; Docker for integration (`DOCKER_CONFIG=<dir holding {}>`).

**Two parts.** **Part A** (batches 1 and 2, `RLS-`) is the API, the stream, the contracts and the load step: it needs
nothing and merges alone, so `open-rooms` and `stream-budget` can start. **Part B** (batch 3, `RLU-`) is the site screen
on `design-system`'s components; it starts only when the orchestrator says those components merged. **T12 splits Part B
off** into the feature `room-list-screen` (its own spec, `acceptance.feature`, tasks and branch
`feat/F3-room-list-screen`), so Part A's PR carries no scenario whose steps need the unbuilt screen. After T12 this file
holds Part A only and `pnpm phase:status` reads `room-list` as `done` once Part A merges and `room-list-screen` as its own
discovered feature (its spec says `**Phase**: F3`).

## Part A — Batch 1: facts, contract, query

- [x] T1 — Domain: `LobbyRoom` keeps `region`, `ladder`, `era`, `capacity` (restored as optional); `room-listing.ts`
      (`listingOf`, `activityOf`, `acceptsJoin`, the FR-26 stage rule); `room-fit.ts` (`fitOf`, every reason in order);
      the shared case table `packages/contracts/fixtures/room-fit-cases.json`; unit tests on each rule and boundary
      (7/8 and 8/8 members, PvP `active`, each fit reason alone and together) — gate:
      `PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/api exec vitest run src/modules/lobby-room/domain`
- [x] T2 — Data: migration `0012_room_listing` (room facts nullable, listed index, `identity.accounts.region` default
      `americas`); `onMatchFormed` writes the facts; Identity exports `regionOf`; Postgres reader `listLive(region)`; unit
      and integration tests (insert, restore, null facts never listed, region default) — gate:
      `PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/api exec vitest run && DOCKER_CONFIG=<empty-config-dir> PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/api exec vitest run -c vitest.integration.config.ts`
- [x] T3 — Contracts: `RoomListRow`, `RoomOrigin`, `Fit`, the `GET /v1/rooms` query and answer, `rooms.snapshot` and
      `rooms.changed`, `region` on `GET /v1/me`; schema tests; OpenAPI and AsyncAPI regenerated and committed — gate:
      `PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/contracts exec vitest run && PATH=/opt/node26/bin:$PATH pnpm contracts:openapi && git add packages/contracts && PATH=/opt/node26/bin:$PATH pnpm contracts:check`
- [x] T4 — Application: `listRooms` (region, filters, `freeSlot`, `joinable`, 401/400/404 outcomes as results),
      `snapshot(region)`; ports `RoomListReader`, `CharacterEligibility`, `AccountRegions`; `main/` wiring over Identity
      and Matchmaking's public exports (`checkEntry`, `LEVEL_FLOORS` added to its `index.ts`); unit tests with fakes
      (every filter alone and combined, a fit case from the shared table) — gate:
      `PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/api exec vitest run src/modules && PATH=/opt/node26/bin:$PATH pnpm arch`
- [x] T5 — Route `GET /v1/rooms` (session guard, strict query schema, `no-store`), the row mapper (counts only, RLS-10),
      `GET /v1/me` region; whole API integration suite incl. `openapi.int.test.ts`, 401, `region` refused, `characterId`
      of another player 404; contracts regenerated and committed — gate:
      `DOCKER_CONFIG=<empty-config-dir> PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/api exec vitest run -c vitest.integration.config.ts && PATH=/opt/node26/bin:$PATH pnpm contracts:check && PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/api typecheck`
- [x] T6 — Telemetry of the query: span `lobby.room-list.query`, `lobby.room-list.snapshot`, counter
      `d2r.room_list.changes` (added to the AD-087 list and the dashboard panels); tests with an in-memory exporter and
      `reader.collect()`; no name or id of a person in any attribute — gate:
      `PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/api exec vitest run src && PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/telemetry exec vitest run`

## Part A — Batch 2: stream, acceptance, load, split

- [x] T7 — `ListingProjector`: dirty map, one flush per 1 s window on the injected `Scheduler`, per-region `seq`,
      `sent` map, `added`/`changed`/`removed` with the reason, snapshots on the same serialised queue; transient bus
      event `RoomListingChanged`; unit tests on a fake clock (join-and-leave sends nothing, one room once per window,
      boundary 0.999 s / 1.000 s, `seq` rises by one, snapshot between two flushes) — gate:
      `PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/api exec vitest run src/modules/lobby-room`
- [x] T8 — Stream hub and projection: `rooms=1` on a site stream (ignored on an agent stream), snapshot as the first event,
      `RoomListingChanged` to watching streams of its region only, nothing computed or sent for the others, resume replay
      unchanged; stream-hub integration tests (watching, not watching, other region, reconnect gets a new snapshot, 5-stream
      cap unaffected); contracts regenerated — gate:
      `DOCKER_CONFIG=<empty-config-dir> PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/api exec vitest run -c vitest.integration.config.ts && PATH=/opt/node26/bin:$PATH pnpm contracts:check && PATH=/opt/node26/bin:$PATH pnpm arch`
- [ ] T9 — Telemetry of the flush: span `lobby.room-list.flush`, counter increments by kind, the hub's delivery span
      unchanged; tests; `docs/engineering/stream-events.md` gains `rooms.snapshot` and `rooms.changed` (fields, who reads
      them, frame bytes sampled with `frameBytes`) and `docs/domain/events.md` and the glossary move the room-list
      terms from "Proposed" to in force — gate:
      `PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/api exec vitest run src && PATH=/opt/node26/bin:$PATH pnpm exec prettier --check docs/engineering/stream-events.md docs/domain`
- [ ] T10 — Acceptance steps for every `@RLS-` scenario in `tests/acceptance/steps/room-list.steps.ts` (the stack's
      fake clock, a test control that seeds rooms and moves their members, the stream read as a client); scenarios not
      edited — gate:
      `PATH=/opt/node26/bin:$PATH pnpm exec turbo run test:acceptance -- --grep @RLS-`
- [ ] T11 — Load journey: every site VU opens its stream with `rooms=1`; test control `POST /__test/rooms/seed` (10 open
      rooms, 6 changes per room-hour, `local.ts` only); the step summary reports `rooms.snapshot` and `rooms.changed` bytes
      by event type and the list's bytes per player-hour; `full-summary.check.mjs` checks the 15,000 ceiling (RLS-18);
      the PR states bytes per player-hour before and after — gate:
      `DOCKER_CONFIG=<empty-config-dir> PATH=/opt/node26/bin:$PATH pnpm test:load:smoke && PATH=/opt/node26/bin:$PATH pnpm test:load && node --test scripts/load/check/full-summary.check.mjs`
- [ ] T12 — Split Part B off: create `.specs/features/room-list-screen/` with `spec.md` (header
      `**Phase**: F3`, the `RLU-` requirements, their sources and decisions D-06, D-07, D-09 moved verbatim), its
      `acceptance.feature` (the `@RLU-` scenarios, moved verbatim), `design.md § Site` and the batch below as its
      `tasks.md`; remove them from this feature's spec, scenarios and tasks; `room-list` keeps only `RLS-`. A scenario
      moves, it is never edited — gate:
      `PATH=/opt/node26/bin:$PATH pnpm specs:check && PATH=/opt/node26/bin:$PATH pnpm phase:status`

After T12 the PR of Part A opens. The security reviewer reads the route, the stream flag and the region lookup.

## Part B — Batch 3 (moves to `room-list-screen`; starts when the orchestrator says `design-system` merged)

- [ ] T13 — Reducer `room-list-state.ts` (`snapshot`, `changed`, `seq` rule), selectors for the filters, `room-fit.ts` mirror
      run against `room-fit-cases.json`; unit tests — gate:
      `PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/web exec vitest run src/features/room-list`
- [ ] T14 — Stream: `openSiteStream` takes `rooms: boolean`; the site reopens the stream when the player enters or leaves
      the list screen (resume by `Last-Event-ID`); `App` lands a signed-in player on the list; tests (fake stream,
      reconnect gets a new snapshot) — gate:
      `PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/web exec vitest run src/app src/shared && PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/web lint`
- [ ] T15 — `RoomListScreen`, `RoomRow`, `RoomFilters` from `design-system` components and tokens, fit badge with its reason,
      "not joinable now" rows; component tests including keyboard use — gate:
      `PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/web exec vitest run src/features/room-list && PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/web lint`
- [ ] T16 — Empty state with its two calls as disabled entry points and their reason; tests — gate:
      `PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/web exec vitest run src/features/room-list`
- [ ] T17 — i18n: every string in English and pt-BR with a key-parity test — gate:
      `PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/web exec vitest run src/shared`
- [ ] T18 — Restyle to canvas artboard 03 on the tokens; 390 px viewport check and contrast tests of the design system — gate:
      `PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/web lint && PATH=/opt/node26/bin:$PATH pnpm exec turbo run test:acceptance -- --grep @NFR-13`
- [ ] T19 — Acceptance steps for every `@RLU-` scenario; scenarios not edited — gate:
      `PATH=/opt/node26/bin:$PATH pnpm exec turbo run test:acceptance -- --grep @RLU-`

Part A: 12 tasks (batch 1: T1–T6, batch 2: T7–T12). Part B: 7 tasks (batch 3: T13–T19).
