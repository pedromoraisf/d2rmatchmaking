# Open rooms — Tasks

Spec: `spec.md` · Design: `design.md` · Scenarios: `acceptance.feature` · Branch: `feat/F3-open-rooms` → `phase/F3`

Rules: domain pure (`now` passed in, no I/O); no test weakened, `acceptance.feature` and the scenarios not edited to pass; no
`packages/contracts` edit and no regeneration of `openapi.json` / `asyncapi.json` before the orchestrator says it is this
feature's turn (AD-035: room-screens, then profile, then open-rooms): that is **Batch 2**, T5 only; committed migrations never
edited; no game screenshot; no mutation in any gate (rule 12, ADR 029); i18n and telemetry in the task that adds the path. Prefix
Node commands with `PATH=/opt/node26/bin:$PATH`; integration needs Docker (`DOCKER_CONFIG=<dir holding {}>`). One Conventional
Commit per task, scope = module (`feat(lobby-room): …`). The first task of a session: `git fetch --unshallow origin` if shallow.

## Batch 1: split, domain, data, use cases (no contract edit)

- [x] T11 — Split the site part into its own feature `open-rooms-screen` (like `room-list`'s T12): its spec takes OPW-01…06 with
      their sources, proof and decisions, its draft takes the `@OPW-` scenarios, its tasks take the site work; this feature's
      spec, draft and tasks drop them — gate:
      `PATH=/opt/node26/bin:$PATH pnpm specs:check && PATH=/opt/node26/bin:$PATH pnpm acceptance:check`

- [x] T1 — Domain: `room-tags.ts` (`ROOM_TAGS`, `parseTags`, `capacityOf`), `LobbyRoom.open`, `LobbyRoom.join`, `isReadyToStart`
      used by `observe` and `leave`, the unconfirmed joiner confirmed in an `active` leveling room, `tags` and `source` on the
      room and `restore`; unit tests on every rule and boundary (7/8 and 8/8, each stage × mode of OPR-08, PvP last slot,
      host alone, joiner into `active`, join order after a leaver, already member, the existing tests unchanged) — gate:
      `PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/api exec vitest run src/modules/lobby-room/domain`
- [x] T2 — Data: migration `0014_open_rooms` (`tags`, `source`, checks); the Postgres repository stores and restores them and
      inserts a member into an existing room (`save` upserts every member, so a join and a rejoin work); the row mapper carries `tags` in T7, because the row is a contract;
      unit and integration tests (insert, restore, a join persisted, null tags on an old room, tag check rejects a bad value) —
      gate:
      `DOCKER_CONFIG=<empty-config-dir> PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/api exec vitest run -c vitest.integration.config.ts src/modules/lobby-room`
- [x] T3 — Application: `createRoom` and `joinRoom` with the ports `RoomEntryChecks`, `QueueExit`, `OpenCheckOf` and
      `RoomCreationLimits` (Result outcomes for every refusal of OPR-03, OPR-04, OPR-07, OPR-08); unit tests with fakes (every
      refusal alone and combined in the design's order, the ticket survives a refused join, the ticket goes on a success, the
      limit counts only successes, a case from `room-fit-cases.json`) — gate:
      `PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/api exec vitest run src/modules/lobby-room/application`
- [x] T4 — Wiring: Matchmaking exports `leaveQueueOf` and its open-check read in `index.ts`; `main/` builds `RoomEntryChecks`,
      `QueueExit` and the limit store (in memory, ADR 006, rebuilt empty at start); the use cases are on the Lobby Room public
      port; `pnpm arch` green — gate:
      `PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/api exec vitest run src/modules src/main && PATH=/opt/node26/bin:$PATH pnpm arch`

## Batch 2: contracts (only when the orchestrator says it is this feature's turn)

- [x] T5 — Contracts: `RoomTag`, `tags` on `RoomListRow` and `RoomView`, `CreateRoomRequest`, `JoinRoomRequest`, the refusal
      bodies, `joined` in `RoomMemberChange`, the member change in AsyncAPI, `tags` on the list row (the row mapper and the stream carry it from here); the two routes themselves appear in OpenAPI with T6, which registers them; schema tests; the
      Rust types unchanged (`cargo run -p xtask -- contracts` leaves no diff); OpenAPI and AsyncAPI regenerated and committed —
      gate:
      `PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/contracts exec vitest run && PATH=/opt/node26/bin:$PATH pnpm contracts:openapi && git add packages/contracts && PATH=/opt/node26/bin:$PATH pnpm contracts:check`

## Batch 3: routes, stream, telemetry, docs, acceptance

- [x] T6 — Routes `POST /v1/rooms` and `POST /v1/rooms/:id/join` (session and same-origin guards, strict body schemas, the
      status of every refusal); integration tests (201, every refusal, 401, 403, another region 404, a character of another
      player, two joins for the last slot at once, the quick-match ticket removed); the whole API integration suite incl.
      `openapi.int.test.ts` — gate:
      `DOCKER_CONFIG=<empty-config-dir> PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/api exec vitest run -c vitest.integration.config.ts && PATH=/opt/node26/bin:$PATH pnpm contracts:check && PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/api typecheck`
- [x] T7 — Stream and listing: a join reaches the joiner's agent as `room.assigned` and the members' sites as
      `room.member_changed{joined}`; the projector's row carries `tags`; a full room is `removed(full)` and a freed slot is `added`
      again; tests (stream-hub integration: joiner's agent receives the assignment and no command, the others' agents unchanged;
      projector unit tests on a fake clock: join, full, leave-reopens, host-leaves) — gate:
      `DOCKER_CONFIG=<empty-config-dir> PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/api exec vitest run -c vitest.integration.config.ts src/platform src/modules/lobby-room && PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/api exec vitest run src/modules/lobby-room`
- [x] T8 — Telemetry: spans `lobby.create-room` and `lobby.join-room`, counters `d2r.rooms.opened` and `d2r.rooms.join_refused`
      (AD-087 list and the dashboard panel); tests with an in-memory exporter and `reader.collect()`, no name or id of a person
      in any attribute — gate:
      `PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/api exec vitest run src && PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/telemetry exec vitest run`
- [x] T9 — Docs: `docs/domain/invariants.md` (INV-03, INV-04, INV-06 rows take their revised wording; the proposed bullet on a
      room created from the list becomes a row), `docs/domain/glossary.md` (`RoomTag` in force with the set),
      `docs/domain/events.md` and `docs/engineering/stream-events.md` (`joined`), `docs/engineering/telemetry.md` (the spans and
      counters), the PRD untouched — gate:
      `PATH=/opt/node26/bin:$PATH pnpm exec prettier --check docs/domain docs/engineering && PATH=/opt/node26/bin:$PATH pnpm specs:check`
- [x] T10 — Acceptance steps for every Part A scenario in `tests/acceptance/steps/open-rooms.steps.ts` (the stack's fake clock,
      the test control that seeds rooms and members, the list stream read as a client, a second player and agent); move the
      `@OPR-` scenarios from the draft to `acceptance.feature` unchanged, add the `## Requirement Traceability` section to
      `spec.md` for OPR-01…16 (renaming "Requirements to prove" there), run `bddgen` over the whole suite before committing —
      gate:
      `PATH=/opt/node26/bin:$PATH pnpm exec turbo run test:acceptance -- --grep @OPR- --trace off && PATH=/opt/node26/bin:$PATH pnpm acceptance:check`

## Batch 4: staging bots

- [x] T12 — Bots: the input `scenario` (`queue` | `join-open-room` | `host-open-room`) in `staging-bots.yml` and
      `scripts/staging/bots.mjs`, the two scenarios of the design § Staging bots, a refusal of a non-staging target before
      any request, the skill `staging-bots` and its notes; unit tests in `scripts/test/staging-bots-*` (the plan, the workflow) and
      two runs against the real app on a real clock in `staging-bots.int.test.ts` (OPR-16 has no acceptance scenario, as SBT-05…SBT-10 have none) — gate:
      `PATH=/opt/node26/bin:$PATH node --test scripts/test/staging-bots-*.test.mjs && DOCKER_CONFIG=<empty-config-dir> PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/api exec vitest run -c vitest.integration.config.ts src/main/__tests__/staging-bots`

Part B (the site) is the feature `open-rooms-screen`, split off by T11 (done in this batch's commit), which waits for `design-system` and `room-list-screen`.
