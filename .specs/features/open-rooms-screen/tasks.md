# Open rooms screen — Tasks

Spec: `spec.md` · Scenarios: `acceptance.draft.feature` (renamed with its steps in T3) · Branch: `feat/F3-open-rooms-screen` →
`phase/F3` (after `design-system`, `room-list-screen` and `open-rooms`)

Rules: i18n in English and pt-BR; tokens and components of `design-system`, never the canvas's inline styles; no raw colour or
font; no Blizzard asset or game screenshot; `acceptance.feature` not edited to pass; no mutation in any gate. Prefix Node commands
with `PATH=/opt/node26/bin:$PATH`.

## Batch 1 (starts when the orchestrator says the three dependencies merged)

- [ ] T1 — `CreateRoomDialog`, `use-create-room`, `use-join-room` (a refusal maps to its message key), the Join action and the
      tags on `RoomRow`, the enabled entry points of the empty state and header; i18n en and pt-BR with key parity; component
      tests including keyboard use and each disabled reason — gate:
      `PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/web exec vitest run src/features/room-list src/shared && PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/web lint`
- [ ] T2 — The 390 px viewport check and the contrast tests of the design system; the form described in the PR with a screenshot —
      gate:
      `PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/web lint && PATH=/opt/node26/bin:$PATH pnpm exec turbo run test:acceptance -- --grep @NFR-13 --trace off`
- [ ] T3 — Acceptance steps for every `@OPW-` scenario; rename `acceptance.draft.feature` to `acceptance.feature` (replacing the stub)
      and add the `## Requirement Traceability` section to `spec.md` (renaming "Requirements to prove"); scenarios not edited — gate:
      `PATH=/opt/node26/bin:$PATH pnpm exec turbo run test:acceptance -- --grep @OPW- --trace off && PATH=/opt/node26/bin:$PATH pnpm acceptance:check`
