# Open rooms — Tasks

Spec: `spec.md` · Design: `design.md` · Scenarios: `acceptance.draft.feature` (Part A moves to `acceptance.feature` in T10, Part B
with the split in T11) · Branch: `feat/F3-open-rooms` → `phase/F3`

Rules: domain pure (`now` passed in, no I/O); no test weakened, `acceptance.feature` and the scenarios not edited to pass; no
`packages/contracts` edit and no regeneration of `openapi.json` / `asyncapi.json` before the orchestrator says it is this
feature's turn (AD-035: room-screens, then profile, then open-rooms): that is **Batch 2**, T5 only; committed migrations never
edited; no game screenshot; no mutation in any gate (rule 12, ADR 029); i18n and telemetry in the task that adds the path. Prefix
Node commands with `PATH=/opt/node26/bin:$PATH`; integration needs Docker (`DOCKER_CONFIG=<dir holding {}>`). One Conventional
Commit per task, scope = module (`feat(lobby-room): …`). The first task of a session: `git fetch --unshallow origin` if shallow.

## Batch 1: domain, data, use cases (no contract edit)

- [ ] T1 — Domain: `room-tags.ts` (`ROOM_TAGS`, `parseTags`, `capacityOf`), `LobbyRoom.open`, `LobbyRoom.join`, `isReadyToStart`
      used by `observe` and `leave`, the unconfirmed joiner confirmed in an `active` leveling room, `tags` and `source` on the
      room and `restore`; unit tests on every rule and boundary (7/8 and 8/8, each stage × mode of OPR-08, PvP last slot,
      host alone, joiner into `active`, join order after a leaver, already member, the existing tests unchanged) — gate:
      `PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/api exec vitest run src/modules/lobby-room/domain`
- [ ] T2 — Data: migration `0013_open_rooms` (`tags`, `source`, checks); the Postgres repository stores and restores them and
      inserts a member into an existing room (`save` handles a new member row); `listingOf` and the row mapper carry `tags`;
      unit and integration tests (insert, restore, a join persisted, null tags on an old room, tag check rejects a bad value) —
      gate:
      `DOCKER_CONFIG=<empty-config-dir> PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/api exec vitest run -c vitest.integration.config.ts src/modules/lobby-room`
- [ ] T3 — Application: `createRoom` and `joinRoom` with the ports `RoomEntryChecks`, `QueueExit`, `OpenCheckOf` and
      `RoomCreationLimits` (Result outcomes for every refusal of OPR-03, OPR-04, OPR-07, OPR-08); unit tests with fakes (every
      refusal alone and combined in the design's order, the ticket survives a refused join, the ticket goes on a success, the
      limit counts only successes, a case from `room-fit-cases.json`) — gate:
      `PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/api exec vitest run src/modules/lobby-room/application`
- [ ] T4 — Wiring: Matchmaking exports `leaveQueueOf` and its open-check read in `index.ts`; `main/` builds `RoomEntryChecks`,
      `QueueExit` and the limit store (in memory, ADR 006, rebuilt empty at start); the use cases are on the Lobby Room public
      port; `pnpm arch` green — gate:
      `PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/api exec vitest run src/modules src/main && PATH=/opt/node26/bin:$PATH pnpm arch`

## Batch 2: contracts (only when the orchestrator says it is this feature's turn)

- [ ] T5 — Contracts: `RoomTag`, `tags` on `RoomListRow` and `RoomView`, `CreateRoomRequest`, `JoinRoomRequest`, the refusal
      bodies, `joined` in `RoomMemberChange`, the two routes in OpenAPI and the member change in AsyncAPI; schema tests; the
      Rust types unchanged (`cargo run -p xtask -- contracts` leaves no diff); OpenAPI and AsyncAPI regenerated and committed —
      gate:
      `PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/contracts exec vitest run && PATH=/opt/node26/bin:$PATH pnpm contracts:openapi && git add packages/contracts && PATH=/opt/node26/bin:$PATH pnpm contracts:check`

## Batch 3: routes, stream, telemetry, docs, acceptance

- [ ] T6 — Routes `POST /v1/rooms` and `POST /v1/rooms/:id/join` (session and same-origin guards, strict body schemas, the
      status of every refusal); integration tests (201, every refusal, 401, 403, another region 404, a character of another
      player, two joins for the last slot at once, the quick-match ticket removed); the whole API integration suite incl.
      `openapi.int.test.ts` — gate:
      `DOCKER_CONFIG=<empty-config-dir> PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/api exec vitest run -c vitest.integration.config.ts && PATH=/opt/node26/bin:$PATH pnpm contracts:check && PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/api typecheck`
- [ ] T7 — Stream and listing: a join reaches the joiner's agent as `room.assigned` and the members' sites as
      `room.member_changed{joined}`; the projector's row carries `tags`; a full room is `removed(full)` and a freed slot is `added`
      again; tests (stream-hub integration: joiner's agent receives the assignment and no command, the others' agents unchanged;
      projector unit tests on a fake clock: join, full, leave-reopens, host-leaves) — gate:
      `DOCKER_CONFIG=<empty-config-dir> PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/api exec vitest run -c vitest.integration.config.ts src/platform src/modules/lobby-room && PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/api exec vitest run src/modules/lobby-room`
- [ ] T8 — Telemetry: spans `lobby.create-room` and `lobby.join-room`, counters `d2r.rooms.opened` and `d2r.rooms.join_refused`
      (AD-087 list and the dashboard panel); tests with an in-memory exporter and `reader.collect()`, no name or id of a person
      in any attribute — gate:
      `PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/api exec vitest run src && PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/telemetry exec vitest run`
- [ ] T9 — Docs: `docs/domain/invariants.md` (INV-03, INV-04, INV-06 rows take their revised wording; the proposed bullet on a
      room created from the list becomes a row), `docs/domain/glossary.md` (`RoomTag` in force with the set),
      `docs/domain/events.md` and `docs/engineering/stream-events.md` (`joined`), `docs/engineering/telemetry.md` (the spans and
      counters), the PRD untouched — gate:
      `PATH=/opt/node26/bin:$PATH pnpm exec prettier --check docs/domain docs/engineering && PATH=/opt/node26/bin:$PATH pnpm specs:check`
- [ ] T10 — Acceptance steps for every Part A scenario in `tests/acceptance/steps/open-rooms.steps.ts` (the stack's fake clock,
      the test control that seeds rooms and members, the list stream read as a client, a second player and agent); move the
      `@OPR-` scenarios from the draft to `acceptance.feature` unchanged, add the `## Requirement Traceability` section to
      `spec.md` for OPR-01…16 (renaming "Requirements to prove" there), run `bddgen` over the whole suite before committing —
      gate:
      `PATH=/opt/node26/bin:$PATH pnpm exec turbo run test:acceptance -- --grep @OPR- --trace off && PATH=/opt/node26/bin:$PATH pnpm acceptance:check`

## Batch 4: staging bots

- [ ] T11a — Bots: the input `scenario` (`queue` | `join-open-room` | `host-open-room`) in `staging-bots.yml` and
      `scripts/staging/bots.mjs`, the two scenarios of the design § Staging bots, a refusal of a non-staging target before
      any request, the skill `staging-bots` and its notes; unit tests in `scripts/staging` (input validation, the room
      choice, the refusal) and a dry run against the acceptance stack for `@OPR-16` — gate:
      `PATH=/opt/node26/bin:$PATH pnpm exec node --test scripts/staging && PATH=/opt/node26/bin:$PATH pnpm exec turbo run test:acceptance -- --grep @OPR-16 --trace off`

## Batch 5: site (starts when the orchestrator says `design-system` and `room-list-screen` merged)

- [ ] T11 — Split Part B into its own feature `open-rooms-screen` (like `room-list`'s T12): its `spec.md` takes OPW-01…06
      with their sources and decisions, `acceptance.draft.feature` takes the `@OPW-` scenarios, `tasks.md` takes T12 and T13;
      this feature's spec, draft and tasks drop them; `pnpm specs:check` and `pnpm acceptance:check` stay green — gate:
      `PATH=/opt/node26/bin:$PATH pnpm specs:check && PATH=/opt/node26/bin:$PATH pnpm acceptance:check`
- [ ] T12 — Site: `CreateRoomDialog`, `use-create-room`, `use-join-room`, the Join action and the tags on `RoomRow`, the enabled
      entry points of the empty state and header; i18n en and pt-BR with key parity; tokens and components only; component
      tests including keyboard use and each disabled reason — gate:
      `PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/web exec vitest run src/features/room-list src/shared && PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/web lint`
- [ ] T13 — Acceptance steps for every `@OPW-` scenario, the 390 px viewport check, the create form described in the PR with a
      screenshot; scenarios not edited — gate:
      `PATH=/opt/node26/bin:$PATH pnpm exec turbo run test:acceptance -- --grep @OPW- --trace off && PATH=/opt/node26/bin:$PATH pnpm acceptance:check`

Part A: T1–T11a (batches 1–4). Part B: T11–T13 (batch 5, in `open-rooms-screen` after the split).
