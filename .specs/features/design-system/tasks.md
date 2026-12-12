# Design system — Tasks

Spec: `spec.md` · Scenarios: `acceptance.feature` · Design: `design.md` · Branch: `feat/F3-design-system` → `phase/F3`

Rules:

- **Two PRs from this branch into `phase/F3`.** PR 1 after Batch 3 (tokens, fonts, lint rule, contrast tests, all
  components with stories, the shell migration, agent consumption and the acceptance steps): the screen features start
  from it. PR 2 after Batch 5 (story tests, visual snapshots, workflow, publishing, guide). `acceptance.feature` reaches
  `phase/F3` only in PR 1, together with its steps (T18), because `playwright-bdd` runs with `missingSteps: 'fail-on-gen'`
  (lessons). The orchestrator opens and merges both PRs.
- No mutation in a gate (ADR 029). `.quality-baseline.json` is not touched (rule 4). Any change to a sensor
  (dependency-cruiser, the lint config, `check-images`) adds a rule, never relaxes one.
- No game screenshot, no Blizzard asset, no raster in the package; the canvas is read, never pasted from (its inline
  styles, its three official-art assets).
- Prefix Node commands with `PATH=/opt/node26/bin:$PATH` in the cloud. Acceptance (Docker, Playwright) runs in CI; the
  package gates run here. The `--filter @d2rmm/design-system` commands match nothing until T1 creates the package.
- **Visual baselines never come from this container** (its Chromium is revision 1243 symlinked as 1228, not CI's pinned
  browser) and `workflow_dispatch` works only once the workflow file is on `main`. The flow (T22, T23): the `visual` job
  runs on `pull_request`, always uploads the screenshots it took as an artifact, and with baselines missing or different
  fails with a message saying so. The first baselines are taken from that artifact of the PR 2 run
  (`gh run download <run> -n visual-actual`, REST only) and committed; the worker asks the orchestrator to open the draft PR
  for that run. The `update-baselines` dispatch input stays for after the phase merges.
- After a new dependency: `pnpm install` and commit `pnpm-lock.yaml` with the task.

## Batch 1 — tokens, fonts, lint rule, contrast tests

- [x] T1 — Create the workspace `packages/design-system` (package.json with exports, tsconfig, eslint config, vitest
      with jsdom, scripts `test`, `lint`, `typecheck`, `storybook`, `storybook:build`, `test:stories`, `test:visual`
      declared once they exist), add the dependency-cruiser rule `design-system-is-leaf` with a fixture test in
      `scripts/test/design-system-arch.test.mjs`, and an empty `src/index.ts` (DSY-17). Gate: `pnpm arch && pnpm --filter @d2rmm/design-system typecheck && node --test scripts/test/design-system-arch.test.mjs`
- [x] T2 — Write `tokens.css` (colour, type, spacing, radius, border, motion with the reduced-motion override, z-index,
      breakpoint notes) from the approved palette, and `src/breakpoints.ts` with a test that both agree (DSY-01, DSY-09).
      Unit tests first. Gate: `pnpm --filter @d2rmm/design-system test`
- [x] T3 — Add the three font families as Latin `woff2` files with their OFL licences under `fonts/`, the
      `@font-face` blocks in `tokens.css` and `scripts/sync-fonts.mjs`; test that the folder holds only those files and
      licences, that every `@font-face` URL exists, and that no file names a third-party host (DSY-02). Gate:
      `pnpm --filter @d2rmm/design-system test && pnpm --filter @d2rmm/web exec vitest run src/app/no-external-fonts.test.ts && node scripts/check-images.mjs`
- [x] T4 — Write the token checker (`scripts/lib/design-tokens.mjs`, `scripts/design/check-tokens.mjs`) and
      `scripts/design/token-legacy.json`, with unit tests over drawn fixtures (raw hex, `rgb()`, named colour,
      `font-family`, inline style in TSX; a clean listed file; a new offender; a longer list), and wire it into
      `lint:root` (DSY-03). Gate: `node --test "scripts/test/design-tokens.test.mjs" && node scripts/design/check-tokens.mjs && pnpm lint:root`
- [x] T5 — Write the contrast helper and test: parse `tokens.css`, compute WCAG ratios, check every manifest pair
      (4.5 text, 3 large text and marks), and a test that fails when a component's CSS uses a colour token its manifest
      does not cover; first manifest is the page background pairs (DSY-04). Gate: `pnpm --filter @d2rmm/design-system test`
- [x] T6 — Put the package under the repository's normal runs: the i18n literal-string lint rule covers the package's `.tsx` through its own `eslint.config.mjs` (the pinned shared preset stays untouched)
      (stories and tests excepted; a scope added, none relaxed), and turbo's `lint`, `typecheck` and `test` tasks run the
      workspace (DSY-05). Gate: `pnpm lint && pnpm typecheck`
- [x] T7 — Batch 1 gate: run everything Batch 1 touched together, regenerate nothing, and push. Gate: `pnpm test:harness && pnpm arch && pnpm format:check`

## Batch 2 — Storybook, components and their stories

- [x] T8 — Storybook scaffold (`.storybook/main.ts`, `preview.ts` importing `tokens.css`, dark background), the four token
      documentation pages whose values are read from `tokens.css`, and `storybook:build` (DSY-10). Gate: `pnpm --filter @d2rmm/design-system storybook:build`
- [x] T9 — Harness check `scripts/design/check-stories.mjs`: every name exported by `src/index.ts` has a `.stories.tsx`,
      every token group has a page; unit tests with drawn fixtures; wired into `test:harness` (DSY-14). Gate: `node --test "scripts/test/design-stories-check.test.mjs" && node scripts/design/check-stories.mjs`
- [x] T10 — Button (primary, accept, ghost; loading, disabled), Chip, Tag, StatusDot with CSS modules, component tests, contrast
      manifests and stories for every state, written before use (DSY-05, DSY-06, DSY-11). Gate: `pnpm --filter @d2rmm/design-system test && node scripts/design/check-stories.mjs`
- [x] T11 — Panel, Progress, PartyPips, TableRow and `TableBox` (own scroll box at phone widths, keyboard reachable) with
      tests, manifests and stories including long text, empty and pt-BR (DSY-05, DSY-09, DSY-11). Gate: `pnpm --filter @d2rmm/design-system test && node scripts/design/check-stories.mjs`
- [x] T12 — Switch (`role="switch"`) and Select (native `select`, invalid state) with tests, manifests and stories (DSY-05, DSY-06, DSY-07, DSY-11). Gate: `pnpm --filter @d2rmm/design-system test && node scripts/design/check-stories.mjs`
- [x] T13 — Dialog on the native `dialog` element: labelled, focus in, Tab kept inside, Escape closes, focus returns; tests
      and stories with `play` functions (DSY-05, DSY-07, DSY-11). Gate: `pnpm --filter @d2rmm/design-system test && node scripts/design/check-stories.mjs`
- [x] T14 — `PageShell` and `Header` (skip link, brand, Open rooms, agent status slot, profile chip slot, `main`, no Ranking)
      with the 390 px layout, tests, manifest and stories in English and pt-BR (DSY-08, DSY-09, DSY-11). Gate: `pnpm --filter @d2rmm/design-system test && node scripts/design/check-stories.mjs && pnpm --filter @d2rmm/design-system storybook:build && pnpm lint && pnpm typecheck`

## Batch 3 — shell migration, agent consumption and acceptance steps (PR 1)

- [x] T15 — Move `apps/web/src/app/Layout.tsx` onto `PageShell` and `Header`, new locale keys in English and pt-BR,
      `main.tsx` imports `tokens.css`, the shell rules leave `theme.css`, the legacy list shrinks accordingly; site tests stay
      green (DSY-16, DSY-08). Gate: `pnpm --filter @d2rmm/web exec vitest run && node scripts/design/check-tokens.mjs && pnpm --filter @d2rmm/web typecheck`
- [x] T16 — Drop the `@fontsource/*` runtime dependencies of `apps/web` now that `tokens.css` declares the fonts; the font
      and external-host tests stay green (DSY-02). Gate: `pnpm --filter @d2rmm/web exec vitest run src/app && pnpm --filter @d2rmm/web build`
- [x] T17 — Make the package consumable by the agent: workspace dependency in `apps/agent`, a jsdom test rendering a package
      `Button`, `vite build` resolving it, no import in the agent's `main.tsx`; test that importing the package touches
      neither `window` nor `document` (DSY-17). Gate: `pnpm --filter @d2rmm/agent exec vitest run && pnpm --filter @d2rmm/agent build && pnpm arch`
- [x] T18 — Step definitions in `tests/acceptance/steps/design-system.steps.ts` for the scenarios (reduced motion, fonts and
      origins, keyboard order, header in two languages, 390 px, sign-in state); first commit of `acceptance.feature` to
      the PR if it is not already there (DSY-01, DSY-02, DSY-06, DSY-08, DSY-09, DSY-16). Gate: `pnpm exec turbo run test:acceptance -- --grep @DSY-`
- [x] T19 — A Playwright viewport check of the site shell at 390 px inside the acceptance steps (header visible, no
      horizontal scroll, the room-table box rule left to `room-list`) and the Storybook 390 px stories reviewed against
      it (DSY-09). Gate: `pnpm exec turbo run test:acceptance -- --grep "@DSY-09"`
- [x] T20 — Batch 3 gate: the whole repository as CI runs it before PR 1, then push. Gate: `pnpm check`

## Batch 4 — story tests, snapshots, workflow and publishing (PR 2)

- [x] T21 — Story tests: `addon-vitest` project with Chromium, axe violations failing, every `play` function run; fix what it finds
      (DSY-12). Gate: `pnpm --filter @d2rmm/design-system test:stories`
- [x] T22 — Visual snapshots: Playwright config over the static build, one screenshot per story at desktop and 390 px; the
      spec compares to `visual/__screenshots__` and always writes the actual screenshots to an output folder, failing with
      a clear message when a baseline is missing or differs. Run here only to prove the harness (expected to fail on missing
      baselines); the first baselines come from the PR 2 CI artifact (Rules above), are committed as drawn UI only and
      `check-images` must pass on them — if it refuses a PNG baseline, do not relax it: stop and report what it says (DSY-13).
      Blocked on the baselines only: `check-images` refuses a PNG under `packages/design-system/visual/` (reported; the
      allowed directories are the maintainer's). The harness itself is gated by listing 95 stories × 2 viewports.
      Gate: `pnpm --filter @d2rmm/design-system test:visual:list`
- [x] T23 — Workflow `.github/workflows/design-system.yml` (jobs `unit`, `stories`, `visual`, `build-storybook`; SHA-pinned
      actions, read-only permissions; `visual` runs on `pull_request`, always uploads the screenshots it took as artifact
      `visual-actual` and the diffs on failure; an `update-baselines` dispatch input for after the phase merges) with a
      workflow test next to `ci-workflow.test.mjs` (DSY-12, DSY-13). Gate: `node --test "scripts/test/design-system-workflow.test.mjs" && pnpm format:check`
- [x] T24 — Publish: `stage-build` for the site builds the static Storybook into `apps/web/dist/design-system/` with a
      `noindex` header rule, and `scripts/delivery/site-artifact.mjs` asserts the artifact has `design-system/index.html`
      and no file outside the allowed kinds; unit test (DSY-15). Gate: `node --test "scripts/test/site-artifact.test.mjs" "scripts/test/delivery-scripts.test.mjs" "scripts/test/delivery-workflows.test.mjs" && pnpm --filter @d2rmm/web build`
- [x] T25 — The site's staging smoke also requests `/design-system/` and expects 200; `docs/engineering/delivery.md` states the
      link and that nothing new is configured (DSY-15). Gate: `node --test "scripts/test/delivery-scripts.test.mjs" && pnpm exec prettier --check docs/engineering/delivery.md`
- [x] T26 — Batch 4 gate: all package jobs together as CI runs them, then push. Gate: `pnpm --filter @d2rmm/design-system test && pnpm --filter @d2rmm/design-system test:stories && pnpm test:harness && pnpm format:check`

- [x] T27 — Pin the legacy token list outside the file a PR edits: `check-tokens.mjs --base <ref>` compares it with the list on
      the base branch (a file that joined it or a ceiling that rose fails; an unreadable ref fails, never passes), the
      `unit` job fetches the base by name in its shallow checkout, with a fixture test for "list grew" (reviewer note A,
      DSY-03). Gate: `node --test "scripts/test/design-tokens.test.mjs" "scripts/test/design-system-workflow.test.mjs"`
- [x] T28 — Anchor the leaf rule's config exemption to the package root and drop the `.storybook` and test exemptions, so
      stories and tests cannot import `apps/`; arch fixtures for a `src/**/x.config.ts` and a story importing `apps/` (reviewer
      note B, DSY-17). Gate: `node --test "scripts/test/design-system-arch.test.mjs" && pnpm arch`
- [x] T29 — Close the token checker's blind spots: scan `.storybook/` and do not skip a folder for being named `test` or
      `fixtures`; fixtures prove it (reviewer note C, DSY-03). Gate: `node --test "scripts/test/design-tokens.test.mjs" && node scripts/design/check-tokens.mjs`
- [x] T30 — Contrast coverage: a negative test (an uncovered colour token in a component CSS fails), the match also reads
      `var(--color-x, fallback)`, and every `decorative` entry carries a non-empty reason (reviewer note D, DSY-04). Gate: `pnpm --filter @d2rmm/design-system test`
- [x] T31 — Note in `design.md` "As built" that `--mono` resolves to Saira Condensed (not monospaced) on the legacy screens until
      their features restyle them; the site-shell spec is not edited (reviewer note E). Gate: `pnpm exec prettier --check .specs/features/design-system/design.md`
- [x] T32 — Allow `packages/design-system/visual/__screenshots__/` in `scripts/check-images.mjs`: done on `phase/F3` by the
      orchestrator, 734fef11 (maintainer 2026-11-28: "Aceito o recomendado"; a sensor change is not the worker's). Here: a harness
      test that no story id produces a baseline name `CAPTURE_NAME` refuses (rename the story, never the rule). Gate:
      `node --test "scripts/test/design-system-baseline-names.test.mjs" && node scripts/check-images.mjs`

## Batch 5 — guide and final gate (PR 2)

- [x] T33 — Assert on the built Storybook that no request leaves the origin: nothing it loads names another host, and the only
      font files are the three families' and Storybook's own Nunito Sans (a fourth family fails); orchestrator note, DSY-02,
      DSY-15. Gate: `node --test "scripts/test/site-artifact.test.mjs" && node scripts/delivery/site-artifact.mjs apps/web/dist`
- [x] T34 — The usage guide `docs/engineering/design-system.md` (tokens, components, stories, tests, how baselines are produced from the PR artifact, the
      no-styling-around rule, the legacy list), a pointer in `docs/engineering/testing.md`, the commands in `AGENTS.md`, and a
      harness test that the guide names every package script (DSY-18). Gate: `node --test "scripts/test/design-guide.test.mjs" && pnpm format:check`
- [x] T35 — Final gate: everything CI runs for the package and the site, `node scripts/acceptance-check.mjs design-system`,
      `pnpm specs:check`, then push. Gate: `pnpm check`

## Batch 6 — review follow-ups of PR 2 (#227) and the baselines

- [x] T36 — The site smoke asks for the Storybook's `index.json` and accepts only a story index (JSON with entries), so Pages' single-page
      fallback cannot pass it; tests for a real answer, the fallback, an empty index and a 404 (reviewer 1, DSY-15). Gate: `node --test "scripts/test/delivery-scripts.test.mjs"`
- [x] T37 — The `design-system` workflow also runs when the checkers change: `scripts/design/**`, `scripts/lib/design-tokens.mjs`,
      `scripts/lib/design-stories.mjs` and the design-system tests under `scripts/test/`; the workflow test pins the paths
      (reviewer 2). Gate: `node --test "scripts/test/design-system-workflow.test.mjs"`
- [x] T38 — `check-tokens --base` rejects a base list whose `ceiling` is not a number, or whose `files` is not a list; test (reviewer 3, DSY-03). Gate: `node --test "scripts/test/design-tokens.test.mjs"`
- [x] T39 — `update-baselines` passes `--update-snapshots=all` explicitly; the workflow test pins the exact value (reviewer 4, DSY-13). Gate: `node --test "scripts/test/design-system-workflow.test.mjs"`
- [x] T40 — `visual/serve.mjs` compares against the root plus a separator and answers 400 on a malformed URL; a test (reviewer 5). Gate: `node --test "scripts/test/design-system-visual-serve.test.mjs"`
- [x] T41 — The `TableBox` busy state keeps its height (an inset shadow instead of a border); a story test for no height change (reviewer 6, DSY-12). Gate: `pnpm --filter @d2rmm/design-system test:stories`
- [x] T43 — Every story reaches a defined ready state before its screenshot: the harness waits for Storybook's render to finish
      (the play function included), not for an element (a modal dialog sits in the top layer and leaves the story root empty);
      a story that errors or never gets there fails with a clear message, `updateSnapshots: 'none'` makes a missing baseline a
      failure that writes nothing, and a test proves the guard (orchestrator, run 46204583054: six Dialog stories timed out).
      Gate: `pnpm --filter @d2rmm/design-system test:visual:list`
- [x] T44 — Commit the visual baselines taken from the `visual-actual` artifact of the CI run of the commit that includes T41, after looking
      at a sample at 1280 and 390 px (DSY-13). Gate: `node scripts/check-images.mjs && pnpm --filter @d2rmm/design-system test:visual:list`
