# Quick match — Tasks

Spec: `spec.md` · Scenarios: `acceptance.draft.feature` (renamed with its steps in T7) · Branch: `feat/F3-quick-match` → `phase/F3`
(after `open-rooms`, merged; the wiring waits for `room-list-screen`, PR #234)

Rules: no API, route or contract change (★6: stop and ask if one turns up; `packages/contracts` is one feature at a time); i18n in
English and pt-BR with key parity; tokens and components of `design-system`, never the canvas's inline styles; no raw colour or
font; no Blizzard asset or game screenshot; `acceptance.feature` and the scenarios not edited to pass; no test weakened; no
mutation in any gate (rule 12, ADR 029); a span or counter in the task that adds the path (rule 10). Prefix Node commands with
`PATH=/opt/node26/bin:$PATH`. One Conventional Commit per task, scope = `web`, each gate run once.

There is no API or application work in this feature: `queues`, `ready-check` and `open-rooms` already hold every rule, so the
batches are ordered by what does not need #234 first.

## Batch 1 — independent of #234 (starts when the orchestrator says so)

- [x] T1 — Pure logic `quick-match-request.ts`: the list's filters plus the step's answers to a `JoinQueueRequest`, which answers are
      still missing (QMT-01, QMT-02), the entry reasons reused from `entry-reason.ts`, the minimum-level floor; unit tests on every
      mode, every open filter, each missing answer and the floor boundary — gate:
      `PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/web exec vitest run src/features/quick-match`
- [ ] T2 — `QuickMatchDialog`: the short step with the read-only values, the questions per mode, "Search" disabled with the reason,
      the refusal message per code (QMT-02, QMT-03), focus trap and Escape; i18n en and pt-BR with key parity; component tests
      including keyboard use — gate:
      `PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/web exec vitest run src/features/quick-match && PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/web lint`
- [ ] T3 — `SearchingBanner` from the design system's banner (time waited, band or activity, pool, "Leave queue") and the notice for
      a ticket that left (QMT-04, QMT-05); i18n; component tests with a fake timer and each leave reason — gate:
      `PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/web exec vitest run src/features/quick-match && PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/web lint`
- [ ] T4 — `ReadyCheckOverlay` restyled for artboard 04 (countdown ring, marks, hotkey hint, focus on "Accept") and the outcome
      notices of QMT-07, moved to `features/quick-match`; i18n; its tests moved and extended, none weakened; the overlay still
      mounts from `App.tsx` so no screen changes yet — gate:
      `PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/web exec vitest run src/features/quick-match src/app && PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/web lint`

## Batch 2 — after #234 has merged into `phase/F3`

- [ ] T5 — Wiring: the list's `onQuickMatch` opens the dialog, the banner replaces the button while a ticket exists, the stream's
      `queue.updated` and `left` drive the banner and the notice, the overlay mounts over any screen (★4), the browser spans and the
      ready-check outcome counter (QMT-10); tests on `RoomListScreen` and `App` — gate:
      `PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/web exec vitest run src/features src/app && PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/web typecheck`
- [ ] T6 — Remove the matchmaking page: `QueuePanel`, `SearchingPanel`, `queue.css`, their tests and the page composition in
      `App.tsx`; the old path redirects to the list (★5); what is still used (entry reasons, labels) moved, not deleted; `pnpm arch`
      green — gate:
      `PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/web exec vitest run && PATH=/opt/node26/bin:$PATH pnpm arch && PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/web lint`
- [ ] T7 — Acceptance steps for every `@QMT-` scenario; rename `acceptance.draft.feature` to `acceptance.feature` (replacing the stub)
      and add the `## Requirement Traceability` section to `spec.md` (renaming "Requirements to prove", with a
      `# not-scenario: QMT-10 — proved by unit tests` line); scenarios not edited — gate:
      `PATH=/opt/node26/bin:$PATH pnpm exec turbo run test:acceptance -- --grep @QMT- --trace off && PATH=/opt/node26/bin:$PATH pnpm acceptance:check && PATH=/opt/node26/bin:$PATH pnpm specs:check`
