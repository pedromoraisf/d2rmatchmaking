# Stream budget — Tasks

Spec: `spec.md` · Scenarios: `acceptance.feature` · Branch: `feat/F3-stream-budget` → `phase/F3` · No `design.md`
(Medium: one projection, one reducer, one hub, one load summary).

Rules: no mutation in any gate (rule 12); no test or sensor loosened; every load check stays (RLS-18 included);
contracts regenerated and committed in the task that edits them, and **only in the contracts batch, when the
orchestrator says it is this feature's turn (AD-035)**; `acceptance.feature` not edited to pass, its steps written with the
task that builds the behaviour, in `tests/acceptance/steps/stream-budget.steps.ts`; a task that changes the load journey runs
`pnpm test:load` and `node --test scripts/load/check/full-summary.check.mjs` (lessons); a route task runs the whole API
integration suite. Prefix Node commands with `PATH=/opt/node26/bin:$PATH`. The load gate is the nightly's `load` suite (the
image build fails behind the cloud proxy): the worker asks the orchestrator to dispatch it.

Order of dispatch: **Batch 1 (measure) and Batch 2 (cuts that edit no contract) first; Batch 3 waits for the
contracts turn; Batch 4 is the proof.** After batch 1 the orchestrator reviews the numbers and picks which of T4 to T9
run (Q1, Q4 of `spec.md`).

## Batch 1: measure before cutting (SBG-01, SBG-04 spike)

- [x] T1 — Load summary: split "other" into keep-alive comments, response headers and response bodies by route group of
      the journey (SBG-01): `bytes.mjs` / `summary.mjs` / `write-summary.mjs` carry `otherBreakdownPerPlayerHour`,
      `load:publish` and the nightly's load section show it. The unit tests come first and assert bytes in every step,
      not only in the total (lessons: a per-step check). Gate:
      `PATH=/opt/node26/bin:$PATH node --test scripts/test/load/*.test.mjs scripts/test/load-scripts.test.mjs scripts/test/nightly*.test.mjs`
- [x] T2 — Model the "other" bytes of the 46275434590 run from the journey's calls (count per match × measured
      response size), and write the split with the per-route headers into `.specs/features/stream-budget/measure.md`, so
      the orchestrator can pick SBG-05's cuts before a nightly spends a run. Gate: `pnpm format:check` and a unit test that
      the model's total is within 2 % of the run's 121,928.
- [x] T3 — Spike, nothing shipped: gzip with a sync flush per event on a local API against the journey's frames (site
      stream, agent stream), measured saving per event type and the time to the first byte of an event; the result
      goes in `measure.md` with a verdict on the two conditions of SBG-04. Gate: the numbers in `measure.md`; a
      unit test that a compressed stream's events inflate to the frames the plain stream writes.

## Batch 2: cuts that edit no contract

- [x] T4 — (done, proof and site half) The domain test that no stage change alone changes a mark but `created`'s (the host's
      observation confirms the host), the site's reducer reading an empty member list as "unchanged", and the `@SBG-02` steps.
      The projection that sends `members: []` is **T8b** below: the site parses every event with `SiteStreamEvent`, whose
      `room.stage_changed` has `members: z.array(Member).min(1)`, so an empty list is dropped by the site until the contract
      allows it (found by the full acceptance run: the room stayed on "Created"). Gate:
      `PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/api exec vitest run src/modules/lobby-room && PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/web exec vitest run src/app`
- [x] T5 — Rate limit per account on `GET /v1/stream` and `GET /v1/rooms` (SBG-06), over `platform/http/route-limit.ts` with
      the conservative defaults, 429 with `Retry-After`, a counter and span attribute without a person's name or id (rule
      10), the whole API integration suite, and the `@SBG-06` steps. A 429 on the routes is a documented answer: if
      that edits `openapi.json` it moves to Batch 3. Gate:
      `DOCKER_CONFIG=<empty-config-dir> PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/api exec vitest run -c vitest.integration.config.ts && PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/api exec vitest run src/platform && PATH=/opt/node26/bin:$PATH pnpm contracts:check && PATH=/opt/node26/bin:$PATH pnpm exec turbo run test:acceptance -- --grep @SBG-06`
- [x] T6 — Compressed stream (SBG-04, Q1 decided): the API compresses a stream whose request sends `Accept-Encoding: gzip`
      with a sync flush after every write (event and keep-alive), plain otherwise; a hub test with a fake clock that each
      event inflates at once; the agent's HTTP client gets the `reqwest` `gzip` feature only (no reading module; `cargo deny`
      and the agent's stream tests); the `@SBG-04` scenarios move from `acceptance.draft.feature` to `acceptance.feature` with
      their steps. Gate:
      `PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/api exec vitest run src/platform && DOCKER_CONFIG=<empty-config-dir> PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/api exec vitest run -c vitest.integration.config.ts && cargo nextest run --manifest-path apps/agent/src-tauri/Cargo.toml -p d2rmm-agent-adapters --lib && (cd apps/agent/src-tauri && cargo deny --locked check) && PATH=/opt/node26/bin:$PATH pnpm exec turbo run test:acceptance -- --grep @SBG-04`
- [x] T6b — The load summary reads a compressed stream (SBG-04, SBG-01): the journey counts each frame decoded, so with gzip the
      frames outweigh the metered bytes; the summary scales each event to the wire (`streamWireRatio`, the metered bytes minus the
      HTTP answers over the frames), says so in the nightly report, and keeps the stream overhead inside the compressed streams.
      Unit tests first. Gate:
      `PATH=/opt/node26/bin:$PATH node --test scripts/test/load/*.test.mjs scripts/test/load-scripts.test.mjs scripts/test/nightly*.test.mjs`
- [x] T7b — The journey models the product (orchestrator, 2026-11-29): the provisioner registers each player's character, declares
      it and reads the character id and the account id once (`provision.mjs`, four untimed requests), the plan carries them, and
      the journey's join sends the character id without reading `GET /v1/me/characters` again, as the site's queue form does
      (`QueuePanel` takes `characters` from its state and re-reads on `characters.updated`). measure.md gives the number both
      ways. Unit tests first. Gate:
      `PATH=/opt/node26/bin:$PATH node --test scripts/test/load/*.test.mjs scripts/test/load-scripts.test.mjs scripts/test/nightly*.test.mjs && PATH=/opt/node26/bin:$PATH pnpm test:harness`
- ~~T7 — the `Connection` and `Keep-Alive` heads of every answer (about 28,000 on the meter)~~ — not done (orchestrator,
  2026-12-10): held since 2026-11-29 for a staging check of what the proxy sends the client, and no longer needed: the
  load run already measures 124,005 B a player-hour at 100 players, under the 125,000 target (SBG, brief input 3). Recorded
  in the phase `decisions.md` to confirm.
- ~~T7c — other header and body cuts (SBG-05)~~ — none planned: heads are already 116 to 181 bytes, and the `POST /v1/queue/tickets` body
  cut was declined (the site reads it). SBG-05 stays a requirement the held T7 and the contracts batch (T9) may still serve.

## Batch 3: contract cuts (wait for the orchestrator: AD-035)

- [x] T8 — Members of the site's stream events without `characterId` and `team` (SBG-03, taken back after the load run of
      `8d845354` ended 108 bytes over): `SiteMember` in the contract, `siteMember()` in the projection, the site's reducer typed on it,
      `closed` no longer lists the members (SBG-02), `asyncapi.json` regenerated, the `@SBG-03` scenario back in `acceptance.feature`.
      No reader of either field: a grep of `apps/web`, `tests/acceptance` and `scripts/load`. Gate:
      `PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/contracts exec vitest run && PATH=/opt/node26/bin:$PATH pnpm contracts:openapi && git add packages/contracts && PATH=/opt/node26/bin:$PATH pnpm contracts:check && PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/api exec vitest run src && PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/web exec vitest run && PATH=/opt/node26/bin:$PATH pnpm exec turbo run test:acceptance -- --grep @SBG-`
- [x] T8b — Site `room.stage_changed` with `members: []` (SBG-02, the projection half of T4): the contract
      `RoomStageChangedEvent.members` accepts an empty list (`min(0)`), the projection lists the members only for `created`,
      `expired` and `closed` (the change is in `git show f8c47e28 -- apps/api/src/platform`), regenerated `asyncapi.json`, and
      the `@SBG-02` scenarios green. Gate: as T8, plus
      `PATH=/opt/node26/bin:$PATH pnpm exec turbo run test:acceptance -- --grep @SBG-02`
- [x] T9 — `POST /v1/queue/tickets` answers `{ id, status }` only (SBG-05; the status keeps queues QUE-01's "waiting ticket" true): the contract (`JoinQueueResponse`), the route, the site's client, the
      queue form (it stays sending until the queue read that follows has returned) and the app (`onJoined` reads the queue); the site
      already read the ticket again right after a join, and `queue.updated` carries the same view. Tests name SBG-05; the `@SBG-05`
      scenario is in `acceptance.feature`. Gate:
      `DOCKER_CONFIG=<empty-config-dir> PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/api exec vitest run -c vitest.integration.config.ts && PATH=/opt/node26/bin:$PATH pnpm contracts:openapi && git add packages/contracts && PATH=/opt/node26/bin:$PATH pnpm contracts:check && PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/web exec vitest run`

## Batch 5: review of #237

- [x] T12 — Write the accepted cross-version breaks of SBG-03 and SBG-05 in `spec.md` and `measure.md`, with the backpressure note (docs).
- [x] T13 — The site's defence (SBG-09): an event that fails its parse reads the state again and records a span; a 2xx join answer that
      does not parse is a join. Unit tests first. Gate:
      `PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/web exec vitest run && PATH=/opt/node26/bin:$PATH pnpm typecheck && PATH=/opt/node26/bin:$PATH pnpm lint`

## Batch 4: proof

- [x] T10 — `stream-events.md` after the cuts (fields, readers, measured bytes, each saving) (SBG-08), the load journey checks
      unchanged (RLS-18 still 15,000), `full-summary.check.mjs` expecting the new per-step fields. Gate:
      `PATH=/opt/node26/bin:$PATH pnpm format:check && PATH=/opt/node26/bin:$PATH pnpm specs:check && node --test scripts/load/check/full-summary.check.mjs`
- [x] T11 — (done 2026-12-01: run 46718786940 on `phase/F3` a5196ac0, 124,005 B a player-hour at 100 players, 0 errors, all checks green; the ceiling proposal is in the phase `decisions.md`, To confirm) The nightly's `load` run on the last commit, dispatched by the orchestrator (`gh workflow run nightly.yml --ref
feat/F3-stream-budget -f suites=load`): the PR description states bytes per player-hour at 100 players before and
      after, by event type and by route group; at or below 125,000, or what remains with its cost, and the proposed
      `load.bytes_per_player_hour` ceiling and baseline for `decisions.md → To confirm` (SBG-07). Gate: all checks of the
      run green, 100 players, 0 errors.
