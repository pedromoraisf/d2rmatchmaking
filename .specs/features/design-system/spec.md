# Design system — Specification

**Phase**: F3 (covered by the brief's approval, ADR 029) · **Size**: Large · **Security review**: no (static assets and
presentational components; no endpoint, no auth, no secret; a setting or secret is never added, see DSY-15).

## Problem

The interface built through F2 has no visual system: `apps/web/src/app/theme.css` is a 628-line stylesheet of raw hex
values and font names, and the desktop agent window has none. On 2026-11-28 the maintainer approved the identity
(AD-185) and asked for the design system to be official, with Storybook (ADR 041, Accepted): `packages/design-system`
holds the tokens, the self-hosted fonts and the shared components, so the site and the agent window cannot drift, and
every screen feature of F3 (`room-list`, `room-screens`, `profile`, `site-home`, `agent-window`) builds from it.

This feature builds the system and the workbench around it. It moves the existing site shell onto the page shell so the
system is used once. It does not restyle the feature screens and does not change the agent window; it only makes the
package consumable by it.

## Out of scope

- The restyle of the room list, rooms, profile, home and agent window (their features, on this system's components).
- The Ranking entry in the header (F5), a light theme, a second brand, a region filter.
- Any raster or Blizzard asset: the mascot is built from `docs/brand/logo/svg` by the features that show it. The package
  ships no image.
- A component library, Tailwind or any CSS framework (ADR 041, Alternatives).
- A new Cloudflare project, a secret, a repository setting or a required status check (the maintainer's, rule 7).

## Requirements

- **DSY-01** — `packages/design-system/tokens.css` SHALL be the only place that defines a colour, a font family, a
  type scale, spacing, radius, border width and motion value, as CSS custom properties, in one dark theme. The palette
  is the approved one (ground `#070504`, panel `#110D0A`, bronze `#6B5230`, gold `#E3B866`, bone `#EFE6D2`, blood
  `#C8281E`, ember `#FF6A2B`, verified green `#7BD88F`, and the muted and line tones the canvas uses). Motion tokens
  SHALL collapse to no motion under `prefers-reduced-motion: reduce`.
- **DSY-02** — The package SHALL carry the fonts of the three families (Cinzel, Alegreya Sans, Saira Condensed) as
  self-hosted `woff2` files subset to Latin, each with its SIL OFL licence file, declared with `@font-face` in the
  package. No font file, stylesheet or source SHALL name a third-party font host, and no file other than the three
  families' `woff2` files and licences SHALL be under the fonts folder.
- **DSY-03** — A lint rule SHALL fail the build on a raw colour (hex, `rgb()`, `hsl()`, a named colour) or a
  `font-family` value outside `tokens.css`, in CSS, CSS modules and inline styles of TSX under `apps/` and `packages/`.
  Files that still hold raw values (`apps/web/src/app/theme.css` and the feature screens' styles) SHALL be listed in a
  legacy file whose entries can only be removed: the rule fails when a listed file is clean, when an unlisted file
  has a raw value, and when the list grows. At the phase review the list SHALL be empty.
- **DSY-04** — A contrast test SHALL compute the WCAG ratio of every text and mark token pair that a component uses,
  from the values in `tokens.css`, and fail below 4.5:1 for text and 3:1 for large text and marks (control boundaries,
  focus ring, status marks). Each component declares its pairs in a manifest; the test SHALL fail when a component's
  CSS uses a colour token that its manifest does not cover.
- **DSY-05** — The package SHALL export these components as plain React with CSS modules, no component library: button
  (primary gold, accept blood, ghost), framed panel, chip, switch, status dot, tag, party pips, table row, dialog,
  select and progress. A component SHALL contain no user-facing string: text arrives as children or props, so every
  string stays in the app's translation files (NFR-12, rule 9).
- **DSY-06** — WHEN a person uses only the keyboard THEN every interactive component SHALL be reachable by Tab, operable
  by Enter or Space (Arrow keys where the pattern needs them), SHALL show a visible focus ring of at least 3:1 against
  its surface, and a disabled or loading control SHALL not be activated.
- **DSY-07** — The dialog SHALL be modal and labelled, move focus into itself on open, keep Tab inside it, close on
  Escape and return focus to the control that opened it. The switch SHALL expose its on or off state to assistive
  technology and the select SHALL be a native `select` underneath.
- **DSY-08** — The package SHALL export the page shell with its header: the brand, the Open rooms entry, the agent
  status, the profile chip and a skip-to-content link, with the header's labels passed in. It SHALL have no Ranking
  entry (F5) and SHALL render the page's content in a `main` landmark.
- **DSY-09** — At a viewport 390 px wide the page shell and every component SHALL not scroll the page sideways; a table
  SHALL scroll inside its own box with a keyboard-reachable scroll area. The breakpoints SHALL be documented values
  used by the components' media queries, written once as named constants next to the tokens.
- **DSY-10** — Storybook SHALL document each token group (colour, type, spacing and radius, border and motion) with a
  page that reads its values from `tokens.css`, so the page cannot drift from the file.
- **DSY-11** — Every exported component SHALL have stories for each variant and state that applies to it: default,
  hover, focus, disabled, loading, empty, long text and pt-BR text, written before any screen uses the component.
- **DSY-12** — Every story SHALL run an accessibility check (axe) and its interaction test (`play` function) in CI;
  a story with a violation or a failing interaction SHALL fail the build.
- **DSY-13** — Playwright SHALL take a screenshot of each story in CI and compare it to a committed baseline that
  shows drawn UI only; a difference above the threshold SHALL fail the build and the diff SHALL be uploaded. No
  baseline SHALL contain game art, a Blizzard asset or a screenshot of the game (`scripts/check-images.mjs` stays green).
- **DSY-14** — A harness check SHALL fail when a component exported from the package has no stories file, or when a token
  group has no documentation page.
- **DSY-15** — The static Storybook SHALL be built on every pull request that touches the package or an app that
  consumes it, and SHALL be published at `/design-system/` of the preview and staging sites in the same deploy as the
  site, at no cost and with no new Cloudflare project, secret or setting. Search engines SHALL be told not to index it.
- **DSY-16** — The site shell (`Layout`) SHALL render through the package's page shell and header, with its labels from
  the existing translation files in English and pt-BR; the site's existing behaviour and scenarios SHALL stay green, and
  at 390 px the signed-in page SHALL not scroll sideways.
- **DSY-17** — `apps/agent` SHALL be able to import the package's tokens and components: a test in the agent renders a
  package component in jsdom and the agent's build resolves the package. The package SHALL import nothing from `apps/`
  and no other workspace package (a dependency-cruiser rule), and SHALL not touch `window` or `document` when imported.
- **DSY-18** — `docs/engineering/design-system.md` SHALL give the usage guide: how to add a token, a component and a
  story, the naming, how to run Storybook and the tests, how to update visual baselines, and the rule that a screen never
  styles around the system. `AGENTS.md` SHALL list the commands.

## Sources

| ID     | Source                                                                                                                     |
| ------ | -------------------------------------------------------------------------------------------------------------------------- |
| DSY-01 | ADR 041 (1); `docs/product/direction-2026-11.md` (visual identity, palette); brief exit criterion "Identity"; NFR-13       |
| DSY-02 | ADR 041 (2); NFR-07 (no paid font service); ADR 012 (one origin); `no-external-fonts.test.ts` (LGPD)                       |
| DSY-03 | ADR 041 (1); AGENTS.md rule 4 (sensors are added, never relaxed); brief exit criterion "Identity"                          |
| DSY-04 | NFR-13 (AA contrast); ADR 041 (3)                                                                                          |
| DSY-05 | ADR 041 (3); NFR-12; AGENTS.md rule 9; canvas artboard 01 and the components visible in artboards 02–08b                   |
| DSY-06 | NFR-13 (keyboard); ADR 041 (3, "each is keyboard-operable")                                                                |
| DSY-07 | NFR-13; ADR 041 (3, "unstyled accessible primitives may be adopted per component")                                         |
| DSY-08 | ADR 041 (3, page shell); brief feature row `design-system` (header: Open rooms, agent status, profile chip; Ranking is F5) |
| DSY-09 | NFR-13; brief exit criterion "Identity" (390 px, no sideways scroll except the room table inside its own box)              |
| DSY-10 | ADR 041 (3, "Every token group has a documentation page")                                                                  |
| DSY-11 | ADR 041 (3, "stories for each variant and state … written before a screen uses the component")                             |
| DSY-12 | ADR 041 (3, "Stories are tests"); NFR-13                                                                                   |
| DSY-13 | ADR 041 (3, visual snapshots of drawn UI); AGENTS.md "Never do" (no game screenshot)                                       |
| DSY-14 | ADR 041 (3, "a component without stories … fails the build"); brief exit criterion "official and documented"               |
| DSY-15 | ADR 041 (3, "It is published"); NFR-07; `docs/engineering/delivery.md` (site stages); AGENTS.md rules 7 and 13             |
| DSY-16 | ADR 041 (Consequences: "the system is used once"); NFR-12; NFR-13; `site-shell` SHL-02, SHL-03                             |
| DSY-17 | ADR 041 (5); AGENTS.md rule 1 (dependency direction), ADR 004                                                              |
| DSY-18 | ADR 041 (3, "It has a usage guide"); brief exit criterion "official and documented"                                        |

## Requirement Traceability

| Requirement ID | Story               | Proof                                                                                       |
| -------------- | ------------------- | ------------------------------------------------------------------------------------------- |
| DSY-01         | Tokens              | unit test on `tokens.css` + contrast test; acceptance `@DSY-01` (reduced motion, site)      |
| DSY-02         | Fonts               | unit test on the fonts folder and `@font-face` + `no-external-fonts` + acceptance `@DSY-02` |
| DSY-03         | Lint rule           | unit tests on the checker with drawn fixtures + `pnpm lint` (not a scenario)                |
| DSY-04         | Contrast            | contrast unit tests over the manifests (not a scenario)                                     |
| DSY-05         | Components          | component tests + the stories of each component, run by the story job (not a scenario)      |
| DSY-06         | Keyboard            | component tests + story interaction tests; acceptance `@DSY-06`                             |
| DSY-07         | Dialog and switch   | component tests + story interaction tests (not a scenario)                                  |
| DSY-08         | Page shell          | component tests; acceptance `@DSY-08`                                                       |
| DSY-09         | Phone               | story snapshots at 390 px; acceptance `@DSY-09` on the site                                 |
| DSY-10         | Token pages         | harness check + built Storybook (not a scenario)                                            |
| DSY-11         | Stories             | harness check + story test run (not a scenario)                                             |
| DSY-12         | Story tests         | the story test job in CI (not a scenario)                                                   |
| DSY-13         | Visual snapshots    | the visual job in CI + `check-images` (not a scenario)                                      |
| DSY-14         | Harness check       | harness unit tests with drawn fixtures (not a scenario)                                     |
| DSY-15         | Published Storybook | script test on the site artifact + staging smoke on `/design-system/`; not a scenario       |
| DSY-16         | Shell migration     | existing `site-shell` scenarios stay green; acceptance `@DSY-16`                            |
| DSY-17         | Consumable          | agent test + build; dependency-cruiser rule + import test (not a scenario)                  |
| DSY-18         | Guide               | harness test that the guide names every command; review (not a scenario)                    |

## Review proof for the phase exit criteria

- **Identity and design system**: the lint legacy list is empty (DSY-03), contrast tests green (DSY-04), the `@NFR-13`
  scenarios of every screen feature, the 390 px scenarios (DSY-09, DSY-16), `scripts/check-images.mjs`.
- **Official and documented in Storybook**: the staging link `/design-system/` (DSY-15), the story-test and visual jobs
  (DSY-12, DSY-13), the harness check (DSY-14), the guide (DSY-18).

## Decisions (conservative defaults)

Marked **[maintainer]** when the review should show them.

1. **Fonts live in the package, not in `apps/web/public/fonts`** **[maintainer]**. ADR 041 item 2 names
   `apps/web/public/fonts`; item 5 says the shared package holds the fonts for both UIs. The package owns the files in
   `packages/design-system/fonts/` and `tokens.css` declares `@font-face` with relative URLs, so each app's Vite build
   fingerprints and emits them from the single copy (no hand copy, same origin, no CDN). Intent of both items is kept;
   only the folder differs. See design.md.
2. **The lint rule is a repository script, not Stylelint** **[maintainer]**: no new dependency, one checker for CSS
   modules and TSX inline styles, unit-tested with fixtures. Legacy files sit in a shrinking list (DSY-03).
3. **Native `select` and `dialog` semantics, no primitive library**: the smallest scope that meets NFR-13; ADR 041 allows
   a primitive per component later.
4. **Storybook is published in the site artifact at `/design-system/`** **[maintainer]**: the site is built once per
   commit (rule 13), so production carries the same files. They hold drawn UI and OFL fonts only; `noindex` is set.
   No new Cloudflare project, secret or setting.
5. **Story tests and visual snapshots run in a new workflow `design-system.yml`**, because `ci.yml` is frozen
   (`delivery.md`, Rules). Making it a required check is a repository setting, the maintainer's **[maintainer]**.
6. **Visual baselines are generated on CI's pinned Chromium, never in the cloud container**: the `visual` job on
   `pull_request` uploads the screenshots as an artifact and the first baselines are committed from it; a
   `workflow_dispatch` input updates them after the phase merges.
7. **Component text arrives through props**; the package has no i18next dependency and no locale files, so pt-BR is
   exercised in stories with a pt-BR sample string.
8. **Breakpoints** are named constants (phone 40 rem, tablet 64 rem), documented in `tokens.css` and mirrored in a
   test, because custom properties cannot be used in media queries.
9. **The agent's UI is `apps/agent/src`** (the brief's "ui" folder). DSY-17 only proves consumption; the agent window's
   look is `agent-window`.
