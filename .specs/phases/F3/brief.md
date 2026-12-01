# Phase F3 — Open rooms

**Goal**: The product the maintainer wants to launch, end to end with platform rooms and in the approved identity. A
signed-in player opens the list of open rooms, filters it, creates a room or joins one directly, or presses quick
match; the room, in-game and profile screens follow the design canvas. In parallel the agent learns to read the D2R
game-search screen, sending nothing yet, so that F4 (rooms spotted in game) only has to list what is read.
**Roadmap**: .specs/phases/ROADMAP.md#f3
**Status**: APPROVED — 2026-11-28

## How F3 runs

The lean flow of ADR 029 (`.claude/skills/d2rmm-phase-runner/SKILL.md`): per feature a spec with its Gherkin
scenarios, a design only when Large or Complex, a task checklist, one PR into `phase/F3` merged when CI is green.
Mutation runs in the nightly. The maintainer approves this brief and the review; in between only the escalations of
AGENTS.md and the inputs below reach them.

Where the work runs is what F2 settled (`docs/engineering/cloud-sessions.md`):

- **Orchestrator and workers are cloud sessions** in the environment "d2rmatchmaking". Workers are titled
  "ORQ012 · <feature>", run on Sonnet (ADR 031) on `feat/F3-<feature>`, and draft their own spec, scenarios and tasks
  as batch 0, which the orchestrator reviews before batch 1. **At most 3 workers at a time.**
- **Real prints never enter the repository.** The game-search prints reach CI the way F2's did (the encrypted
  real-print archive read by `ocr-real`); tuning against them happens only there and on the maintainer's machine.
- **The visual reference is in the repository**: `docs/design/canvas/project/<Artboard>.dc.html` and
  `docs/product/direction-2026-11.md`. A worker rebuilds a screen with tokens and components and never pastes the
  canvas's inline styles (ADR 041). Where the canvas and a requirement disagree, the requirement wins and the PR says
  so.
- **Contracts are edited by one feature at a time** (AD-035): the "Depends on" column orders the features that change
  `packages/contracts`.

## Exit criteria

Every item needs a proof in the phase review.

- [ ] **First: the pt-BR selection screen is read** (regression found 2026-11-24 on a fresh staging database,
      `docs/engineering/incidents/2026-11-24-pt-br-selection-screen.md`): with the game in pt-BR the agent recognises
      the character selection screen and reads the cards, so a new player can add characters. Proof: `ocr-real` green
      on the maintainer's two pt-BR selection prints, `ocr-variations` not regressing, and one fresh account on
      staging adding a character from a pt-BR client.
- [ ] **The room list is the main screen (FR-25).** A signed-in player sees the open rooms of their region, filters by
      origin, activity, difficulty, ladder and core, "only rooms with a free slot" and "only rooms my character can
      join", sees the empty state with its two calls, and the list updates live within NFR-01. Every row carries its
      origin; in F3 every row is a platform room. Proof: `@FR-25` scenarios; the maintainer's run on staging.
- [ ] **Create and join (FR-37, FR-26, FR-14, FR-31).** A player creates a room from the list with activity,
      difficulty and predefined tags, becomes its host and the room is listed while it has a free slot. Another player
      joins it directly, with no queue and no ready check, under FR-08, FR-09 and FR-31. A leveling room accepts a join
      while active; a PvP room only while it forms. A slot freed by a member who leaves reopens on the list. Proof:
      `@FR-37`, `@FR-26`, `@FR-14`, `@FR-31` scenarios; a staging run with bots that join an open room.
- [ ] **Quick match replaces the matchmaking page (FR-06, FR-07, FR-12).** The button on the list queues with the
      activity and difficulty of the filters and the active character, asks only what the filters lack, and keeps the
      player on the list while it searches. A found party opens the ready check over the list; the ready check exists
      nowhere else. Joining or creating a room cancels the ticket. The `/matchmaking` page is gone. Proof: `@FR-06`,
      `@FR-07`, `@FR-12` scenarios; J1 and J2 on staging with bots.
- [ ] **Room and in-game screens (FR-18).** The room screen shows the game name, the steps, the party and the stage
      for host and member; the in-game screen shows the run, its clock, party presence, the run history and the next
      run's name before the host starts it with one button. Proof: `@FR-18`, `@FR-15`, `@FR-16` scenarios.
- [ ] **Profile (FR-02, FR-04, FR-05).** Characters read by the agent, ladder and era declared there once per
      character, a character without them blocked from rooms and queues with the reason shown, agent status, pairing a
      new PC in place of the current one, language and the accept hotkey. Proof: `@FR-02`, `@FR-04`, `@FR-05`
      scenarios.
- [ ] **Identity and design system (ADR 041, NFR-12, NFR-13).** Home, room list, room, ready check, in game and
      profile are built from tokens and shared components. No raw colour or font outside the tokens file (lint); every
      text and mark pair passes AA (contrast tests); every screen is operable by keyboard; every string exists in
      English and pt-BR; at 390 px wide no screen scrolls sideways except the room table inside its own box. No
      Blizzard asset is in the repository or on the site. Proof: the lint rule, the contrast tests, `@NFR-13`
      scenarios, a Playwright viewport check, `scripts/check-images.mjs`.
- [ ] **The design system is official and documented in Storybook (ADR 041).** `packages/design-system` holds the
      tokens, the fonts and every shared component; Storybook documents each token group and has stories for every
      variant and state of every component; the stories' accessibility and interaction tests and their visual
      snapshots run in CI; the static Storybook is published with the staging site; a usage guide is in
      `docs/engineering/design-system.md`. Proof: the Storybook link, the CI job, and a harness check that every
      exported component has stories.
- [ ] **The desktop agent's window follows artboard 08b.** One fixed 320 × 440 window on the shared design system:
      the mascot in the middle, one status line and one link out to the site, in six states (pair this PC with its
      code, connected, ready check, joining with the game name, presence confirmed, needs attention), plus the
      capture terms as a first-run screen taken from artboard 08. The ready check, settings and the full terms open on
      the site; the accept hotkey keeps working in the game. English and pt-BR. **Diagnostics by build channel**: the
      diagnostics panel (what the agent reads: screen, capture mode, readings) is in the window and open by default
      in preview and staging builds, and is not compiled into the production build at all. Proof: stories of each
      state, the window's component tests, a source-rule test that the production build has no diagnostics panel, the
      Windows build's `--self-check`, and the maintainer's look at the preview installer.
- [ ] **The game-search screen is read (FR-33).** On the maintainer's real prints, in English and pt-BR clients,
      windowed and full screen, the agent recognises the game-search screen and reads the rows of the game list (name,
      player count), the selected game's details, and the game's answer to a join attempt (does not exist, full,
      other). **Zero wrong readings**: a row or an answer is read correctly or refused, never read as another. The
      agent sends none of it: no new route, no new observation kind. The number of OCR calls per look on that screen
      stays inside the NFR-02 budget. Proof: `ocr-real` green on the new prints, `ocr-variations` counts with a floor
      and a ceiling, a source-rule test that nothing is sent, unit tests on drawn fixtures.
- [ ] **Load (NFR-14).** The nightly's journey includes the room list: 100 or more players, 0 errors, and bytes per
      player-hour at or below **125,000** (416,567 at the end of F2). Proof: the nightly report.
- [ ] **Telemetry carry-overs from F2 closed**: the agent's spans carry `service.name` and their trace ids keep 32
      hex digits; the telemetry egress decision (input 6) is applied. Proof: a TraceQL query on staging and the
      nightly egress figure.
- [ ] **Journeys are checked from an empty database, in English and pt-BR** (lessons, 2026-11-24). Proof: the
      maintainer's staging run starts from a fresh account in each language.
- [ ] **Nightly green three nights in a row** on `phase/F3` before the review: acceptance, load, quality ratchet, and
      mutation with no unexplained survivor in the code F3 adds. Proof: the three run links.

## Features

| Feature             | Size    | Depends on    | Parallel | Canvas  | Covers                                                 |
| ------------------- | ------- | ------------- | -------- | ------- | ------------------------------------------------------ |
| pt-br-select-screen | Small   | —             | first    | —       | FR-02 (regression)                                     |
| agent-telemetry-fix | Small   | —             | yes      | —       | NFR-09 (F2 carry-over)                                 |
| design-system       | Large   | —             | first    | 01      | NFR-12, NFR-13                                         |
| game-search-reading | Complex | —             | yes      | —       | FR-33, NFR-02, NFR-03, NFR-04                          |
| room-list           | Large   | —             | yes      | 03      | FR-25, NFR-01, NFR-14                                  |
| open-rooms          | Large   | room-list     | after it | 03, 03b | FR-37, FR-26, FR-14, FR-15, FR-31, FR-08, FR-09, FR-32 |
| quick-match         | Medium  | open-rooms    | after it | 03, 04  | FR-06, FR-07, FR-12, FR-13                             |
| room-screens        | Medium  | design-system | yes      | 03b, 05 | FR-18, FR-15, FR-16, FR-17                             |
| profile             | Medium  | design-system | yes      | 07      | FR-02, FR-04, FR-05                                    |
| site-home           | Medium  | design-system | yes      | 02      | FR-01, FR-03, FR-29 (entry points)                     |
| agent-window        | Medium  | design-system | yes      | 08b     | FR-03, FR-05, FR-12, NFR-12                            |
| stream-budget       | Medium  | room-list     | after it | —       | NFR-14                                                 |
| preview-sign-in     | Small   | —             | yes      | —       | FR-01 (sign-in on PR previews)                         |

The "Depends on" column names features only (`pnpm phase:status` reads it). Two features also wait for the
maintainer's prints before their reading work starts: `pt-br-select-screen` (input 7) and `game-search-reading`
(input 1); their spec and drawn fixtures can start earlier. The site part of `room-list` uses `design-system`; its API
part does not.

Primary in F3 (roadmap): FR-25, FR-26, FR-33, FR-37. The other requirements were proved in F1 or F2; F3 revises their
wording or their interface (AD-180…AD-182) and its review proves the revised behaviour.

What each feature is:

- **`pt-br-select-screen`** (agent, runs first): the agent never recognises the selection screen of a pt-BR client
  ("Tela: não reconhecida" in every capture mode; English works). No real pt-BR selection print was ever in the
  real-print archive, and the saved characters of the old staging database hid it. `ocr-check` learns a pt-BR
  selection print, the fix follows rule 14 (drawn fixture first, then the real-print proof), and the journey is
  checked again from an empty database.
- **`agent-telemetry-fix`**: the agent's resource carries `service.name`; its trace ids keep leading zeros; the
  egress decision (input 6) is applied.
- **`design-system`**: the official design system (maintainer, 2026-11-28), in `packages/design-system`: tokens,
  self-hosted fonts, the shared components (button, framed panel, chip, switch, status dot, tag, party pips, table
  row, dialog, select, progress, the page shell with the header: Open rooms, agent status, profile chip; Ranking
  stays out until F5), the phone breakpoints, Storybook with documentation pages and stories for every state, the
  story tests in CI (accessibility, interaction, visual snapshots), the published Storybook, the lint rule, the
  contrast tests and the usage guide.
- **`game-search-reading`**: agent only, under rule 14. Screen recognition gains the game-search screen; new reading
  modules for the list, the selected game and the join answers, in English and pt-BR, listed in
  `scripts/agent/reading-modules.json`; phrases and regions in the remote configuration. It also checks, on the
  prints, whether the game list can show a game with a password (ADR 040, item 7).
- **`room-list`**: the list query and its stream (snapshot plus coalesced changes, `origin` on every row), the
  filters, compatibility with the active character, the empty state, the list screen.
- **`open-rooms`**: creating a room from the list, the direct join, joins into an active leveling room, tags, slots
  that reopen, the revised invariants (INV-03, INV-04, INV-06), and the staging bots joining an open room.
- **`quick-match`**: the button, the short step for what the filters lack, the searching banner, the ready check over
  the list, cancelling on join, removing the matchmaking page.
- **`room-screens`**: the room before the game and the run in progress, restyled; the next run's name shown ahead; the
  expired, closed and left states.
- **`profile`**: characters, ladder and era, agent status and re-pairing, language switcher, the hotkey.
- **`site-home`**: the landing page with original hero art, the non-affiliation notice, sign-in, the agent download
  and the pairing steps (J4) in the new identity.
- **`agent-window`**: the desktop agent's window rebuilt from artboard 08b
  (`docs/design/canvas/project/AgentLean.dc.html`) on the design system: the mascot, one status line, one link out,
  and a footer with Settings, Terms and the version; the first-run capture terms come from artboard 08
  (`Agent.dc.html`), because consent is given in the agent before it captures (NFR-05). It changes what the window
  shows, not what the agent reads or sends (rule 5). The window's size changes from 420 × 320 to 320 × 440. The
  diagnostics panel exists only in preview and staging builds, open by default; the production build is compiled
  without it (a build-time switch from the channel the delivery platform already sets, never a runtime setting). The
  "send diagnostics" choice of ADR 037 is a different thing and does not change: it stays reachable from the tray
  menu.
- **`stream-budget`**: the cuts that bring bytes per player-hour to the target, with the list in the load journey.

Order of dispatch: `design-system` and `room-list` (API part) first; `pt-br-select-screen` and `game-search-reading`
as soon as their prints arrive; then the screens and `agent-window` in parallel, three workers at a time.

### Not designed yet, and the feature that designs it

Each is drawn by its feature from the tokens and components, described in the PR with a screenshot, and listed in
`decisions.md` for the review.

| Not designed                                                    | Feature                                                                |
| --------------------------------------------------------------- | ---------------------------------------------------------------------- |
| The form to create a room (activity, difficulty, tags)          | `open-rooms`                                                           |
| The quick-match step for format, rules, role and minimum level  | `quick-match`                                                          |
| Room states: expired, closed, left, host changed                | `room-screens`                                                         |
| Sign-in, agent download and pairing in the new identity         | `site-home`                                                            |
| Phone layouts beyond wrapping                                   | each screen's feature, on `design-system`'s breakpoints                |
| The desktop agent's window in the new identity                  | drawn on 2026-11-28 as artboards 08 and 08b; `agent-window` builds 08b |
| The agent's diagnostics panel (preview and staging builds only) | `agent-window`                                                         |
| The agent's tray menu and its capture-terms full text screen    | `agent-window`                                                         |
| The detail view of a spotted room                               | F4 (`spotted-list`); not in F3                                         |
| The sightings switch on the profile                             | F4 (`sighting-consent`); `profile` leaves its place in Preferences     |

## Decisions already taken

- The visual identity is approved (maintainer, 2026-11-28: "Aprovo a identidade."). AD-185.
- The roadmap has seven phases; the room list comes before the competition; spotted rooms are F4 (AD-178, AD-179).
- The PRD rewording of FR-02, FR-06, FR-07, FR-12, FR-14, FR-18, FR-25, FR-26 and FR-31, and the new FR-37
  (AD-180…AD-182, from the decisions of the design session).
- The 16 questions of the replanning were shown with the conservative option marked; the maintainer answered the
  identity and the prints and told the runner to proceed (2026-11-28: "Depois que atualizar todos os documentos, vá
  para o planejamento da F3"). The options adopted, which this brief's approval confirms (AD-183, AD-184, AD-186):
  - the list is for signed-in players, shows only the player's region, and uses the glossary's activities (Heralds
    included; no generic rush, no 4v4);
  - a room created from the list has predefined tags and no free text until moderation exists (F6);
  - a leveling room accepts joins while active; a PvP room only while it forms;
  - quick match needs an activity and a difficulty chosen and asks the rest in one short step;
  - joining or creating a room cancels a quick-match ticket; the canvas's game names are illustrative (ADR 017
    stands); "Pair another PC" replaces the paired agent (AD-037 stands); characters still come from the
    character-select screen; the language switcher is built; Ranking is out of the menu until F5;
  - the hero uses original art; the rule on Blizzard material stands;
  - spotted rooms (F4): listed only from the game-search screen, name and counts only, opt-in, stale at 5 minutes and
    removed at 10, removed only by "does not exist", owned by Lobby Room in memory.
- The design system is official, with Storybook, and the agent gets its own layout in this phase, clean and with
  only what is needed, in the style of the Gamers Club client (maintainer, 2026-11-28: "Quero que seja feito o
  design system de forma oficial mesmo, com storybook e etc. Também quero que nessa fase tenhamos um layout legal
  (seguindo o estilo) do agente."). Artboard 08 was drawn for it and added to the canvas.
- The agent window is the lean one, artboard 08b (maintainer, 2026-11-28: "Perfeito. Gostei dessa versao nova"), with
  the first-run capture terms of artboard 08 as recommended in input 8.
- Diagnostics are available by default in preview builds and removed from the production build (maintainer,
  2026-11-28: "o diagnostico fica disponível por padrao nas versoes preview. A versao de produção remove o
  diagnostico na hora"). Read as the diagnostics panel of the agent window; the telemetry choice of ADR 037 is
  untouched.
- "Aprovo tudo" (maintainer, 2026-11-28) answers the inputs below with their recommendations: ADR 041 is accepted
  (input 2); 125,000 bytes stays an exit criterion (3); the game-search ratchet metrics are added after the first
  green run (4); the hero is drawn in code around the mascot (5); production exports only the agent's room-path spans
  and samples vision spans at 1 % (6); the agent window is 08b with the terms screen (8). The prints (inputs 1 and 7)
  are still to come. ADR 039 and ADR 040 stay Proposed until the F4 kickoff, as input 2 says.
- The 125,000 bytes per player-hour target that F2 deferred is an F3 exit criterion (AD-186; F2 brief Revision 4).
- Mutation only in the nightly; zero wrong readings before correct readings; no real print in the repository.
- Field validation on the game PC is kept short: the maintainer validates journeys on staging with the staging bots,
  and broader field runs happen after launch if errors call for them (maintainer, 2026-11-24: "Qualquer coisa
  pós-lançamento, depois de todas as fases, se chegarmos a cenário de bastante erro, refazemos a jornada desta forma
  ou de outras."). Staging follows `phase/F3` during the phase (`docs/engineering/delivery.md`).
- This brief replaces the draft of 2026-11-24 for an F3 "Competition" (commits 8749509c and a3d07c60 on `phase/F3`).
  Its competition features, its questions on seasons and dispute prints and its 1v1 options are the input of the F5
  kickoff; its pt-BR regression, telemetry fix and egress question are carried here.

## What I need from you

1. **The real prints of the game-search screen**, added to the encrypted real-print archive like F2's. English and
   pt-BR clients, windowed and full screen: the game list with several games (top and scrolled), one game selected
   with its details, and each answer the game gives to a join attempt (does not exist, full, any other refusal).
   `game-search-reading` starts when they arrive; nothing else waits for them.
2. **Accept ADR 041** (design system and tokens), or say what to change. `design-system` is the first feature and
   every screen depends on it. ADR 039 and ADR 040 can wait until the F4 kickoff; `room-list` only carries `origin`
   in its contract.
3. **The 125,000 bytes target as an F3 exit criterion** — options: (a) keep it as written; (b) F3 only may not get
   worse than the current ceiling of 447,000, and the target moves to F6. Recommendation: (a), because the live list
   is where the stream is redesigned anyway and the target has been deferred twice.
4. **New ratchet metrics for the game-search reading** (correct floor, wrong ceiling at 0), added to
   `.quality-baseline.json` after the first green run, as F2 did for the Party panel. The baseline is yours (rule 4).
5. **The hero art.** Default: a scene drawn in code around the mascot. If you want an illustration of your own
   (nothing made from Blizzard art), hand it over before `site-home` starts.

6. **Telemetry egress (AD-128, asked in the 2026-11-24 draft).** T12 measured a share of about 1.89 of the 5 GiB
   budget at the production ratio, the agent's vision spans being about 43 %. Options: (a) in production, export only
   the agent's room-path spans and sample the per-frame vision spans at 1 % (staging keeps 100 %); (b) lower every
   production ratio to 1 %; (c) accept the share until there are players. Recommendation: (a), because the room path
   is what diagnoses a failed confirmation and the per-frame spans are where the bytes are.
7. **Two pt-BR selection prints**, for the first item: the selection screen with your characters listed, and the same
   with the difficulty popup open, added to the encrypted real-print archive with the game-search prints of input 1.
   Until the fix, playing with the client in English works.

8. **Which agent window to build** — options: (a) artboard 08, a 380 × 540 window with eight full states (terms,
   code, ready check with Accept, settings inside the window); (b) artboard 08b, a 320 × 440 window with the mascot,
   one status line and one link out, where the ready check, settings and terms open on the site. Recommendation: (b)
   for the layout, keeping from (a) the capture terms as a first-run screen, because consent has to be given in the
   agent before it captures (NFR-05). `agent-window` waits for this answer; nothing else does.

## Out of scope

- Rooms spotted in game on the site and the server: sightings, the spotted section, copy name, expiry, the consent
  switch (F4, FR-34…FR-36). In F3 the agent reads the screen and sends nothing.
- PvP score, disputes, ELO, rune ranks and the Ranking screen (F5, FR-19…FR-24, FR-30).
- Moderation, free text in rooms, LGPD review, SignPath and agent promotion, ultrawide and 4:3, the 95 % share of
  synthetic variations (F4 and F6, AD-186).
- A public, signed-out view of the room list; a light theme; a region filter.
- The hero video and anything made from Blizzard art.

## Approval

**Approved**: 2026-11-28 - user: "Aprovo tudo"

## Revision 1 — sign-in on pull-request previews (2026-11-29)

**Why.** A feature PR's preview (`feat-f3-….d2rmatchmaking.pages.dev`) cannot sign in: Battle.net only returns to the
callback addresses registered on the staging client, so the maintainer cannot try a feature before it merges.

**What changes.** A new Small feature, `preview-sign-in`, with a security review:

- Sign-in started on a preview of the site goes through the address already registered (the staging callback). After
  the callback, the server sends the browser back to the preview it started from with a one-use code that lives a few
  seconds; the preview exchanges it, through its own `/api` proxy, for the normal session cookie on its own address.
- The return address is accepted only when it is an `https://<label>.d2rmatchmaking.pages.dev` origin (one label, no
  path), checked on the server, and is carried in the signed OAuth state, never trusted from a later request. A code
  is bound to that origin, used once, and refused after it expires. Production never issues one.
- Covers feature previews whose `/api` reaches the staging API; a preview with its own API (ADR 030) is out of scope.
- Signing in on `phase-preview` also works this way, so its callback no longer has to be registered on the staging
  client.

Dispatched alongside `quick-match` (it touches the API's sign-in, quick-match the site).

**Approved**: 2026-11-29 - user: "Aceito o recomendado" (sign-in on previews, option 1: back through the registered
address with a one-use code)

## Revision 2 — reading at any game resolution (2026-11-30)

**Why.** The maintainer's field test at 1440×900 (windowed, pt-BR, selection screen) read nothing: every frame was
captured but ended `unknown`. Nothing below 1920 wide was ever proved: every real print and drawn fixture is 1920 wide,
the OCR enlarges crops by a fixed factor at any frame size, and the reading spans carry no frame size. The maintainer
set it as an architectural characteristic: the product must be playable at every screen size the game offers (ADR 042).

**What changes.** A new Large feature, `any-resolution-reading` (prefix ARR), with a security review for its telemetry
step, in three steps:

1. Letter size and telemetry: the enlargement factor follows the frame so text reaches the OCR at its 1920×1080 size
   (unchanged at today's print heights); the `agent.vision.*` spans carry the frame and reading geometry, game-written
   text in both tiers and player-written text on staging/preview only (ADR 037 unchanged), never a pixel.
2. The proof matrix: drawn fixtures at 1280×720, 1280×800, 1366×768, 1440×900, 1600×900, 1760×990, 1680×1050 and
   1920×1080 × window/full screen × en/pt-BR, and per-height floors in the `ocr-variations` ratchet; a resolution with
   no real print and no field data is shown as "not yet verified".
3. Layout measured on the frame, after `game-search-reading` (#242) and `pt-br-select-screen` (#243) merge (rule 14 in
   full).

No new real prints: the proof against the game is field telemetry (share of frames recognised or refused per resolution and mode, in Grafana); a resolution with no field data is "not proved".

**Approved**: 2026-11-30 - user: "Aprovo tudo" (answering four items: accept ADR 042; add this feature to F3 with steps
1 and 2 now and step 3 after #242 and #243; one real print per resolution in the encrypted zip; player-written text in
telemetry on staging/preview only, as ADR 037 says)

**Correction (2026-11-30)**: in the design session the maintainer answered the prints question with "Não quero adicionar mais nenhum print. Você já tem todo o insumo possível para resolver o problema. Aprova o resto." That later, specific answer replaces the "one real print per resolution" item above; the rest of the approval stands.

## Revision 3 — fixes from the maintainer's field test (2026-12-01)

**Why.** The maintainer's test of 2026-12-01 (agent preview 0.3.0, pt-BR, 1920×1056 windowed, site on `phase-preview`)
found two defects and one product change:

- Every write from the phase preview failed with `403 {"error":"forbidden"}` (declaring ladder/era, queue, rooms,
  ready check): the preview's `/api` reaches the staging API, whose same-origin guard accepts only `SITE_ORIGIN`
  (`https://staging.d2rmatchmaking.pages.dev`). Sign-in works because Revision 1 made it accept preview origins.
- The agent sometimes reads only one of two characters: the card's level/class box is taken from the first OCR variant
  that found the card, and a variant that saw "Nv. 11" without the class gives a box too narrow to read the class, so
  the card is refused. The refusal reason never reaches telemetry.
- Era is declared once (PRF-03, FR-02 "uma vez por personagem"), but a character's era can change in the game.

**What changes.** Four new features (the fourth from the maintainer's message of the same day, "não deveria ficar
assim. corrija", about the broken trace list):

1. `preview-writes` (Small, prefix PVW, security review): on staging only (`PREVIEW_SIGN_IN_DOMAIN` set, never in
   production), `requireSameOrigin` and `requireAgentOrSite` also accept an `Origin` that passes the same check as the
   preview sign-in return address (`parseReturnOrigin`: `https://<one label>.d2rmatchmaking.pages.dev`). A 403 from
   either guard logs and traces its reason (no header values). The session cookie, JSON body and every other check
   stay as they are.
2. `card-level-box` (Small, prefix CLB, rule 14 in full, security review for the telemetry): among the OCR variants
   that found a card, the level/class re-read box is chosen from the widest level line (or the one that holds the
   class), not the first; the `RejectReason` of a refused card goes to its span as a code (no text, no pixel).
3. `era-change` (Medium, prefix ERC): the profile lets a player change a declared era ("Change" next to the declared
   value); the change is refused while the character holds a queue ticket or a room seat. Changes PRF-03; FR-02 in the
   PRD needs the maintainer's wording ("uma vez por personagem").

4. `trace-roots` (Small, prefix TRR, security review: telemetry): API traces listed in Grafana as "<root span not
   yet received>". Proven cause (traces 845cd0ea…, 1370f2de…, 115b4ccd…, b1c81b7d…): the API continues the browser's
   `traceparent`, and the browser's spans, sent through `/api/v1/telemetry/traces`, are refused by
   `requireAgentOrSite` on preview origins, so the root never arrives; `preview-writes` removes that. Also: the browser
   flushes its spans when the page is hidden or closed (today a batch still waiting is lost); API spans carry
   `http.route` and are named by it (today every span is only the method, and a 403 shows no route). The sampler
   (AD-100: the API re-decides an unsampled remote parent) is not changed here; any change goes to the maintainer.

A room-list filter by era is a new requirement for the next phase (ROADMAP), not F3.

**Approved**: 2026-12-01 - user: "Avance o trabalho, aceito todos os pontos." (answering four items: staging accepts
writes from preview origins with the preview sign-in's check; a fix PR for the agent's card box and the refusal reason
in telemetry, rule 14; era can be changed after it is declared; the era filter of the room list in the next phase)
