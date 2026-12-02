# Site home — Specification

**Phase**: F3 (covered by the brief's approval, ADR 029) · **Size**: Medium · **Security review**: yes (sign-in entry point)

## Problem

A visitor who is not signed in sees today the F1 page: a header with sign-in controls, an empty main column and a link
to download the agent. Nothing says what the product is, who is behind it, what the agent does on the player's PC or
why to install it. The signed-in player who has no agent sees a bare pairing form in a side column. Both are the
entry to the product (FR-01 sign-in, FR-03 pairing, FR-29 the agent's download) and neither is in the approved identity
(ADR 041).

This feature builds the landing page of artboard 02 of the canvas (`docs/design/canvas/project/Home.dc.html`) for a
signed-out visitor, with a hero drawn in code around the project's mascot, and designs what the canvas does not draw
(brief, "Not designed yet"): the sign-in entry, the agent download and the pairing steps (J4), all from the design
system's tokens and components. It changes the page around the sign-in entry, not the mechanism: the OAuth flow, the
cookies, CORS and the Pages proxy (ADR 012) stay as they are.

## Out of scope

- The room list, the filters, quick match and the ready check: another feature, `room-list-screen`, and its siblings.
  This feature builds none of them (see "How the two meet", SHM-09).
- The canvas's hero image, poster and video: they are made from official Diablo II class art and never enter the
  repository or the site (brief, input 5; maintainer, 2026-11-28). No hero video and no raster hero.
- The canvas sections that need data or features F3 does not have: the ranking preview and its sample names (Ranking is
  F5), the activity picker with illustrative game names (ADR 017 stands), the carousel's rating claim.
- A language switcher on the landing (the `profile` feature builds it; the landing follows the browser's language).
- A change to `packages/contracts`, a route, a schema, the cookies, CORS, the Pages proxy or any provider setting.
- New components in `packages/design-system`: none is needed (see Decisions, D9).
- The desktop agent's own window (`agent-window`) and its pairing screen.

## Requirements

### The landing page (signed out)

- **SHM-01** — WHEN a visitor who is not signed in opens `/`, the site SHALL show the landing page, whose only
  level 1 heading is "Find your party. Skip the lobby." (the translated headline, shown in display capitals by the
  style), with a line naming the product and the game ("Matchmaking and open rooms · Diablo II: Resurrected"), the
  sentence "Open rooms with the filters the game never had. You play. We organize.", and two calls: "Browse open
  rooms", which starts the Battle.net sign-in (shown only when the API offers it, SHM-05), and "See how it works",
  which moves to the steps section. The brand in the header SHALL be a link to `/`, not a heading, on this page.
- **SHM-02** — The hero SHALL be original art drawn in code around the project's mascot: a layered vector scene (a
  ground glow in the blood and ember tones, a bronze rune ring turning slowly behind the mascot, the mascot with a
  gold halo, and embers rising and fading) made only from the design system's tokens and the mascot's own drawing
  (`docs/brand/logo/svg/d2rmm-mascot-primary.svg`, served from the site's own origin). The scene SHALL be decorative
  (hidden from assistive technology), SHALL NOT use a raster image, a font file, a video, game art or anything derived
  from the canvas's three official-art assets, and the text over it SHALL sit on a surface that keeps its contrast
  whatever the art does.
- **SHM-03** — Every animation of the hero SHALL take its duration from the motion tokens and SHALL be switched off by
  `prefers-reduced-motion: reduce`: under it nothing on the landing page animates or transitions, and the hero shows
  its still composition.
- **SHM-04** — The landing page, like every page of the site, SHALL show the non-affiliation notice ("D2R Match Making
  is a community project and is not affiliated with Blizzard Entertainment.") in its footer, with the line that Diablo
  is a trademark of Blizzard Entertainment, Inc. No Blizzard logo, font, game art or screenshot SHALL be in the
  repository or on the site: the only images on the page are the project's own drawings.
- **SHM-05** — The sign-in controls SHALL stay where the shell has them (the header's account slot) with the same
  accessible names and behaviour: the link "Sign in with Battle.net" only when the API offers Battle.net sign-in
  (IDB-06), the message after a refused Battle.net sign-in (IDB-04), and on staging the labelled test sign-in form
  ("Sign in with a test account", "Player name", "Sign in"). The hero's "Browse open rooms" and the final call's
  button lead to the same sign-in address as the header's link. WHILE the API does not offer Battle.net sign-in, the
  landing SHALL show no sign-in call that leads nowhere.
- **SHM-06** — The landing page SHALL explain the product in sections that make only claims the product keeps
  (FR-25, FR-26, FR-06, NFR-12): why the in-game lobby falls short and what the filters are (with what a player can
  filter by: activity, difficulty, ladder and core, free slot, rooms that match the character); five feature cards
  (open rooms with filters, quick match with a ready check, presence you can trust, game names generated, English and
  Portuguese); a section "A read-only agent" that says what the agent does, what it never does (never reads or writes
  game memory, never injects code or hooks the graphics pipeline, never intercepts network traffic, never sends clicks
  or keys into the game, never captures outside the game window) and that it is open source (MIT); and a closing call
  to sign in. No sample data, no rating or season claim.
- **SHM-07** — The landing page SHALL offer the agent's download in one section, as one link "Download the agent" to
  the latest release's installer, with the SmartScreen note beside it WHILE the installer is not code-signed (AGR-09),
  the link to the code signing policy and the link to the source code; and a section "How it starts" with the three
  steps of J4 (download and install; accept the capture terms and read the code the agent shows; type the code on the
  site), so a visitor knows what comes after signing in. The page SHALL have no second link of that name.

### Signed in

- **SHM-08** — WHILE a signed-in player has no paired agent, the page SHALL show the pairing steps of J4 as a framed
  panel in the identity: "Connect your agent", three numbered steps (1 download and install the agent, with the
  download link and the SmartScreen note; 2 open it, accept the capture terms and read the 6-digit code; 3 type the
  code here, with the field "Pairing code" and the action "Pair agent"), the same messages for an invalid code, too
  many attempts and a failure, and "Agent paired" once the API binds the agent. The download link SHALL appear once on
  the page (here, in place of the side column's). A player who already has an agent sees the side column as today.
- **SHM-09** — WHILE a player is signed in, `/` SHALL NOT show the landing page: the site keeps the page it has today
  for a signed-in player (characters, queue, room, agent panel) in the new shell until `room-list-screen` replaces its
  main column with the room list, which is what a signed-in player sees at `/` (FR-25). The landing SHALL NOT flash
  while the site reads the session: the loading state shows the shell with "Loading…", as today. Signing out SHALL
  return to the landing. The page keeps a single level 1 heading in both views.

### Quality

- **SHM-10** — Every string of the landing page, the pairing steps and the footer SHALL come from the translation files
  in English and pt-BR (NFR-12, rule 9), the browser's language choosing between them as it does today; no string SHALL
  be typed in capitals: display capitals come from the style (ADR 041, item 7).
- **SHM-11** — The landing page and the pairing steps SHALL be operable by keyboard (every link and button reachable
  in reading order with a visible focus ring, the skip link first) and every text and mark pair the page uses SHALL
  meet WCAG AA (4.5:1 text, 3:1 large text and marks), proved by a contrast test over the tokens it uses (NFR-13).
- **SHM-12** — At 390 px wide (and 360 px) the landing page, the pairing steps and the code signing policy page SHALL
  not scroll sideways (NFR-13, brief exit criterion "Identity and design system").
- **SHM-13** — The landing page SHALL make no request to another origin: fonts, images and scripts come from the site
  (ADR 012, ADR 041 item 2); the mascot is a file of the site.
- **SHM-14** — The code signing policy page (AGR-08) SHALL keep its content and its heading structure (the shell's
  level 1 brand heading, the title at level 2, as AGR-08's scenarios read it) and take the new look: the page shell,
  the panel and the headings of the design system.
- **SHM-15** — Every rule of `apps/web/src/app/theme.css` that this feature restyles (brand, sign-in, pairing, download
  panel, buttons it replaces, the notice) SHALL be removed from the legacy stylesheet in the same change, so the
  token checker's legacy list never grows and shrinks to whatever the other screens still need.

## Sources

| ID     | Source                                                                                                                                  |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| SHM-01 | Brief ("site-home"); canvas artboard 02; direction-2026-11 (visual identity); ADR 041 item 7                                            |
| SHM-02 | Brief input 5 and "Decisions already taken" (the hero uses original art); maintainer, 2026-11-28 ("Aprovo tudo"); ADR 041 items 4, 6    |
| SHM-03 | NFR-13; ADR 041 item 1 (motion tokens collapse under reduced motion); DSY-01                                                            |
| SHM-04 | PRD (no Blizzard logos or images); AGENTS.md "Never do"; ADR 041 item 6; AWS-38                                                         |
| SHM-05 | FR-01; IDB-01, IDB-04, IDB-06, AWS-04 (the sign-in mechanism, unchanged); AD-029 (staging test sign-in); ADR 012                        |
| SHM-06 | FR-25, FR-26, FR-06; AD-183 (list for signed-in players); canvas artboard 02; rule 5 (what the agent never does)                        |
| SHM-07 | FR-29 (the latest release); AGR-09 (SmartScreen honesty); AGR-08 (policy link); PRD J4                                                  |
| SHM-08 | FR-03; PRD J4 ("baixa a última versão pelo site, aceita o termo de captura, lê o código no agente e digita no site"); AWS-06/08, AWS-16 |
| SHM-09 | FR-25; brief ("site-home", "Exit criteria"); `room-list-screen` (decisions.md, "To confirm")                                            |
| SHM-10 | NFR-12; AGENTS.md rule 9; ADR 041 item 7; brief exit criterion "Journeys … in English and pt-BR"                                        |
| SHM-11 | NFR-13; ADR 041 item 3 (contrast checked by a test over the token pairs)                                                                |
| SHM-12 | NFR-13; brief exit criterion "Identity and design system" (390 px)                                                                      |
| SHM-13 | ADR 012 (one origin); ADR 041 item 2; NFR-07 (no third-party service)                                                                   |
| SHM-14 | AGR-08; ADR 041; brief ("Identity and design system")                                                                                   |
| SHM-15 | DSY-03 (the legacy list only shrinks); brief ("Identity and design system")                                                             |

## Requirement Traceability

| Requirement ID | Story                                   | Proof                                                                                               |
| -------------- | --------------------------------------- | --------------------------------------------------------------------------------------------------- |
| SHM-01         | A visitor understands the product       | acceptance `@SHM-01`; component test of the page                                                    |
| SHM-02         | The hero is original                    | acceptance `@SHM-02`; component test of the scene; drift test of the mascot file against the master |
| SHM-03         | A visitor who wants less motion         | acceptance `@SHM-03`; CSS test that every animation has its reduced-motion override                 |
| SHM-04         | The site is not Blizzard's              | acceptance `@SHM-04`; `scripts/check-images.mjs`; unit test of the images the page may use          |
| SHM-05         | A visitor signs in                      | acceptance `@SHM-05`; component tests; IDB and AWS scenarios stay green                             |
| SHM-06         | A visitor learns what it does           | acceptance `@SHM-06`                                                                                |
| SHM-07         | A visitor downloads the agent           | acceptance `@SHM-07`; AWS-17, AGS-30, AGR-09 scenarios stay green                                   |
| SHM-08         | A new player pairs the agent            | acceptance `@SHM-08` (English and pt-BR); component tests; AWS-06, AWS-16 scenarios stay green      |
| SHM-09         | A signed-in player is not shown a pitch | acceptance `@SHM-09`; SHL-02, SHL-03, SHL-05 scenarios stay green                                   |
| SHM-10         | English and Portuguese                  | acceptance `@SHM-10`; locale completeness test; a test that no home string is typed in capitals     |
| SHM-11         | Keyboard and contrast                   | acceptance `@SHM-11`; contrast unit test over the page's token pairs                                |
| SHM-12         | A phone                                 | acceptance `@SHM-12` at 390 and 360 px                                                              |
| SHM-13         | One origin                              | acceptance `@SHM-13`                                                                                |
| SHM-14         | The policy page in the identity         | acceptance `@SHM-14`; AGR-08 scenarios stay green                                                   |
| SHM-15         | The legacy stylesheet shrinks           | `pnpm lint:root` (token checker) and the harness test of the legacy list; no scenario               |

## How the two meet (landing and room list)

`/` is one route. `App` already reads the session before it renders, so the choice is one branch on `session`:

- `session === null` → `HomePage` (this feature, `apps/web/src/features/home/`).
- `session !== null` → today's signed-in page, in the new shell. `room-list-screen` replaces its main column with the
  list; this feature leaves that branch untouched except for the pairing steps and the download link (SHM-08), which
  `room-list-screen` places beside the list when the player has no agent.

Until `room-list-screen` merges, a signed-in player sees what they see on `phase/F3` today, restyled only where this
feature owns the pieces (header brand, pairing, download). The edit this feature makes to `App.tsx` is the signed-out
branch and the props of `Layout`; it does not touch the signed-in state, streams or boot code, so the two features can
merge in either order with a trivial conflict at most.

## Design of what the canvas does not draw

All three are built from `Panel`, `Button`, `Tag`, `StatusDot`, `Header`, `PageShell` and tokens; none needs a new
component. A screenshot of each goes in the PR.

**Sign-in entry.** The header's account slot keeps its controls, restyled: the Battle.net link is a gold
primary-button-styled link (`Button` look, a link underneath, so the accessible role and name do not change);
beside it, on staging only, the test sign-in as a compact labelled group (the caption "Sign in with a test account",
the field "Player name", the button "Sign in") that wraps below the brand on a phone. A refused Battle.net sign-in
shows its message as a `role="alert"` line under the header controls (a blood-toned mark and text, AA). States: idle,
submitting (the test button is `loading`), refused (alert), invalid name (alert), signed in (the profile chip, not this
feature). The hero repeats the call as "Browse open rooms" when Battle.net sign-in is offered; when only the staging
form exists, the hero shows no call of its own and the form is the way in.

**Agent download.** One section on the landing, `#download`: a `Panel` titled "Download the agent for Windows" with
the sentence of what it is for, one link "Download the agent" (primary `Button` look) and, beside it in the same
paragraph, the SmartScreen note in muted text while the installer is unsigned (the paragraph is the pair's shared
container, as AGS-30 reads it); under it the links "Code signing policy" and "Source code · MIT". For a signed-in
player the same link and note live in the side column, or inside step 1 of the pairing steps (once per page).

**Pairing steps.** A `Panel` "Connect your agent" with an ordered list of three steps; each step is a number in a
condensed `Tag`, a one-line title and a line of help. Step 1: the download link and the note. Step 2: "Open the agent,
accept the capture terms and read the 6-digit code it shows." Step 3: the form (label "Pairing code", numeric input,
`autoComplete="one-time-code"`, the "Pair agent" button, `loading` while it asks). States: waiting (all three open),
invalid code and too many attempts (alert under the form, the code stays), failure (the shared error), paired (the
panel becomes one `role="status"` line "Agent paired" with a verified `StatusDot`). On a phone the steps stack and the
form fills the width.

## Hero composition (SHM-02)

One `HeroScene` component, `apps/web/src/features/home/HeroScene.tsx` with its CSS module, drawn in a single decorative
`<svg aria-hidden>` plus the mascot as an `<img alt="">` from `/brand/d2rmm-mascot-primary.svg`. Layers from the back:
the ground (token gradient from ground to blood-dark), a wide blood-and-ember glow behind the mascot, a bronze rune
ring of two concentric circles with tick marks turning once a minute, the mascot at the right on desktop (centred above
the text on a phone) with a gold halo that breathes, and about twelve embers rising and fading. Every colour is a token
read from the CSS module (`fill: var(--color-ember)`); the SVG attributes carry geometry only. The text column sits on a
scrim (a ground-to-transparent gradient) so its contrast never depends on the art. Animations move `transform` and
`opacity` only; each duration is `calc(var(--duration-slow) * n)`, which is 0 under reduced motion, and each is also
set to `animation: none` under `@media (prefers-reduced-motion: reduce)`.

The mascot files `d2rmm-mascot-primary.svg` and `d2rmm-mascot-wink.svg` are copied from `docs/brand/logo/svg` to
`apps/web/public/brand/`; a unit test fails if a copy differs from its master. SVG is not a raster type for
`scripts/check-images.mjs`, and these are the project's own drawings.

## Decisions

Conservative defaults (SKILL.md, "Gray areas"). The rows marked **see** are for the maintainer's review.

| ID  | Decision                                                                                                                                                                                                                                                                       | Why                                                                                                                                                                                               | Reversal                         |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| D1  | **The landing drops the canvas's ranking preview, activity picker and rating claim**, and shows no sample data. **See.**                                                                                                                                                       | Ranking is F5 ("Real data only", site-shell); game names are illustrative (ADR 017); the requirement wins over the canvas                                                                         | add the sections back in F5      |
| D2  | **The canvas's features carousel becomes a static grid of five cards**, and its tabs for the agent become three always-visible lists                                                                                                                                           | no hidden content, no script, nothing to operate by keyboard that does not need to be; smallest scope                                                                                             | none                             |
| D3  | **Signed-out header navigation is two anchors** ("How it works", "The agent"), with no "Open rooms" and no "Ranking". The signed-in header keeps "Open rooms" (design-system DSY-08)                                                                                           | the list is for signed-in players (AD-183), Ranking joins in F5                                                                                                                                   | one array in `Layout`            |
| D4  | **The sign-in controls stay in the header** with their existing accessible names, the staging test form included                                                                                                                                                               | `site-shell`, `identity-bnet`, `api-web-skeleton` scenarios pin them (a button "Sign in" in the banner, one "Sign in with Battle.net" link, a label "Player name"); they must stay green unedited | move them into the hero          |
| D5  | **The brand is a link, not an `h1`, on the landing**; each page owns its single `h1` (the hero headline on the landing; the shell's brand `h1` stays on the signed-in page and on the code signing policy page, whose scenarios read its title at level 2)                     | one `h1` per page (SHL-05, DSY-02 read the first `h1`)                                                                                                                                            | a prop on `Layout`               |
| D6  | **The mascot is two SVG files copied from the masters** to `apps/web/public/brand/`, with a drift test, not an inline TSX copy                                                                                                                                                 | the masters hold the mascot's own colours, and the token checker rightly refuses a hex in TSX; `<img>` keeps the art out of the lint                                                              | inline it with a token exception |
| D7  | **No language switcher on the landing**: it follows the browser. The canvas's "EN · PT" belongs to the profile feature's switcher                                                                                                                                              | the brief gives the switcher to `profile`; the landing needs no state. **See.**                                                                                                                   | add it to the header slot        |
| D8  | **The footer keeps the policy link and adds "Source code" (the repository)**; the canvas's Privacy and Discord links are not shown                                                                                                                                             | no page and no community server exist to link to; a dead link is dishonest                                                                                                                        | add links when they exist        |
| D9  | **No new component in `packages/design-system`.** A page section is a plain element on tokens in this feature's CSS module; steps are `Panel` + `Tag`. If the room-list or profile screens also need a "section" or "stepper" component, they can ask the design-system worker | smallest scope; the system is still finishing part 2                                                                                                                                              | extract later                    |
| D10 | **A signed-in player at `/` sees today's page until `room-list-screen` merges**; the landing is for signed-out visitors only                                                                                                                                                   | the list is FR-25's screen and another feature's; no half-built list                                                                                                                              | none                             |
| D11 | **Copy is the canvas's wording where it still tells the truth**, English source here and pt-BR written by the worker in the same tone; the pt-BR of the headline is "Encontre seu grupo. Pule o lobby." **See** (the maintainer reads the pt-BR copy in the PR)                | NFR-12; the hero's pt-BR headline is the one most seen                                                                                                                                            | edit the locale file             |
| D12 | **One "Download the agent" link per page**, and exactly one link named "Sign in with Battle.net" (the hero and closing calls are named "Browse open rooms" and "Sign in to start")                                                                                             | existing steps resolve both names in strict mode; two matches would fail scenarios this feature must not edit                                                                                     | rename in the steps              |

## Copy (English source)

| Place         | Text                                                                                                                                                                                                                                                                                                                                                    |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hero          | eyebrow "Matchmaking and open rooms · Diablo II: Resurrected"; headline "Find your party. Skip the lobby."; "Open rooms with the filters the game never had. You play. We organize."; "Browse open rooms"; "See how it works"                                                                                                                           |
| Why           | "A timeless classic, finally organized"; "The in-game lobby is a wall of names. No filters, no way to know who is really inside, no way to tell a full Baal run from an empty one."; "Here every room shows what it is for, who is in it and whether the game is actually running, because a read-only desktop agent confirms it from the game window." |
| Cards         | "Open rooms with filters" · "Quick match with a ready check" · "Presence you can trust" · "Game names, generated" · "English and Portuguese", each with the canvas's one line (no rating line)                                                                                                                                                          |
| How it starts | "Sign in with Battle.net" → "Download and install the agent" → "Accept the capture terms and read the code" → "Type the code here"                                                                                                                                                                                                                      |
| Agent         | "A read-only agent"; "What it does" · "What it never does" · "Open source" with the canvas's lines                                                                                                                                                                                                                                                      |
| Closing       | "Begin your next run"; "Sign in with Battle.net, pick a character and join a room in under a minute."; "Sign in to start"; "Download the agent" is not repeated (anchor "Get the agent" → `#download`)                                                                                                                                                  |
| Pairing       | "Connect your agent"; step titles as above; "Agent paired" and the existing error messages                                                                                                                                                                                                                                                              |

The visible words of the headings are typed in sentence case; the style makes the display font uppercase.

## Telemetry

No new request path, job or loop: the landing reads `/v1/config` and `/v1/me` as the page does today (rule 10). The
page's journey spans are unchanged.

## Risks

- `App.tsx` is shared with `room-list-screen` and `quick-match`; the landing branch is isolated in `features/home/` so
  the conflict stays at one `if`.
- The step helpers `openSiteSignedIn` and the "opens the site" steps wait for English text; every pt-BR scenario here
  uses a step that waits for something language-neutral (lessons, 2026-11-28).
- The hero's motion on a low-end phone: only `transform` and `opacity` move, about twelve elements.
