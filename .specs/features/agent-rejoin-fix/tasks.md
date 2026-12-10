# Agent rejoin fix — Tasks

Spec: `spec.md` · Scenarios: `acceptance.feature` · Branch: `feat/F3-agent-rejoin-fix` → `phase/F3` (it already holds this
plan).

Paths under `apps/agent/src-tauri` are given from there. Prefix Node commands with `PATH=/opt/node26/bin:$PATH` when
`node -v` is not 26. Build the agent window once in a fresh worktree (`pnpm --filter @d2rmm/agent build`) before pushing. No
gate runs mutation (ADR 026, ADR 029). This container has no Docker and no Windows OCR: the integration tests, the
acceptance scenarios, `ocr-real` and `ocr-variations` run in the pull request's CI; say so in the PR.

Rules: existing tests and scenarios are never edited to pass (rule 3); contracts first (rule 2); no screenshot; no name in a
span; Conventional Commits with scope `contracts`, `lobby-room`, `agent`.

**Rule 14**: `core/src/party.rs` is a reading module. T4 changes only its run state (`PartyProgress` reset), never a line
of the OCR reading; pinning tests first, then the change; `ocr-real` green and `ocr-variations` not regressing, counts in the
PR.

## Batch 1 — the API tells the agent (ARJ-01, ARJ-07)

- [x] T1 — `packages/contracts`: the agent stream message `room.assignment_ended` `{ roomId, reason: 'left' | 'removed' }`
      in the agent stream union; `pnpm contracts:openapi` (asyncapi regenerated; openapi unchanged); the Rust generated
      types regenerated the way the repository does it (find the script; run it once first). Contract tests — gate:
      `pnpm --filter @d2rmm/contracts test && pnpm contracts:openapi && git diff --exit-code -- packages/contracts/openapi.json`
- [x] T2 — `apps/api/src/platform/stream-projection.ts`: on `RoomMemberChanged` with change `left` or `removed`, the
      member's current agent (`agents.currentAgentOf`) gets `room.assignment_ended`; a confirmation or a host change sends
      the agent nothing new. Unit tests in `stream-projection.test.ts` (left, removed, confirmed, no agent) — gate:
      `pnpm --filter @d2rmm/api exec vitest run src/platform && pnpm --filter @d2rmm/api typecheck && pnpm --filter @d2rmm/api lint && pnpm arch`

## Batch 2 — the agent forgets (ARJ-02, ARJ-04, ARJ-05, ARJ-06)

- [x] T3 — `adapters/src/http/sse.rs`: decode `room.assignment_ended` into the runtime's event; `core`: on it, for the
      held room only, the same path as an ended room (ARL-01: drop the assignment, span event with reason `left` or
      `removed`). Unit tests (decode; held room dropped; another room ignored; span event without name) — gate:
      `cargo nextest run --workspace && cargo clippy --all-targets -- -D warnings`
- [x] T4 — [R14] `core/src/device_state.rs`: `confirmed_run` cleared by `replace_assignment(None)`, `ClearRoom` and an
      assignment of another room or run; the window view shows waiting until a new acceptance. `core/src/party.rs`: pinning
      tests first that a dropped assignment then the same run handed again resets `posted` (it does today through
      `follow(None)`; pin it), and that the same assignment twice with no end keeps `posted` and posts once (ARJ-05). Change
      only the run state if a pin fails — gate: as T3

- [x] T4b — ARJ-08 (D6): the window's room view knows whether the game runs (the same `game_running` check `beat.rs` and
      `watch_screen.rs` use); while it does not, the view says the game is closed instead of "you are in", with new strings
      in the window's en and pt-BR locales, and returns to the run's state when the game runs again. Unit tests (confirmed
      then closed; closed then opened; never confirmed and closed) — gate: as T3, plus
      `pnpm --filter @d2rmm/agent test && pnpm --filter @d2rmm/agent typecheck && pnpm --filter @d2rmm/agent lint`

## Batch 3 — acceptance (ARJ-01…ARJ-03)

- [x] T5 — Steps for the two scenarios (reuse the ARL and open-rooms steps; add only what is missing: "Alice leaves the
      room on the site", "Alice left the room on the site and her agent no longer holds a room", "Alice joins the room
      again from the room list"). `bddgen` over the whole suite after the last step edit — gate:
      `PATH=/opt/node26/bin:$PATH pnpm exec bddgen && pnpm acceptance:check && pnpm specs:check`
- [ ] T6 — Push, open the PR into `phase/F3` with the CI-only proofs listed (integration, acceptance, `ocr-real`,
      `ocr-variations` with before and after counts).
