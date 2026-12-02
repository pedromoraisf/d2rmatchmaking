# Design system

The official design system of D2R Match Making ([ADR 041](../adr/041-design-system-and-tokens.md)): `packages/design-system`
(`@d2rmm/design-system`). The site and the desktop agent's window are built from it, so the two cannot drift. Storybook is
its workbench and its documentation; it is published with the site at `/design-system/`.

## The rule

**A screen never styles around the system.** Colour, type, spacing, radius, border and motion come from
`packages/design-system/tokens.css` and nowhere else; a screen needs something the system does not have, it adds it to the
system (a token or a component, with its stories) in the same pull request. `scripts/design/check-tokens.mjs` fails the build
on a raw colour (hex, `rgb()`, `hsl()`, a named colour) or a `font-family` value outside `tokens.css`, in CSS, CSS modules and
inline styles, under `apps/*/src`, `packages/*/src` and the package itself.

The files that still hold raw values are listed in `scripts/design/token-legacy.json` (`theme.css` and the screens' styles).
**The list only shrinks**: each screen feature removes its files when it moves onto the tokens, and the phase review reads it
empty. A pull request that adds a file to it, or raises its `ceiling`, fails: the `unit` job of the `design-system` workflow
compares the list with the one on the pull request's base branch (`check-tokens.mjs --base origin/<base>`). A base that
is a fetched commit without the list file (the branch that introduces the list, such as a phase PR into `main`) skips only
this comparison and prints "has no legacy list yet"; the ceiling, the scan and the files outside the list are still checked.
A base ref that is missing or not fetched still fails.

## What is in the package

```text
packages/design-system/
  tokens.css                 the only file with a colour, a font name or a scale value; one dark theme
  fonts/                     Latin woff2 of Cinzel, Alegreya Sans, Saira Condensed, with their SIL OFL licences
  src/<component>/           Component.tsx, Component.module.css, Component.test.tsx, Component.stories.tsx, contrast.ts
  src/index.ts               the public exports, one line per component
  docs/*.mdx                 a page per token group (colour, type, spacing and radius, border and motion)
  .storybook/                the Storybook config, preview and the story-test setup
  visual/                    the visual snapshots: Playwright config and spec, and the committed baselines
```

Components: Button (primary, accept, ghost) and ButtonLink (its link form), Panel, Chip, Switch, StatusDot, Tag, PartyPips, TableBox/TableRow/TableCell,
Dialog, Select, Progress, PageShell, Header, ProfileChip. They are plain React and CSS modules: no component library, no CSS
framework, no `any`. **A component holds no user-facing string**: text arrives as `children` or as a prop (a `label`, an
`aria-label` text), so every string stays in the app's translation files (English source, pt-BR; AGENTS.md rule 9).
Display capitals are CSS (`text-transform`), never typed in capitals.

## Add a token

1. Add the custom property to `tokens.css` in its group (`--color-*`, `--text-*`, `--space-*`, `--radius-*`, `--border-*`,
   `--duration-*`, `--z-*`). Components use **role** tokens (`--color-text`, `--color-surface-panel`), not palette names.
2. The documentation page of the group reads `tokens.css` itself, so nothing else is written for it.
3. A colour token a component uses goes into that component's contrast manifest (below). A colour that fails AA is not fixed by
   a wrong pair: derive a tone, and say why on the colour page (`--color-blood-mid` is the example).
4. A breakpoint is a named constant in `tokens.css` and `src/breakpoints.ts` (a custom property cannot be used in a media
   query); a test keeps them and the components' media queries equal.

## Add a component

1. A folder `src/<name>/` with the component, its CSS module (tokens only; `:focus-visible` ring; motion through the tokens),
   a Testing Library test (roles, keyboard, disabled and loading), its stories and `contrast.ts`.
2. **Stories first**, before any screen uses it: `Default`, `Hover`, `Focus`, `Disabled`, `Loading`, `Empty`, `LongText` and
   `PtBr`. A state that does not apply is declared with `// not-applicable: <State> — <reason>`; the reason is required.
   A story that needs a real hover marks its target `data-story-hover`; the visual job hovers it.
3. `contrast.ts` lists every text and mark pair the component draws (`text` 4.5:1, `large-text` and `mark` 3:1). A colour token
   the CSS uses that the manifest does not cover fails the test, and a `decorative` token needs a reason.
4. Keyboard: Tab reaches every control, Enter or Space operates it, a visible focus ring of at least 3:1, a disabled or
   loading control is not activated, and a `prefers-reduced-motion` user gets no motion.
5. Export it from `src/index.ts` on its own line. `scripts/design/check-stories.mjs` fails a component without its stories.

## Commands

| Goal                                         | Command                                                           |
| -------------------------------------------- | ----------------------------------------------------------------- |
| Storybook in the browser                     | `pnpm --filter @d2rmm/design-system storybook`                    |
| Static Storybook (`storybook-static/`)       | `pnpm --filter @d2rmm/design-system storybook:build`              |
| Unit and component tests (jsdom)             | `pnpm --filter @d2rmm/design-system test`                         |
| Every story as a test, with axe, in Chromium | `pnpm --filter @d2rmm/design-system test:stories`                 |
| Visual snapshots (needs a static build)      | `pnpm --filter @d2rmm/design-system test:visual`                  |
| List what the visual job would capture       | `pnpm --filter @d2rmm/design-system test:visual:list`             |
| Types and lint                               | `pnpm --filter @d2rmm/design-system typecheck` and `… lint`       |
| Copy the fonts from `@fontsource`            | `pnpm --filter @d2rmm/design-system sync-fonts`                   |
| No raw colour or font outside the tokens     | `node scripts/design/check-tokens.mjs` (`--list`, `--base <ref>`) |
| Every component has stories                  | `node scripts/design/check-stories.mjs`                           |
| The built site carries the Storybook         | `node scripts/delivery/site-artifact.mjs apps/web/dist`           |

`pnpm lint` also runs the two `scripts/design` checks (through `lint:root`), and `pnpm check` runs everything CI runs.
The first run of `test:stories` and `test:visual` needs Chromium: `pnpm --filter @d2rmm/design-system exec playwright install chromium`.

## Stories are tests

Every story runs in real Chromium through `@storybook/addon-vitest`: its `play` function runs (a click, Tab, Escape, an
assertion) and **axe checks it** (`a11y: { test: 'error' }` in `.storybook/preview.ts`), so an accessibility violation fails
the story. In CI this is the `stories` job of `.github/workflows/design-system.yml`. Write the interaction in the story, not in a
separate test, when it proves the story's state.

## Visual snapshots and their baselines

`test:visual` takes one screenshot of every story at 1280 px and at 390 px, once Storybook says the story's render and its `play`
function have finished (not when an element appears: a modal dialog lives in the top layer), and fails with a clear message for a story
that errors or never gets there. It compares the screenshot with the baseline in
`visual/__screenshots__/<desktop|phone>/<story-id>.png`. Baselines are **drawn UI only**: never game art, a Blizzard asset or
a capture of the game. `scripts/check-images.mjs` allows PNGs in that folder and refuses a file name that says `capture`,
`print`, `screenshot` or `maintainer`, so a story is named to avoid those words (a test checks every story id).

**Baselines are never made on a developer machine or in a cloud session**: Chromium there is not CI's, and a screenshot
differs by a few pixels between builds. They come from CI:

1. **First baselines.** The `visual` job of a pull request always uploads the screenshots it took as the `visual-actual`
   artifact (and `visual-diff` when it fails). Take them from the run of the pull request:
   `gh run download <run-id> -n visual-actual -D <dir>` (REST; `gh` GraphQL is blocked in cloud sessions), copy
   `<dir>/desktop` and `<dir>/phone` into `packages/design-system/visual/__screenshots__/`, and commit them.
2. **A change of look on purpose.** Run `workflow_dispatch` on the `design-system` workflow with `update-baselines` ticked: the job
   writes the baselines on the runner and uploads them as the `visual-baselines` artifact, to be committed. A dispatch runs only
   from the default branch, so this works once the workflow is on `main`; before that, repeat step 1 on the pull request.
3. **A missing baseline is a failure**, never a pass: the job says `No baseline for <story>`. The `visual` job is not part of what
   `ci.yml` requires; it is green only once the baselines are committed.

## Use it from an app

```ts
// main.tsx: the tokens first, so the app's own stylesheet can use them
import '@d2rmm/design-system/tokens.css';
```

- Add `"@d2rmm/design-system": "workspace:*"` to the app's dependencies. The package is consumed as TypeScript source and
  compiled by the app's Vite; there is no package build.
- **CSS-module typings.** The package ships `src/css-modules.d.ts`. The app's `tsconfig.json` lists it in `include`
  (`"../../packages/design-system/src/css-modules.d.ts"`), as `apps/web` and `apps/agent` do; without it `tsc` does not know
  `*.module.css`. A triple-slash reference or a `vite/client` import in the package breaks lint or the architecture check.
- **One React.** The app, the package and the agent use the same `react` and `react-dom` range, and the app's Vite config sets
  `resolve.dedupe: ['react', 'react-dom']`; `scripts/test/design-system-react.test.mjs` fails if the ranges or the resolved
  copies differ. A second copy breaks hooks ("invalid hook call").
- Header labels, the skip link and every other text are passed in from the app's translation files.
- The package imports nothing from `apps/` or another workspace package (dependency-cruiser rule `design-system-is-leaf`); only a
  tooling config at the package root (`eslint.config.mjs`) may extend the shared presets.

## Fonts

Cinzel (display), Alegreya Sans (body) and Saira Condensed (numbers and tags), all SIL OFL, **one copy** in
`packages/design-system/fonts/` with their licences, Latin subset. `tokens.css` declares them with relative `@font-face` URLs, so
each app's Vite build fingerprints and emits them from its own origin: **no request is made to a font host** (privacy, ADR 012).
The files come from `@fontsource/*` through `sync-fonts`; run it after changing a weight and commit `fonts/`. No other font
file may be added to the folder (a test lists it).

## Where it is published

The static Storybook is built into the site artifact and served at `/design-system/` on preview, staging and production
(the same artifact, promoted): see [`delivery.md`](delivery.md). It is for the maintainer and contributors, not for search
engines (`X-Robots-Tag: noindex` from `apps/web/public/_headers`). Nothing about it needs a Cloudflare project, a secret or a
setting.

Storybook's own interface ships its **Nunito Sans** font files inside `/design-system/`, self-hosted and served from the same
origin. They are the only font files besides the three families. `site-artifact.mjs` fails the build on any other font
file and on **any script, style, image or font the built Storybook loads from another host**, so nothing in it makes a request
that leaves the origin (a documentation link a person can click is not a load).
