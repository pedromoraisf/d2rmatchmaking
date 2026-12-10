# Game closed mirror — Tasks

Spec: `spec.md` · Scenarios: `acceptance.feature` · Branch: `feat/F3-game-closed-mirror` → `phase/F3` (it already holds
this plan and the principle in AGENTS.md).

Paths under `apps/agent/src-tauri` are given from there. Prefix Node commands with `PATH=/opt/node26/bin:$PATH` when
`node -v` is not 26. Build the agent window once in a fresh worktree (`pnpm --filter @d2rmm/agent build`) before pushing.
No gate runs mutation (ADR 026, ADR 029). This container has no Docker and no Windows OCR: integration tests, acceptance
scenarios, `ocr-real` and `ocr-variations` run in the pull request's CI; say so in the PR.

Rules: existing tests and scenarios are never edited to pass (rule 3); contracts first (rule 2); no screenshot; no name or
account id in a span; Conventional Commits with scope `contracts`, `lobby-room`, `web`, `agent`.

**Rule 14**: `core/src/party.rs` is a reading module. T5 changes only its run state, never a line of the OCR reading;
pinning tests first, then the change; `ocr-real` green and `ocr-variations` not regressing, counts in the PR.

## Batch 1 — the room marks the member (GCM-01, GCM-03, GCM-04, GCM-06, GCM-08)

- [x] T1 — `packages/contracts`: the member change `game_closed` in `room.member_changed`, and the member field the room
      snapshot uses (e.g. `gameClosed`), beside `elsewhere`; `pnpm contracts:openapi`; Rust types regenerated if the agent
      stream changes (it should not). Gate:
      `pnpm --filter @d2rmm/contracts test && pnpm contracts:openapi`
- [ ] T2 — `lobby-room/domain/lobby-room.ts`: a `gameClosed` member mark set by a new method (e.g. `gameStopped(accountId)`)
      for a confirmed member of a `created` or `active` room only, lifted by `observe` on the room's game name for the
      current run (as ARL-10's return); stage, host, ready check and run untouched. Domain unit tests first (each GCM-04
      case). Gate: `pnpm --filter @d2rmm/api exec vitest run src/modules/lobby-room && pnpm --filter @d2rmm/api typecheck`
- [ ] T3 — `lobby-room/application`: on `AgentPresenceChanged` with `gameRunning: false`, find the account's live room
      (through the module's ports) and apply T2, saving and publishing `RoomMemberChanged` `game_closed`; the persistence
      adapter stores the mark (a new migration if the member row needs a column; never edit a committed one); the room
      snapshot and `stream-projection.ts` carry it. Span attribute: the change name only. Unit tests (use case with fakes,
      projection) and an integration test of the repository. Gate:
      `pnpm --filter @d2rmm/api test && pnpm --filter @d2rmm/api typecheck && pnpm --filter @d2rmm/api lint && pnpm arch`

## Batch 2 — the site shows it (GCM-02, GCM-07)

- [ ] T4 — `apps/web`: the room screen and the member rows show "Game closed" / "Jogo fechado" for a member with the mark
      (over "elsewhere" and "Confirmed by the agent"), from the snapshot and from `room.member_changed`; strings in
      `en.json` and `pt-BR.json`. Unit tests of the view. Gate:
      `pnpm --filter @d2rmm/web test && pnpm --filter @d2rmm/web typecheck && pnpm --filter @d2rmm/web lint`

## Batch 3 — the agent reads again (GCM-05)

- [ ] T5 — [R14] `core`: when the game stops running, forget `confirmed_run` and the Party progress of the held
      assignment, keep the assignment (the window keeps ARJ-08). `party.rs`: pinning tests first of today's run state, then
      only the run-state change. Unit tests (game stops → posts again once the name is read; game keeps running → posts
      once). Gate: `cargo nextest run --workspace && cargo clippy --all-targets -- -D warnings`

## Batch 4 — proof

- [ ] T6 — `tests/acceptance/steps/game-closed-mirror.steps.ts`: only the missing steps ("Alice's agent reports that the
      game is (not) running", "… shows … "Game closed""); reuse the ARJ/ARL steps as written. `bddgen`,
      `pnpm acceptance:check`, `pnpm specs:check`; `docs/engineering/stream-events.md` and `docs/domain/events.md` list the
      new change. Gate: `pnpm acceptance:check && pnpm specs:check`

## Checks

| Criterion      | Proof                                              |
| -------------- | -------------------------------------------------- |
| GCM-01, GCM-02 | `@GCM-01` scenario; projection and view unit tests |
| GCM-03         | `@GCM-03` scenario; domain unit test               |
| GCM-04         | domain unit tests                                  |
| GCM-05         | Rust unit tests (core, party.rs pins)              |
| GCM-06         | contracts drift check                              |
| GCM-07         | i18n check                                         |
| GCM-08         | span unit test                                     |
