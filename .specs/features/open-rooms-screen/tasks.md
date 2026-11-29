# Open rooms screen — Tasks

Spec: `spec.md` · Scenarios: `acceptance.draft.feature` (renamed with its steps in T6) · Branch: `feat/F3-open-rooms-screen` →
`phase/F3` (dependencies merged: `design-system`, `room-list-screen`, `open-rooms`)

Rules: i18n in English and pt-BR; tokens and components of `design-system`, never the canvas's inline styles; no raw colour or
font; no Blizzard asset or game screenshot; `acceptance.feature` not edited to pass; no test weakened; no contract, route or
`openapi.json` change (the routes exist); no mutation in any gate. Shares `RoomListScreen` and `App.tsx` with `quick-match`: small
commits, merge `origin/phase/F3` (no rebase) before each push. Prefix Node commands with `PATH=/opt/node26/bin:$PATH`. One
Conventional Commit per task, scope = `web`.

## Batch 1

- [x] T1 — API client `createRoom` and `joinRoom` (typed `RoomRefusal` with `reasons`), the pure map from a refusal to its message
      keys (`room-refusal.ts`: one key per code of `ROOM_REFUSALS`, `not-fit` listing its reasons), i18n en and pt-BR with key
      parity; unit tests (every code has a key in both languages, 201, each refusal status, a network failure) — gate:
      `PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/web exec vitest run src/shared src/features/room-list`
- [ ] T2 — `CreateRoomDialog` (Dialog): activity (the glossary's seven), difficulty (unlocked on the active character only), up to
      three tags, the character's ladder, core and era read-only; "Create" disabled with its reason (undeclared, agent offline, already
      in a room); a refusal keeps the form open; keyboard use; component tests — gate:
      `PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/web exec vitest run src/features/room-list && PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/web lint`
- [ ] T3 — `RoomRow`: tags on the facts line (OPW-04) and the Join column (OPW-03) with its disabled reasons (full, already started,
      the fit reasons) and the refusal shown on the row after a click; `TableBox` gets five columns; component tests for each
      reason and for the refusal — gate:
      `PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/web exec vitest run src/features/room-list && PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/web lint`
- [ ] T4 — Wiring: the head's "Create a room" button and the empty state's `onCreate`, the new props of `RoomListScreen`, and what
      `App.tsx` passes (`client`, `agentOnline`, `inRoom`, `onEntered` = the site refresh that shows the room screen); tests on the
      screen and on `App` — gate:
      `PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/web exec vitest run src/features src/app && PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/web typecheck && PATH=/opt/node26/bin:$PATH pnpm arch`
- [ ] T5 — The 390 px viewport check and the contrast tests of the design system; the form described in the PR with a screenshot —
      gate:
      `PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/web lint && PATH=/opt/node26/bin:$PATH pnpm exec turbo run test:acceptance -- --grep @NFR-13 --trace off`
- [ ] T6 — Acceptance steps for every `@OPW-` scenario; rename `acceptance.draft.feature` to `acceptance.feature` (replacing the stub)
      and add the `## Requirement Traceability` section to `spec.md` (renaming "Requirements to prove"); scenarios not edited — gate:
      `PATH=/opt/node26/bin:$PATH pnpm exec turbo run test:acceptance -- --grep @OPW- --trace off && PATH=/opt/node26/bin:$PATH pnpm acceptance:check`
