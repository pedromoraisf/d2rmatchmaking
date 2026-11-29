# Room list — Tasks

Spec: `spec.md` · Design: `design.md` · Scenarios: `acceptance.feature` · Branch: `feat/F3-room-list` → `phase/F3`

Rules: domain pure (`now` passed in); contracts regenerated and committed in the task that changes a route or an event;
a route task runs the whole API integration suite; committed migrations never edited; no test weakened;
`acceptance.feature` not edited to pass; no game screenshot; no mutation in any gate (rule 12, ADR 029). Prefix Node
commands with `PATH=/opt/node26/bin:$PATH`; Docker for integration (`DOCKER_CONFIG=<dir holding {}>`).

This file is the API part (`RLS-`): it needs nothing and merges alone, so `open-rooms` and `stream-budget` can start. The site
screen (`RLU-`) is its own feature, `room-list-screen`, split off here by T12 (its spec, scenarios and tasks), so this PR
carries no scenario whose steps need the unbuilt screen. T12 runs before T10: playwright-bdd fails generation on a scenario with
no step, so the acceptance gate of T10 needs the screen's scenarios out of this feature's file.

## Batch 1: facts, contract, query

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

## Batch 2: stream, acceptance, load, split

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
- [x] T9 — Telemetry of the flush: span `lobby.room-list.flush`, counter increments by kind, the hub's delivery span
      unchanged; tests; `docs/engineering/stream-events.md` gains `rooms.snapshot` and `rooms.changed` (fields, who reads
      them, frame bytes sampled with `frameBytes`) and `docs/domain/events.md` and the glossary move the room-list
      terms from "Proposed" to in force — gate:
      `PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/api exec vitest run src && PATH=/opt/node26/bin:$PATH pnpm exec prettier --check docs/engineering/stream-events.md docs/domain`
- [x] T10 — Acceptance steps for every `@RLS-` scenario in `tests/acceptance/steps/room-list.steps.ts` (the stack's
      fake clock, a test control that seeds rooms and moves their members, the stream read as a client); scenarios not
      edited — gate:
      `PATH=/opt/node26/bin:$PATH pnpm exec turbo run test:acceptance -- --grep @RLS-`
- [ ] T11 — Load journey: every site VU opens its stream with `rooms=1`; test control `POST /__test/rooms/seed` (10 open
      rooms, 6 changes per room-hour, `local.ts` only); the step summary reports `rooms.snapshot` and `rooms.changed` bytes
      by event type and the list's bytes per player-hour; `full-summary.check.mjs` checks the 15,000 ceiling (RLS-18);
      the PR states bytes per player-hour before and after — gate:
      `DOCKER_CONFIG=<empty-config-dir> PATH=/opt/node26/bin:$PATH pnpm test:load:smoke && PATH=/opt/node26/bin:$PATH pnpm test:load && node --test scripts/load/check/full-summary.check.mjs`
      **Not ticked: the load run itself did not run here.** Done and green: the journey opens every site stream with `rooms=1`,
      the run keeps ten listed rooms and changes one every 90 seconds (`lib/listed-rooms.mjs`, driven by the orchestrator through `psql`
      and the outbox, because the load API has no acceptance controls), the two list events are counted by name, and the full-run
      check holds the 15,000 ceiling; `pnpm test:harness` passes (787). `pnpm test:load:smoke` stops at the image build in this
      cloud session: `RUN npm install -g corepack@0.36.0` inside `docker build` fails with `SELF_SIGNED_CERT_IN_CHAIN` (the
      session's egress proxy re-signs TLS and the build container does not trust it). The run belongs to CI or the nightly; the
      before and after bytes per player-hour go in the PR from there.

- [x] T12 — Split the screen off (done before T10): `.specs/features/room-list-screen/` holds the `RLU-` requirements,
      their sources, decisions D-06 and D-07, the design notes, `tasks.md` (T1–T7, the old T13–T19) and the scenarios as
      `acceptance.draft.feature` (moved unchanged; the name keeps playwright-bdd from reading them before their steps exist);
      this feature keeps `RLS-` only — gate:
      `PATH=/opt/node26/bin:$PATH pnpm specs:check && PATH=/opt/node26/bin:$PATH pnpm phase:status`

After T10 and T11 the PR opens. The security reviewer reads the route, the stream flag and the region lookup.
