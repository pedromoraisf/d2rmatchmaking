# Design system — Design

Spec: `spec.md` · ADRs relied on: 041 (design system, Accepted), 004 (layers, dependency-cruiser), 012 (one origin),
023 (acceptance), 026 and 029 (no mutation outside the nightly), 033 (delivery stages), 032 (twelve factors).
No choice here goes against an accepted ADR; the one wrinkle (fonts folder) is settled below and reported.

## Modules and layers

A leaf workspace, `packages/design-system` (`@d2rmm/design-system`). It has no domain, application or adapters: it is
presentation only, with no I/O, no router, no i18next, no fetch and no import from `apps/` or another package.

```text
packages/design-system/
  tokens.css                 the only file with a colour, a font name, a scale value (DSY-01)
  fonts/*.woff2, fonts/*-OFL.txt   Latin subsets of Cinzel, Alegreya Sans, Saira Condensed (DSY-02)
  src/
    index.ts                 public exports (components, breakpoints constants)
    breakpoints.ts           named constants mirrored in the CSS media queries (DSY-09)
    <component>/<Component>.tsx, .module.css, .test.tsx, .stories.tsx, contrast.ts   one folder per component
    shell/PageShell.tsx, Header.tsx (+ module, test, stories, contrast.ts)
  .storybook/                main.ts, preview.ts (imports tokens.css, one dark theme), docs pages
  docs/tokens/*.mdx          colour, type, spacing-radius, border-motion; values read from tokens.css (DSY-10)
  visual/                    Playwright config, spec over the built Storybook, committed baselines (DSY-13)
```

Dependency direction: `apps/web` and `apps/agent` → `@d2rmm/design-system`; never the reverse. A new
dependency-cruiser rule `design-system-is-leaf` forbids the package importing `apps/` or `packages/<other>` (adds a rule,
relaxes none). `react` and `react-dom` are peer dependencies; Storybook, its addons (`addon-a11y`, `addon-docs`,
`addon-vitest`), `@vitest/browser-playwright` and `axe-core` are dev dependencies (allowed by ADR 041).

The package exports TypeScript source (`"exports": { ".": "./src/index.ts", "./tokens.css": "./tokens.css" }`), as
`@d2rmm/telemetry` does, so apps compile it with their own Vite and there is no package build step.

## Fonts: one copy, both items of ADR 041 satisfied

ADR 041 item 2 puts the files under `apps/web/public/fonts`; item 5 says the shared package holds the fonts for both
UIs. Both cannot hold literally without a hand-kept duplicate. Layout chosen:

- The package owns `fonts/` (single committed copy, with licences). `tokens.css` declares
  `@font-face { src: url('./fonts/<file>.woff2') }`.
- Each app imports `@d2rmm/design-system/tokens.css`; Vite resolves the relative URLs, fingerprints the files and emits
  them under that app's `dist/assets`. The site therefore serves them from its own origin (ADR 012, LGPD) and the Tauri
  agent bundles them; nothing is copied by hand and nothing is fetched at run time.
- The files come from the `@fontsource/*` packages' Latin `woff2` subsets (Cinzel and Alegreya Sans are already web
  dependencies; Saira Condensed is added as a dev dependency used only by the copy script). A script
  `packages/design-system/scripts/sync-fonts.mjs` copies and a test checks the folder, so the repository carries the
  files while `apps/web` drops its runtime `@fontsource` dependencies at the shell migration.
- The report flags the difference from the literal text of item 2.

## Tokens, lint and contrast

- `tokens.css` groups: colour (ground, panel, bronze, gold, bone, blood, ember, green plus muted text and line tones),
  type (families, sizes, line heights, weights), spacing, radius, border, motion (+ reduced-motion override), z-index.
  Breakpoints are documented there and exported as constants in `breakpoints.ts`; a test keeps the two equal.
- **Token checker** `scripts/design/check-tokens.mjs` (library in `scripts/lib/design-tokens.mjs`): scans `*.css` and
  `*.tsx`/`*.ts` under `apps/` and `packages/` for hex, `rgb()`, `hsl()`, named colours and `font-family` values outside
  `tokens.css`. `scripts/design/token-legacy.json` lists the files that still have raw values (starting with
  `apps/web/src/app/theme.css` and what the scan finds); the checker fails if an unlisted file has one, if a listed file is
  clean, or if the list is longer than the committed count. Wired into `pnpm lint:root` and a harness test, so CI and the
  PostToolUse hook run it. Each screen feature removes its files from the list; the review reads an empty list.
- **Contrast** `src/contrast.test.ts` parses `tokens.css`, computes WCAG ratios and checks every component's
  `contrast.ts` manifest (`{ fg, bg, kind: 'text' | 'large' | 'mark' }[]`) against 4.5 / 3 / 3. A second test scans
  each component's CSS module for colour tokens and fails if one is missing from its manifest.

## Components

Each folder: component, CSS module (tokens only, `:focus-visible` ring from tokens, `prefers-reduced-motion` via the
motion tokens), a Testing Library test (roles, keyboard, disabled/loading), stories, contrast manifest.

| Component | Notes                                                                                                                |
| --------- | -------------------------------------------------------------------------------------------------------------------- |
| Button    | `variant: 'primary' \| 'accept' \| 'ghost'`, `loading` sets `aria-busy` and blocks activation, polymorphic `href`    |
| Panel     | framed (chamfer via `clip-path` and border token), optional heading slot                                             |
| Chip, Tag | chip filters (`aria-pressed` optional), tag is static condensed text                                                 |
| Switch    | `role="switch"`, `aria-checked`, label slot                                                                          |
| StatusDot | colour plus a required text alternative (never colour alone)                                                         |
| PartyPips | `filled` and `total` numbers, `aria-label` passed in                                                                 |
| TableRow  | row and cell primitives, a `TableBox` wrapper that scrolls inside itself (`tabIndex=0`, labelled) at phone widths    |
| Dialog    | built on the native `<dialog>` with `showModal()`, labelled, Escape, focus return; fallback test in jsdom            |
| Select    | native `<select>` styled, label slot, `invalid` state                                                                |
| Progress  | native `<progress>` or `role="progressbar"` with value text passed in                                                |
| PageShell | skip link, `Header` (brand, Open rooms, agent status slot, profile chip slot), `main`, footer slot; props for labels |

Stories per component cover default, hover, focus, disabled, loading, empty, long text and pt-BR where the state applies
(a story file documents which do not and why, e.g. a switch has no empty state). Hover and focus stories use the
`play` function or `pseudo-states` parameters, not a screenshot trick.

## Storybook and CI

- `pnpm --filter @d2rmm/design-system storybook` (dev), `storybook:build` (static, `storybook-static/`),
  `test:stories` (addon-vitest in Chromium: every story with axe violations set to fail and its `play`), `test:visual`
  (Playwright over the static build, `toHaveScreenshot`, baselines in `visual/__screenshots__`, drawn UI only),
  `test` (unit, jsdom).
- New workflow `.github/workflows/design-system.yml` (`ci.yml` is frozen): on pull requests and pushes to `phase/**`
  that touch `packages/design-system/**`, `apps/web/**`, `apps/agent/**` or the workflow; jobs `unit`, `stories`,
  `visual`, `build-storybook`. Actions pinned by SHA, `permissions: contents: read`, no secret. The diff is uploaded as an
  artifact on a visual failure. The `visual` job runs on `pull_request` and always uploads the screenshots it took (`visual-actual`); with a baseline
  missing it fails with a message. The first baselines are taken from that artifact of the PR run (`gh run download`) and
  committed by the runner. A `workflow_dispatch` input `update-baselines` is kept for after the phase, because a dispatch
  works only once the workflow file is on `main`. A workflow never pushes.
- **Publishing**: the site's `stage-build` for `site` runs `storybook:build` and copies the output to
  `apps/web/dist/design-system/` before the artifact upload, plus a `_headers` rule `X-Robots-Tag: noindex` for that
  path. The existing deploy publishes `dist` with `wrangler pages deploy`, so preview and staging carry it without a new
  project, secret or setting. `scripts/delivery/site-artifact.mjs` (new, tested) asserts the artifact contains
  `design-system/index.html`; `stage-smoke` for the site also requests `/design-system/` and expects 200. Production
  receives the same artifact when promoted (one build per release, rule 13).
- Setup that is the maintainer's: none required. One optional item for the report: mark the `design-system` workflow
  checks as required (repository ruleset).

## Shell migration and the agent

- `apps/web/src/app/Layout.tsx` is rewritten to compose `PageShell`/`Header`; labels come from the existing locale files
  (a few new keys in en and pt-BR, locale completeness test stays green); behaviour (sign-in, sign-out, agent state
  text) is unchanged. `main.tsx` imports `@d2rmm/design-system/tokens.css` before `theme.css`; `theme.css` stays as
  the legacy stylesheet of the feature screens, listed in the token checker's legacy list, and loses the shell rules the
  package replaces. The `@fontsource` imports and dependencies of `apps/web` are removed once `tokens.css` declares the
  fonts; `no-external-fonts.test.ts` stays.
- `apps/agent`: add the workspace dependency and one component test that renders a package `Button` in jsdom; the agent's
  `vite build` is the resolution proof. No import in `main.tsx` and no look change (`agent-window`).

## Telemetry and i18n

No request path, job or loop: no span (rule 10). Strings: none in the package; stories show an English and a pt-BR
sample passed as props; the shell's labels live in the apps' translation files (rule 9).

## Risks

- Visual baselines differ between machines: generated on the CI runner only (spec decision 6).
- `@storybook/addon-vitest` needs a browser; the cloud sandbox uses the pre-installed Chromium via the symlink in
  `cloud-sessions.md`. The stories job in CI is the authority.
- New dev dependencies change `pnpm-lock.yaml`; Dependabot and `pnpm install --frozen-lockfile` stay green.

## As built (Batch 2)

- `react` and `react-dom` are `dependencies` of the package, not peers: dependency-cruiser's `no-dev-deps-in-runtime`
  rejects a runtime import of a package that is also a devDependency, and pnpm resolves one copy for the workspace.
- Exports: Button, Chip, Tag, StatusDot, Panel, Progress, PartyPips, TableBox, TableRow, TableCell, Switch, Select,
  Dialog, Header, PageShell, ProfileChip (the profile chip is its own component so the header has a documented chip).
  Progress is a `role="progressbar"` div; Button has no `href` form (links in the header are the Header's own anchors).
- `packages/design-system/eslint.config.mjs` adds the i18n literal-string rule locally; the pinned shared preset is
  untouched. The dependency-cruiser leaf rule exempts `*.config.*` and `.storybook` files, and `storybook-static` is an
  excluded generated folder, like `dist`.
- Stories mark a state that does not apply with `// not-applicable: <State> — <reason>`; `scripts/design/check-stories.mjs`
  requires either the story or that line. A story that needs a real hover marks its target `data-story-hover`; the
  visual job hovers it before the screenshot.
- `--mono` of `theme.css` now resolves to Saira Condensed (`--font-numeric`), which is not monospaced, on the legacy
  screens (the pairing code, room names) until the screen features restyle them. IBM Plex Mono left with the site's
  `@fontsource` dependencies because ADR 041 names three families. `.specs/features/site-shell/spec.md` still names IBM
  Plex Mono; it is an approved spec of another feature and is not edited here.
- The legacy token list is checked against the pull request's base (`check-tokens --base`), not only against its own
  ceiling, so a PR cannot add a file and raise the ceiling in one edit. The `unit` job fetches the base branch by name
  (`git fetch --depth=1 origin <base>`) because the checkout is shallow; a base that cannot be read fails the check.
- The dependency-cruiser leaf rule exempts only a tooling config at the package root (`eslint.config.mjs`); stories,
  tests, `.storybook/` and a config under `src/` cannot import `apps/` or another workspace package.
