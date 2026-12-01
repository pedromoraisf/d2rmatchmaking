# Layout fix — Tasks

Spec: `spec.md` · Scenarios: `acceptance.feature`. Branch `fix/F3-layout` from `origin/phase/F3`. Prefix every Node command
with `PATH=/opt/node26/bin:$PATH`. No gate runs mutation (ADR 029). Acceptance scenarios run with
`cd tests/acceptance && pnpm exec bddgen && pnpm exec playwright test --grep "<tag>" --trace off` (lessons: the
`--filter … test:acceptance -- --grep` form ignores the filter).

Rules for every task: no raw colour or font name outside `tokens.css`; no string typed in a component; no image, no
Blizzard asset, no screenshot committed; existing tests and scenarios are never edited. Conventional Commits `fix(web): …`
or `fix(design-system): …`.

## Batch 1 — Room list

- [x] T1 — `PageShell` takes an optional `flush` prop (default off: no `.main` padding), with a unit test for both states;
      no existing story or baseline changes — gate: `pnpm --filter @d2rmm/design-system exec vitest run src/shell && node scripts/design/check-tokens.mjs`
- [x] T2 — `Layout` takes an optional `wide` prop (main up to 1320 px centred; the status and pairing panels in a row above
      the content, no 320 px column) and the room list passes it; `RoomListScreen.module.css` filters `minmax(15rem, 18.75rem)` from 64 rem up,
      so the table gets the rest; the other pages keep `.play` — gate: `pnpm --filter @d2rmm/web exec vitest run src/app src/features/room-list && pnpm --filter @d2rmm/web typecheck && pnpm --filter @d2rmm/web lint`

## Batch 2 — Landing

- [x] T3 — `Hero`: the mascot (132 px, 96 px under 40 rem) moves into the text column above the eyebrow and out of `HeroScene`;
      `HeroScene`'s `.focus` anchors to the 72 rem content container (right half), keeping halo, ring and shards; the
      scene's own tests and the reduced-motion CSS test stay green unedited — gate: `pnpm --filter @d2rmm/web exec vitest run src/features/home && node scripts/design/check-tokens.mjs`
- [x] T4 — (done with T2/T3: `Layout landing` passes `flush` itself, and its test is in T2's commit; the `Header` gutter of D6 is in T3's) `HomePage` passes `flush` to `Layout` (landing mode → `PageShell flush`); the hero's copy keeps the content
      container's left edge; `Layout`'s landing test asserts the flush main — gate: `pnpm --filter @d2rmm/web exec vitest run src/app src/features/home/HomePage.test.tsx`

## Batch 3 — Proof

- [ ] T5 — Step definitions `tests/acceptance/steps/layout-fix.steps.ts` for the two scenarios (bounding boxes and
      `scrollWidth`/`clientWidth` from the page; no screenshot) — gate: `cd tests/acceptance && pnpm exec bddgen && pnpm exec playwright test --grep "@LYF" --trace off && cd ../.. && pnpm acceptance:check`
- [ ] T6 — Before/after numbers (scrollWidth vs clientWidth of the table box at 1280/1440/1920; mascot and hero-text left
      edges and the scene's right edge at 1280/1920), measured with a script kept outside the repository, written as text
      in the PR description — gate: `pnpm --filter @d2rmm/web build && pnpm check`
- [ ] T7 — **orchestrator** — Visual baselines: run `pnpm --filter @d2rmm/design-system test:visual`; the expected result is
      no changed baseline (T1's prop is off by default). If a baseline differs, or a `Flush` story is wanted for T1,
      its new/changed PNG is the orchestrator's, only with the maintainer's approval; the worker never runs `--update-snapshots`.

## Baselines and story tests

- `PageShell`, `Header`, `TableBox` stories and their `packages/design-system/visual/__screenshots__/{desktop,phone}` PNGs:
  **unchanged** by design (D1, D2); the visual run in T7 proves it.
- Story tests (`test:stories`): unchanged; T1 adds no story. A `Flush` story, if the orchestrator wants one, would add one
  new baseline per viewport (T7).
- `apps/web` has no screenshot baseline; `site-home`/`room-list-screen` scenarios are DOM-based and stay unedited.
