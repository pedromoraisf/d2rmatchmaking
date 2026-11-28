# Design system — Tasks

Spec: `spec.md` · Scenarios: `acceptance.feature` · Design: `design.md` · Branch: `feat/F3-design-system` → `phase/F3`

Rules:

- One PR for the feature, into `phase/F3`, after Batch 4. The screen features wait for the **components** (Batch 2); the
  orchestrator may merge a PR after Batch 2 if it carries `acceptance.feature` only together with its steps (Batch 4,
  T24), because `playwright-bdd` runs with `missingSteps: 'fail-on-gen'` (lessons). Until T24 the scenarios stay on this
  branch and the spec commit reaches `phase/F3` only inside the PR.
- No mutation in a gate (ADR 029). `.quality-baseline.json` is not touched (rule 4). Any change to a sensor
  (dependency-cruiser, the lint config, `check-images`) adds a rule, never relaxes one.
- No game screenshot, no Blizzard asset, no raster in the package; the canvas is read, never pasted from (its inline
  styles, its three official-art assets).
- Prefix Node commands with `PATH=/opt/node26/bin:$PATH` in the cloud. Acceptance (Docker, Playwright) runs in CI; the
  package gates run here. The `--filter @d2rmm/design-system` commands match nothing until T1 creates the package.
- After a new dependency: `pnpm install` and commit `pnpm-lock.yaml` with the task.

## Batch 1 — tokens, fonts, lint rule, contrast tests

- [ ] T1 — Create the workspace `packages/design-system` (package.json with exports, tsconfig, eslint config, vitest
      with jsdom, scripts `test`, `lint`, `typecheck`, `storybook`, `storybook:build`, `test:stories`, `test:visual`
      declared once they exist), add the dependency-cruiser rule `design-system-is-leaf` with a fixture test in
      `scripts/test/arch-fixtures.test.mjs`, and an empty `src/index.ts` (DSY-17). Gate: `pnpm arch && pnpm --filter @d2rmm/design-system typecheck && node --test scripts/test/arch-fixtures.test.mjs`
- [ ] T2 — Write `tokens.css` (colour, type, spacing, radius, border, motion with the reduced-motion override, z-index,
      breakpoint notes) from the approved palette, and `src/breakpoints.ts` with a test that both agree (DSY-01, DSY-09).
      Unit tests first. Gate: `pnpm --filter @d2rmm/design-system test`
- [ ] T3 — Add the three font families as Latin `woff2` files with their OFL licences under `fonts/`, the
      `@font-face` blocks in `tokens.css` and `scripts/sync-fonts.mjs`; test that the folder holds only those files and
      licences, that every `@font-face` URL exists, and that no file names a third-party host (DSY-02). Gate:
      `pnpm --filter @d2rmm/design-system test && pnpm --filter @d2rmm/web exec vitest run src/app/no-external-fonts.test.ts && node scripts/check-images.mjs`
- [ ] T4 — Write the token checker (`scripts/lib/design-tokens.mjs`, `scripts/design/check-tokens.mjs`) and
      `scripts/design/token-legacy.json`, with unit tests over drawn fixtures (raw hex, `rgb()`, named colour,
      `font-family`, inline style in TSX; a clean listed file; a new offender; a longer list), and wire it into
      `lint:root` (DSY-03). Gate: `node --test "scripts/test/design-tokens.test.mjs" && node scripts/design/check-tokens.mjs && pnpm lint:root`
- [ ] T5 — Write the contrast helper and test: parse `tokens.css`, compute WCAG ratios, check every manifest pair
      (4.5 text, 3 large text and marks), and a test that fails when a component's CSS uses a colour token its manifest
      does not cover; first manifest is the page background pairs (DSY-04). Gate: `pnpm --filter @d2rmm/design-system test`
- [ ] T6 — Make the contrast and token checks part of the repository's normal runs: the package's `lint`, the turbo `lint`
      and `test` tasks pick up the workspace, and `scripts/test` has a test that `AGENTS.md`'s command table and
      `package.json` agree on the new scripts (added in T1 as they appear). Gate: `pnpm lint && pnpm typecheck`
- [ ] T7 — Batch 1 gate: run everything Batch 1 touched together, regenerate nothing, and push. Gate: `pnpm test:harness && pnpm arch && pnpm format:check`

## Batch 2 — Storybook, components and their stories

- [ ] T8 — Storybook scaffold (`.storybook/main.ts`, `preview.ts` importing `tokens.css`, dark background), the four token
      documentation pages whose values are read from `tokens.css`, and `storybook:build` (DSY-10). Gate: `pnpm --filter @d2rmm/design-system storybook:build`
- [ ] T9 — Harness check `scripts/design/check-stories.mjs`: every name exported by `src/index.ts` has a `.stories.tsx`,
      every token group has a page; unit tests with drawn fixtures; wired into `test:harness` (DSY-14). Gate: `node --test "scripts/test/design-stories-check.test.mjs" && node scripts/design/check-stories.mjs`
- [ ] T10 — Button (primary, accept, ghost; loading, disabled), Chip, Tag, StatusDot with CSS modules, component tests, contrast
      manifests and stories for every state, written before use (DSY-05, DSY-06, DSY-11). Gate: `pnpm --filter @d2rmm/design-system test && node scripts/design/check-stories.mjs`
- [ ] T11 — Panel, Progress, PartyPips, TableRow and `TableBox` (own scroll box at phone widths, keyboard reachable) with
      tests, manifests and stories including long text, empty and pt-BR (DSY-05, DSY-09, DSY-11). Gate: `pnpm --filter @d2rmm/design-system test && node scripts/design/check-stories.mjs`
- [ ] T12 — Switch (`role="switch"`) and Select (native `select`, invalid state) with tests, manifests and stories (DSY-05, DSY-06, DSY-07, DSY-11). Gate: `pnpm --filter @d2rmm/design-system test && node scripts/design/check-stories.mjs`
- [ ] T13 — Dialog on the native `dialog` element: labelled, focus in, Tab kept inside, Escape closes, focus returns; tests
      and stories with `play` functions (DSY-05, DSY-07, DSY-11). Gate: `pnpm --filter @d2rmm/design-system test && node scripts/design/check-stories.mjs`
- [ ] T14 — `PageShell` and `Header` (skip link, brand, Open rooms, agent status slot, profile chip slot, `main`, no Ranking)
      with the 390 px layout, tests, manifest and stories in English and pt-BR (DSY-08, DSY-09, DSY-11). Gate: `pnpm --filter @d2rmm/design-system test && node scripts/design/check-stories.mjs && pnpm --filter @d2rmm/design-system storybook:build && pnpm lint && pnpm typecheck`

## Batch 3 — story tests, snapshots, CI and publishing

- [ ] T15 — Story tests: `addon-vitest` project with Chromium, axe violations failing, every `play` function run; fix what it finds
      (DSY-12). Gate: `pnpm --filter @d2rmm/design-system test:stories`
- [ ] T16 — Visual snapshots: Playwright config over the static build, one screenshot per story at desktop and 390 px,
      baselines generated in the pinned Chromium and committed; `check-images` stays green (DSY-13). Gate: `pnpm --filter @d2rmm/design-system test:visual && node scripts/check-images.mjs`
- [ ] T17 — Workflow `.github/workflows/design-system.yml` (jobs `unit`, `stories`, `visual`, `build-storybook`; SHA-pinned
      actions, read-only permissions, diff upload, an `update-baselines` dispatch input that uploads regenerated baselines
      as an artifact) with a workflow test next to `ci-workflow.test.mjs` (DSY-12, DSY-13). Gate: `node --test "scripts/test/design-system-workflow.test.mjs" && pnpm format:check`
- [ ] T18 — Publish: `stage-build` for the site builds the static Storybook into `apps/web/dist/design-system/` with a
      `noindex` header rule, and `scripts/delivery/site-artifact.mjs` asserts the artifact has `design-system/index.html`
      and no file outside the allowed kinds; unit test (DSY-15). Gate: `node --test "scripts/test/delivery-scripts.test.mjs" "scripts/test/delivery-workflows.test.mjs" && pnpm --filter @d2rmm/web build`
- [ ] T19 — The site's staging smoke also requests `/design-system/` and expects 200; `docs/engineering/delivery.md` states the
      link and that nothing new is configured (DSY-15). Gate: `node --test "scripts/test/delivery-scripts.test.mjs" && pnpm exec prettier --check docs/engineering/delivery.md`
- [ ] T20 — Make the package consumable by the agent: workspace dependency in `apps/agent`, a jsdom test rendering a package
      `Button`, `vite build` resolving it, no import in the agent's `main.tsx`; test that importing the package touches
      neither `window` nor `document` (DSY-17). Gate: `pnpm --filter @d2rmm/agent exec vitest run && pnpm --filter @d2rmm/agent build && pnpm arch`
- [ ] T21 — Batch 3 gate: all package jobs together as CI runs them, then push. Gate: `pnpm --filter @d2rmm/design-system test && pnpm --filter @d2rmm/design-system test:stories && pnpm test:harness && pnpm format:check`

## Batch 4 — shell migration, acceptance steps and the guide

- [ ] T22 — Move `apps/web/src/app/Layout.tsx` onto `PageShell` and `Header`, new locale keys in English and pt-BR,
      `main.tsx` imports `tokens.css`, the shell rules leave `theme.css`, the legacy list shrinks accordingly; site tests stay
      green (DSY-16, DSY-08). Gate: `pnpm --filter @d2rmm/web exec vitest run && node scripts/design/check-tokens.mjs && pnpm --filter @d2rmm/web typecheck`
- [ ] T23 — Drop the `@fontsource/*` runtime dependencies of `apps/web` now that `tokens.css` declares the fonts; the font
      and external-host tests stay green (DSY-02). Gate: `pnpm --filter @d2rmm/web exec vitest run src/app && pnpm --filter @d2rmm/web build`
- [ ] T24 — Step definitions in `tests/acceptance/steps/design-system.steps.ts` for the scenarios (reduced motion, fonts and
      origins, keyboard order, header in two languages, 390 px, sign-in state); first commit of `acceptance.feature` to
      the PR if it is not already there (DSY-01, DSY-02, DSY-06, DSY-08, DSY-09, DSY-16). Gate: `pnpm exec turbo run test:acceptance -- --grep @DSY-`
- [ ] T25 — A Playwright viewport check of the site shell at 390 px inside the acceptance steps (header visible, no
      horizontal scroll, the room-table box rule left to `room-list`) and the Storybook 390 px stories reviewed against
      it (DSY-09). Gate: `pnpm exec turbo run test:acceptance -- --grep "@DSY-09"`
- [ ] T26 — The usage guide `docs/engineering/design-system.md` (tokens, components, stories, tests, baselines, the
      no-styling-around rule, the legacy list), a pointer in `docs/engineering/testing.md`, the commands in `AGENTS.md`, and a
      harness test that the guide names every package script (DSY-18). Gate: `node --test "scripts/test/design-guide.test.mjs" && pnpm format:check`
- [ ] T27 — Final gate: everything CI runs for the package and the site, `node scripts/acceptance-check.mjs design-system`,
      `pnpm specs:check`, then push. Gate: `pnpm check`
