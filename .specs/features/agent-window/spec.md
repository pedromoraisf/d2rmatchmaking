# Agent window — Specification

**Phase**: F3 (covered by the brief's approval, ADR 029) · **Size**: Medium · **Security review**: yes (desktop agent)

## Problem

The agent's window is a stack of forms: pairing, consent, telemetry switch, status list, hotkey field and a
diagnostics list, in a 420 × 320 window, in no design language. The maintainer drew the replacement on 2026-11-28
(artboard 08b, `docs/design/canvas/project/AgentLean.dc.html`, "Perfeito. Gostei dessa versao nova") and asked that the
diagnostics exist in preview builds and be removed from the production build ("o diagnostico fica disponível por padrao
nas versoes preview. A versao de produção remove o diagnostico na hora"). The window becomes one fixed 320 × 440 screen
on the shared design system (ADR 041): the mascot, one status line and one link out to the site. Rooms, the ready check,
settings and the terms open in the browser. The capture terms stay a first-run screen, from artboard 08
(`Agent.dc.html`), because consent is given in the agent before it captures (NFR-05).

This feature changes what the window **shows**. It does not change what the agent reads or sends (AGENTS.md rule 5,
ADR 010).

## What exists today (read before planning)

- `apps/agent/src/app/App.tsx` stacks six views (`ConsentView`, `TelemetryView`, `PairingView`, `StatusView`,
  `HotkeysView`, `DiagnosticsView`) over one `agent-state` event (`AgentView`, `shared/labels.ts`) and five commands
  (`get_new_code`, `get_consent`/`set_consent`, `set_hotkey`, `get_diagnostics`/`set_diagnostics`).
- The window is 420 × 320 (`tauri.conf.json`), `create: false` (built by `app.rs` at start), CSP
  `default-src 'self'; … img-src 'self'`, navigation limited to the bundled app (`is_app_url`, AGS-04).
- **There is no tray today** (agent-skeleton listed it as not needed) and **no way to open a link**: the window cannot
  navigate out, and `HotkeysView`, `TelemetryView` and `ConsentView` hold the only controls for the hotkey (AST-01),
  the "send diagnostics" choice (ADR 037, OBT-14…17) and the consent (CHR-01, CHR-02, withdraw).
- The build channel (`preview`, `staging`, `production`) is fixed at compile time by `D2RMM_CHANNEL`, read by the app
  crate (`src/channel.rs`, ADR 033); a build without it is production. `stage-build.yml` sets it on the `tauri build`
  step only. The window bundle (`pnpm --filter @d2rmm/agent build`) is built **before** that step and never sees it.
- The agent knows the API's base URL (`D2RMM_API_BASE`) and no site URL.

## User stories

- As a player I open the agent and see, at a glance, whether it is paired, connected and what it needs from me, and one
  button that takes me to the site for the next step.
- As a new player I read what the agent reads and never does, and agree, before it captures anything.
- As a player in a ready check I press the accept hotkey in the game, as before; the window only points me to the site.
- As the maintainer testing a preview or staging installer I see what the agent reads (screen, capture mode, readings)
  in the window; as a production user I never see, and the program never contains, that panel.

## Requirements

- **AGW-01** — The window SHALL be one fixed **320 × 440** (logical pixels), not resizable. Its content SHALL be the
  mascot in the middle, one status line, one line of text, one primary link out to the site, and a footer with
  Settings, Terms and the version. Where the canvas and a requirement disagree, the requirement wins.
- **AGW-02** — The window SHALL show exactly one of **six states**, chosen by one pure function of the agent's view and
  the consent: (1) pair this PC, (2) connected, (3) ready check, (4) joining, (5) presence confirmed, (6) needs
  attention. When several apply, the first of this order wins: needs attention, ready check, presence confirmed,
  joining, connected, pair this PC. The function SHALL hold the only rule; the components SHALL draw what they are given.
- **AGW-03** — WHILE the agent is not paired, the window SHALL show state 1: "Not paired", the pairing code in two
  groups of three digits with the minutes left, and a link "Pair on the site". WHILE the pairing is `requesting` the code
  line SHALL say so; WHILE it is `paused` or `rateLimited` the window SHALL offer "Get a new code" (the existing
  `get_new_code` command). The code SHALL be the only thing the window shows by itself that the player must act on.
- **AGW-04** — WHILE the agent is paired, connected, holds no room and no ready check is open, the window SHALL show
  state 2: "Connected", one line saying the agent watches for the game, and the link "Open rooms".
- **AGW-05** — WHILE a ready check is open (`readyCheckOpen`), the window SHALL show state 3: "Party found", the line
  "Answer on the site, or press {{hotkey}} in the game", with the hotkey the view carries, and the link "Answer now"
  that opens the site's ready check. The window SHALL NOT show a countdown or an Accept button (the site is where the
  player answers; the view carries no seconds and none is added).
- **AGW-06** — WHILE the agent holds a room whose presence is not confirmed, the window SHALL show state 4: "Looking for
  you", the game name in the display type, a line "Join this game and open the Party panel", the reveal hint when the
  view says `needsReveal`, the "another game" line when it says `elsewhere`, and the link "Open your room". The game
  name SHALL be the one the view already carries; no other name is shown.
- **AGW-07** — WHILE the held room's presence is confirmed (`confirmed`), the window SHALL show state 5: "Presence
  confirmed", the game name, "You are in. Nothing else to do here.", and the link "Open your room".
- **AGW-08** — The window SHALL show state 6 (needs attention) when any of these holds, each with its line and its
  action: the server is unreachable (`connectivity: unreachable`, "Offline", link "Get help"); an update is required or
  failed (`update`); the OS refused the hotkey (`hotkeyUnavailable`, with its reason as today); the pairing could not be
  saved or the server was unreachable (`saveFailed`, `unreachable`); the game runs and no capture method gave a frame
  (`capture.reason: nothing`). The mascot SHALL be dimmed and the status SHALL NOT rely on colour alone (NFR-13).
- **AGW-09** — WHILE the player has not consented, the window SHALL show the **capture terms** as the first screen, before
  any of the six states: what the agent reads from the game window, what it never does, the button "I agree" and a link
  "Read the full capture terms". "I agree" SHALL store the consent through the existing `set_consent` command. The full
  text SHALL be a second screen of the same window, with a back control, reachable before consent is given. The agent
  SHALL capture and read nothing until consent is stored (CHR-01 stays as it is). Withdrawing is AGW-12.
- **AGW-10** — The footer SHALL show Settings and Terms as links that open the site, and the agent's version. Every link
  of the window SHALL open the system browser through **one** Rust command that takes a **target name** from a closed
  list (pair, rooms, ready check, room, settings, terms, help) and builds the URL itself from the build channel's site base (`channels.json`, a committed constant per channel) and a fixed path; the window SHALL never pass a URL, and navigation inside the window SHALL stay limited to the
  bundled app (AGS-04). The target table SHALL map a name to a path; a target whose route the site does not have yet SHALL open the site's home. Opening a link SHALL be the player's click in the window, never something the server or the window's own state triggers (rule 5); the ready-check state shows a link, it does not open the browser by itself. An unknown name SHALL open nothing.
- **AGW-11** — The agent SHALL have a **tray icon with a menu**: "Open window", "Agent options…" (AGW-12) and "Quit".
  Closing the window SHALL hide it to the tray and keep the agent running (presence and the hotkey depend on it);
  "Quit" ends the agent. Left-click on the icon SHALL show the window. The menu's items and their order SHALL come from
  one pure function, unit-tested.
- **AGW-12** — "Agent options…" SHALL show a local screen of the same window ("On this PC") with three rows that are this PC's and that the site cannot hold without commanding the agent (rule 5), so account settings (the profile) open on the site and these three stay local: **Capture terms** (the state, a link to
  the full text, and "Withdraw consent" or "Allow capture"), **Accept hotkey** (the field of today's `HotkeysView`
  with its refusal codes, AST-01) and **Send diagnostics** (the switch and the notice of what the tier carries). The
  "send diagnostics" choice of ADR 037 SHALL be unchanged in default (on), persistence, scope (OBT-15, OBT-17) and
  notice (OBT-14), and stays reachable from the tray menu in two steps. A back control SHALL return to the state.
- **AGW-13** — In **preview and staging builds** the window SHALL contain a **diagnostics panel**, open by default, with
  what the agent reads: the recognised screen, the capture method and read rate, the frame and window size, whether the
  frame is blank, the remote-config version, the last hotkey press, the post status and the rejected slots as codes. It
  SHALL show counts and codes only, never a name, a text read from the game or a pixel (NFR-04), exactly the data of
  today's `DiagnosticsView`. It SHALL scroll inside its own box so the 320 × 440 window never grows or scrolls.
- **AGW-14** — The panel SHALL be **absent from the production build**: not hidden, not off by a setting, not compiled
  into the window bundle, and not sent to the window by the app, whose diagnostics data path is compiled out of the production binary (a Cargo feature, `design.md`). The channel SHALL come from `D2RMM_CHANNEL`, the one
  switch the delivery platform already sets (ADR 033), read at build time by the window's bundler and by the app
  crate; a build without it is production; an unknown value fails the build. No runtime setting, query string,
  storage key or keyboard shortcut SHALL show it. A source-rule test SHALL build the window for each channel and prove
  the production output holds none of the panel's code or strings, and the preview and staging outputs do.
- **AGW-15** — Every string of the window SHALL exist in English and pt-BR in the locale files and be read through
  `translate` (NFR-12, AGENTS.md rule 9). No string SHALL be hard-coded in a component. The panel's strings SHALL live
  in their own locale files, loaded only by the panel module, so the production bundle holds none (AGW-14).
- **AGW-16** — The window SHALL be built from `@d2rmm/design-system` tokens and components only (ADR 041): no raw colour,
  no font name, no inline style with a value (the token checker), every text and mark pair AA (NFR-13), every control
  reachable and operable by keyboard with a visible focus, and each state's story and component test SHALL pass in both
  languages. A component the system lacks SHALL be proposed to `packages/design-system` with stories, not drawn in the
  window.
- **AGW-17** — This feature SHALL NOT change what the agent reads, captures, sends or accepts (AGENTS.md rule 5, ADR
  010): no non-test line of a module in `scripts/agent/reading-modules.json`, no new route, observation kind or
  contract (`packages/contracts` is untouched), no new input to the game, no command from the server. Proof: an empty
  `git diff origin/phase/F3` over the reading modules and `packages/contracts`, `cargo deny` on the agent, and the
  unchanged observation scenarios.
- **AGW-18** — The accept hotkey (FR-12) SHALL keep working in the game with the window shown, hidden to the tray or
  never opened. Its registration (`global-hotkey`, `apply_hotkey_change`) SHALL NOT change, and
  `tauri-plugin-global-shortcut` stays banned (`deny.toml`).

## Out of scope

- The ready check's Accept and Decline on the agent (the site answers it), a countdown in the window, an in-window
  settings page, the language switcher and the unpair button (the site's profile holds re-pairing, FR-05).
- What the agent reads, the reading modules, the remote config, any contract, any new observation, telemetry tiers or
  their export (ADR 037 is untouched).
- A custom title bar (the canvas draws one; see Decisions), the site's pages that the links open (other F3 features),
  the signed installer and updater (F6).

## Sources

| ID     | Source                                                                                                       |
| ------ | ------------------------------------------------------------------------------------------------------------ |
| AGW-01 | Brief exit criterion "The desktop agent's window follows artboard 08b"; artboard 08b; NFR-12                 |
| AGW-02 | Brief (six states); `AgentView` (`shared/labels.ts`); lessons "a diagnostic line must reflect state changes" |
| AGW-03 | FR-03 (pairing), FR-05; artboard 08b state 1; agent-skeleton AGS-05, AGS-07                                  |
| AGW-04 | FR-05; artboard 08b state 2; agent-skeleton AGS-11                                                           |
| AGW-05 | FR-12; artboard 08b state 3; ready-check RDY-07; brief "the ready check opens on the site"                   |
| AGW-06 | FR-03, FR-16; artboard 08b state 4; agent-room-lifecycle ARL-08, agent-game-name AGN-04                      |
| AGW-07 | FR-16; artboard 08b state 5; agent-room-lifecycle ARL-03                                                     |
| AGW-08 | FR-05; artboard 08b state 6; AGS-14, AGS-26, AGS-27, AST-08, CAP-02                                          |
| AGW-09 | NFR-05; ADR 010; artboard 08 screen 1; brief input 8; characters CHR-01, CHR-02                              |
| AGW-10 | Brief ("open on the site"); artboards 08b, 08; AGS-04; `config.rs`                                           |
| AGW-11 | Brief ("stays reachable from the tray menu"); decision of 2026-11-28; `.specs/phases/F3/decisions.md`        |
| AGW-12 | ADR 037; OBT-14…17; AST-01; CHR-02; NFR-05; brief                                                            |
| AGW-13 | Brief exit criterion (diagnostics by build channel); maintainer's sentence of 2026-11-28; NFR-04             |
| AGW-14 | Same; ADR 033 (channels); ADR 037 (untouched); rule 13 (config from the environment)                         |
| AGW-15 | NFR-12; AGENTS.md rule 9                                                                                     |
| AGW-16 | NFR-13; ADR 041; `scripts/design/check-tokens.mjs`                                                           |
| AGW-17 | AGENTS.md rules 5 and 14; ADR 010; ADR 020 (contracts first)                                                 |
| AGW-18 | FR-12; ADR 010; `deny.toml`; ready-check RDY-07                                                              |

## Requirement Traceability

| Requirement ID | Story                | Proof                                                                                                                                              |
| -------------- | -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| AGW-01         | Fixed window         | Rust test on `tauri.conf.json` (320 × 440, not resizable) + component test of the layout + story of each state                                     |
| AGW-02         | One state            | Vitest unit tests of `windowState` over a table of views and consents, including the priority order                                                |
| AGW-03         | Pair this PC         | Component test (code groups, minutes, new-code command) + story; agent-skeleton's pairing tests stay green                                         |
| AGW-04         | Connected            | Component test + story                                                                                                                             |
| AGW-05         | Ready check          | Component test (hotkey from the view, no countdown, no Accept) + story                                                                             |
| AGW-06         | Joining              | Component test (name, reveal hint, elsewhere) + story                                                                                              |
| AGW-07         | Confirmed            | Component test + story + acceptance `@AGW-17` (presence confirmed as before)                                                                       |
| AGW-08         | Needs attention      | Component tests, one per cause, with the colour-free check + story                                                                                 |
| AGW-09         | First-run terms      | Component test (terms before anything, `set_consent` on agree, full text and back) + story; CHR-01 acceptance unchanged                            |
| AGW-10         | Links out            | Rust unit tests of the target table and URL builder + component test (the window sends a name, never a URL) + `agent-source-rules` navigation rule |
| AGW-11         | Tray                 | Rust unit tests of the menu model + the Windows build's `--self-check` (starts with the tray code compiled)                                        |
| AGW-12         | Options on this PC   | Component tests (withdraw, hotkey refusal codes, diagnostics switch and notice, en and pt-BR); OBT-14…17 tests migrated one-to-one                 |
| AGW-13         | Diagnostics panel    | Component test of the panel from the same fixtures as today's `DiagnosticsView` tests + story (preview build)                                      |
| AGW-14         | Not in production    | Source-rule test that builds the window per channel and scans the output, with a fixture a leaking build must fail; Rust test of the view filter   |
| AGW-15         | English and pt-BR    | `locales.test.ts` (same keys, no empty value, panel files separate) + a source rule against literal text in the window's components                |
| AGW-16         | Design system        | `check-tokens.mjs` over the window, contrast and keyboard component tests, stories with the a11y addon in the design system's Storybook CI         |
| AGW-17         | Shows, not reads     | Empty `git diff origin/phase/F3` over the reading modules and `packages/contracts` + `cargo deny --locked check` + unchanged agent suites          |
| AGW-18         | Hotkey keeps working | Acceptance `@AGW-18` (the existing hotkey scenario) + the unchanged `app.rs` hotkey tests + a source rule that the registration code is untouched  |

## Decisions (conservative defaults; the maintainer should see these)

Each is also a row in `.specs/phases/F3/decisions.md → To confirm` once the feature merges.

1. **The three screens the brief left for this feature** are drawn from tokens and components, minimal:
   - **Diagnostics panel** (AGW-13): a `Panel` titled "Diagnostics" under the status line, open by default, collapsible
     with a button (`aria-expanded`). Inside, a definition list of label and value pairs (screen as a `Tag`, capture
     method and read rate as text, a `StatusDot` with text for blank frame and post status), at most 140 px high and
     scrolling in its own box. While it is open the mascot shrinks from 160 to 96 px. States: no game (only the
     config version and last hotkey press), reading (all rows), no frame (the CAP-02 reason).
   - **Tray menu** (AGW-11): the Windows system menu with "Open window", "Agent options…", a separator and "Quit". The
     tooltip is the product name of the channel (`channels.json`), so three installers are told apart. No custom drawn
     menu.
   - **Capture-terms full text** (AGW-09): the same 320 × 440 window, a back button and "Capture terms" as title, then
     the text in a `Panel` that scrolls in its own box, in two lists ("It reads, from the game window" and "It never")
     and the paragraphs the site's terms hold about storage (prints never stored beyond 30 days, NFR-04) and the
     consent being revocable, ending with "I agree" or, once agreed, "Withdraw consent". The words come from the
     artboard-08 text and `docs/product/prd.md` NFR-04/NFR-05; no new legal claim is written here.
2. **A "local options" screen exists, reached from the tray** (AGW-12). The brief says settings open on the site, but
   the hotkey (AST-01), the consent withdrawal (CHR-02) and the "send diagnostics" choice (OBT-14…17) are this PC's:
   the site cannot change them without the server commanding the agent, which rule 5 forbids. Reversal: move them to
   the site's profile and add a local-config route (a contract change, not in this feature).
3. **The ready check has no countdown and no Accept in the window** (AGW-05). The canvas shows "PARTY FOUND · 42 S";
   `AgentView` carries no seconds, and adding one is a core change for a number the site already shows. The
   requirement wins. Reversal: add `readyCheckSecondsLeft` to the view.
4. **Native window frame, no custom title bar.** The canvas draws Minimize and "Close to tray" buttons. A custom bar
   needs window-drag and window-control permissions in `capabilities/` that the window does not have. The native frame
   minimises; closing it hides to the tray (AGW-11). Reversal: add the permissions and a `TitleBar`.
5. **The site's address is a committed constant per channel, not a variable.** `channels.json` (the one table of
   ADR 033, read by `channel.rs` and `scripts/delivery/agent-channel.mjs`) gains `siteBase`: production
   `https://d2rmatchmaking.pages.dev`, staging `https://staging.d2rmatchmaking.pages.dev`, preview
   `https://phase-preview.d2rmatchmaking.pages.dev` (the fixed phase alias, DLP-08). Those three are already written in
   `delivery.md`, `render.yaml` and the OAuth redirect list. No workflow, variable or contract changes. Cost: a preview
   installer opens the phase preview site, not the site of its own pull request; and a custom domain for production is
   a one-line change. (Found by looking at what the pairing answer, the remote config and the delivery scripts carry:
   none carries the origin, and a contract change is not available.)
   **Routes today.** The site is one page at `/` (and `/code-signing`); `rooms`, `ready check`, `room`, `settings`,
   `pair` and `terms` have no route yet, so every target opens `/` until the owning feature merges and completes the
   table: `room-list-screen` (rooms), the ready-check screen (ready check), `room-screens` (room), `profile` (settings,
   pair). No terms or help page is invented here; `terms` and `help` open `/`.
6. **A new Rust dependency to open the browser**: `tauri-plugin-opener`, called from Rust only with the closed target
   list. The plugin's own JS permissions stay ungranted; the window is granted only the app's `allow-open-site`
   command, which takes a name. No `ShellExecuteW` (new `unsafe`). The task that adds it runs
   `cargo deny --manifest-path apps/agent/src-tauri/Cargo.toml --locked check`, and a test proves an unknown name opens
   nothing.
7. **The tray needs the `tray-icon` feature of the `tauri` crate** (one feature of a crate already used, no new crate).
8. **Where the channel is read**: `D2RMM_CHANNEL`, unset means production. The window's bundler reads it from the
   environment of `pnpm --filter @d2rmm/agent build`, so `stage-build.yml` and `release-agent.yml` pass it to that step
   (production passes nothing). `ci.yml`, `nightly.yml` and `ocr-real.yml` are frozen and untouched: with the variable
   unset their window builds are production-shaped, the safe default. Local `vite build` and `vite dev` with no
   variable are production: a developer who wants the panel sets `D2RMM_CHANNEL=preview`. The Rust side has its own
   switch, a Cargo feature (`design.md`), so the production binary has no diagnostics data path either.
9. **Stories live beside the components** in `apps/agent/src/window/` and need Storybook to find them: one extra glob
   in `packages/design-system/.storybook/main.ts` and `storybook` + `@storybook/react-vite` as devDependencies of the
   agent at the design system's version. The design-system part 2 worker holds that file, so this feature adds the
   stories and a Vitest state gallery first, and the orchestrator coordinates the glob.
10. **`needs attention` outranks everything** except the terms, so a player in a ready check who is offline sees
    "Offline" rather than "Party found" (the ready check cannot be answered without the server). Reversal: change the
    order in `windowState`.
11. **The window's old tests are migrated, not dropped.** Each assertion of `App.test.tsx`, `views.test.tsx`,
    `ConsentView.test.tsx` and `TelemetryView.test.tsx` that pins a behaviour that survives (consent store, hotkey
    refusal codes, switch default and failure lines, diagnostics lines) is rewritten against the new component and
    kept; only an assertion about a layout that no longer exists (a heading, a list order) goes, and the PR lists each
    one with the reason (AGENTS.md rule 3).
