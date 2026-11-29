# Room list screen — Tasks

Spec: `spec.md` · Scenarios: `acceptance.draft.feature` (renamed with its steps in T7) · Branch: `feat/F3-room-list-screen` → `phase/F3`
(after `design-system` and `room-list`)

Rules: i18n in English and pt-BR; tokens and components of `design-system`, never the canvas's inline styles; no raw colour or
font; no Blizzard asset or game screenshot; `acceptance.feature` not edited to pass; no mutation in any gate. Prefix Node commands
with `PATH=/opt/node26/bin:$PATH`.

## Batch 1 (starts when the orchestrator says `design-system` merged)

- [x] T1 — Reducer `room-list-state.ts` (`snapshot`, `changed`, `seq` rule), selectors for the filters, `room-fit.ts` mirror
      run against `room-fit-cases.json`; unit tests — gate:
      `PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/web exec vitest run src/features/room-list`
- [x] T2 — Stream: `openSiteStream` takes `rooms: boolean`; the site reopens the stream when the player enters or leaves
      the list screen (resume by `Last-Event-ID`); `App` lands a signed-in player on the list; tests (fake stream,
      reconnect gets a new snapshot) — gate:
      `PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/web exec vitest run src/app src/shared && PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/web lint`
- [x] T3 — `RoomListScreen`, `RoomRow`, `RoomFilters` from `design-system` components and tokens, fit badge with its reason,
      "not joinable now" rows; component tests including keyboard use — gate:
      `PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/web exec vitest run src/features/room-list && PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/web lint`
- [x] T4 — Empty state with its two calls as disabled entry points and their reason; tests — gate:
      `PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/web exec vitest run src/features/room-list`
- [x] T5 — i18n: every string in English and pt-BR with a key-parity test — gate:
      `PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/web exec vitest run src/shared`
- [ ] T6 — Restyle to canvas artboard 03 on the tokens; 390 px viewport check and contrast tests of the design system — gate:
      `PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/web lint && PATH=/opt/node26/bin:$PATH pnpm exec turbo run test:acceptance -- --grep @NFR-13`
- [ ] T7 — Acceptance steps for every `@RLU-` scenario; rename `acceptance.draft.feature` to `acceptance.feature` (replacing the stub) and add the
      `## Requirement Traceability` section to `spec.md` (renaming "Requirements to prove"), so `acceptance-check` covers RLU-01…08 from then on; scenarios not edited — gate:
      `PATH=/opt/node26/bin:$PATH pnpm exec turbo run test:acceptance -- --grep @RLU-`

Part A: 12 tasks (batch 1: T1–T6, batch 2: T7–T12). Part B: 7 tasks (batch 3: T1–T7).
