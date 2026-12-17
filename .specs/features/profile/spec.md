# Profile — Specification

**Phase**: F3 (covered by the brief's approval, ADR 029) · **Size**: Medium · **Security review**: yes (a new account
write route, the pairing control and the revoke control) · **Design**: none (no new aggregate, one account field, one
route; the screen is artboard 07)

## Problem

A player's account today has no page of its own. The characters the agent read, the form that declares ladder and era,
the agent's presence and the pairing steps are panels stacked on the signed-in page, and the page is about to become the
room list (`room-list`). The player's region, new in `room-list` (D-02), has no control. The language follows the
browser and cannot be changed. The accept hotkey is shown only inside the ready check. Artboard 07 of the design canvas
gathers all of it in one **Profile** screen: the account, the desktop agent, the characters, and the preferences.

## Goals

- One Profile screen at `/profile`, built from the design system's tokens and components, that holds what FR-02, FR-04
  and FR-05 give the player: the characters the agent read, ladder and era declared once per character, the agent's
  presence, revoking an agent and pairing another PC in place of the current one.
- A character without ladder and era is visibly blocked from every room and queue, with the reason on the card.
- The player's region, the language and the accept hotkey have a place in Preferences. Only region and language change
  something on the site; the hotkey is shown, because it lives on the PC (rule 5).
- Every string in English and pt-BR, operable by keyboard, AA contrast, no sideways scroll at 390 px (NFR-12, NFR-13).

## Out of scope

| What                                                                                | Where it goes                                                                        |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| The "report sightings" switch                                                       | F4 (`sighting-consent`); `profile` leaves its place in Preferences                   |
| The rating per difficulty drawn on a ready character's card in artboard 07          | F5 (Ranking); the card carries no number and no "Unranked" text                      |
| Changing the accept hotkey, the capture terms or the agent's language from the site | The agent's own "Agent options" screen (AGW-12); the server sends data only (rule 5) |
| Deleting a character, renaming a character, several accounts or merging accounts    | Not asked                                                                            |
| The sign-in and sign-out flow itself                                                | `identity-bnet`, unchanged                                                           |
| The room list, the join rule and the queue rule (`undeclared-character`)            | `room-list` and `queues`; the profile only shows their reason                        |
| A public profile page of another player                                             | Not in the PRD                                                                       |

## Requirements

### The screen

- **PRF-01** — WHEN a signed-in player opens `/profile` THEN the site SHALL show the Profile screen with four sections in
  this order: the account (Battle.net name and tag, "Signed in with Battle.net", Sign out), the desktop agent, the
  characters and Preferences; the header's profile chip SHALL lead to it. WHEN a visitor who is not signed in opens
  `/profile` THEN the site SHALL show the landing page (SHM-01) and no account data.

### Characters (FR-02)

- **PRF-02** — The characters section SHALL list, for each character the agent read, its name, class, level, softcore or
  hardcore, the difficulties unlocked and its state: "Ready to queue" when ladder and era are declared, "Declare ladder
  and era to queue with this character" when not. WHEN the agent registers or updates a character THEN the list SHALL
  show it within 2 seconds without a reload (NFR-01, CHR-12). WITH no character the section SHALL say "Enter a game
  with it once. The agent sees it and it shows up here." and SHALL NOT offer to add one by hand.
- **PRF-03** — WHEN a player declares ladder (ladder or non-ladder) and era (classic, expansion, Reign of the Warlock)
  for one character THEN the site SHALL store both once for that character through `PATCH /v1/me/characters/:id`
  (the route of CHR-15, unchanged), show the character as ready, and keep the declaration when the agent reads the
  character again (CHR-09). A declared character SHALL show its ladder and era and SHALL offer no way to change the
  ladder [maintainer, 2026-11-29: the PRD says "uma vez por personagem" and wins over the canvas's Edit]. The era alone can change
  afterwards, through the "Change" control of `era-change` (ERC-07) [maintainer, 2026-12-01: "Pode", the text and the scenario of
  PRF-03 hold for the ladder only]. The groups SHALL be native radio buttons usable by keyboard, and "Save" SHALL stay
  off until both are chosen.
- **PRF-04** — WHILE a character has no ladder or no era declared, the site SHALL NOT let the player queue with it
  (quick match, QUE-15 reason `undeclared`), and the card SHALL say why in words, not colour alone. The API stays the
  authority (QUE-03); the site only shows the reason before the request.
- **PRF-05** — WHILE a character has no ladder or no era declared, the site SHALL NOT let the player join or create a
  room with it, and the room list's fit reason `undeclared-character` (room-list D-04) SHALL read the same words as the
  card's. WHEN the player declares the character THEN the room list and the queue SHALL accept it without a reload.
  _Waits for `room-list` (PR #225)._

### The agent (FR-04, FR-05)

- **PRF-06** — The desktop agent section SHALL show one of: no agent paired (with the pairing steps of SHM-08), paired
  and offline, online with the game closed, online with the game open and the screen the agent reports (character
  selection, game, in a game), and "Last seen" with the time of the last heartbeat. The text SHALL say the agent is
  read-only. A change of state SHALL reach the open page within 2 seconds (NFR-01).
- **PRF-07** — WHEN the player revokes their agent THEN the site SHALL ask for a confirmation that names the consequence
  ("This PC stops confirming your presence"), call `DELETE /v1/agents/:id` (FR-04) and show "no agent paired"; the old
  token SHALL be refused from then on (AGT-02). Cancelling SHALL change nothing. The confirmation SHALL be a dialog that
  keeps focus inside, closes with Escape and returns focus to the control that opened it.
- **PRF-08** — WHEN the player asks to pair another PC while an agent is paired THEN the site SHALL show the code field
  of the pairing steps with a note that the new PC takes the place of the current one; WHEN the code is accepted THEN
  the API SHALL revoke the current agent in the same transaction (AD-037, the behaviour of `pair-agent.ts`, unchanged)
  and the section SHALL show the new agent. A refused code (wrong, expired, rate limited) SHALL leave the current agent
  paired and say why in the words of the pairing steps (AWS-06).

### Preferences

- **PRF-09** — The Preferences section SHALL offer the site language, English or Portuguese (Brazil), as a native
  select or two radio buttons. WHEN the player chooses one THEN every string on the site SHALL change at once without a
  reload, and the choice SHALL be kept in this browser (`localStorage`, wrapped in try/catch) and win over the browser's
  preferred language on the next visit. The agent window follows the Windows display language (AGS-31); the section
  SHALL say so in one line and SHALL NOT claim to change the agent.
- **PRF-10** — The Preferences section SHALL say in words that the accept hotkey is set in the agent (Agent options, from the tray menu) and that the default is `Ctrl+Shift+A` [maintainer, 2026-11-29]. It SHALL NOT present the default as the player's current key. The site SHALL NOT
  offer a field that changes it and SHALL NOT send the agent a command (rule 5).
- **PRF-11** — The Preferences section SHALL offer the player's region (Americas, Europe, Asia). WHEN the player
  chooses one THEN the site SHALL call `PUT /v1/me/region`, the API SHALL store it on the account
  (`identity.accounts.region`, added by `room-list`) and answer 204, and `GET /v1/me` SHALL answer the new region.
  The room list and quick match SHALL use it from the next read. IF the region is not one of the three, THEN the API
  SHALL answer 400 and change nothing; IF the request has no session or comes from another origin THEN it SHALL answer
  401 or 403. A ticket and a room the player already holds SHALL keep their own region. _Waits for `room-list`
  (PR #225)._
- **PRF-12** — The Preferences section SHALL be a list of rows, each a label, a short help line and a control, so that
  F4 adds the sightings switch as one more row. The section SHALL draw no placeholder, disabled control or "coming
  soon" text for it.

### Quality

- **PRF-13** — Every string of the screen SHALL exist in English and pt-BR in the site's translation files, with no
  empty value and the same keys in both (NFR-12, rule 9). No string SHALL be typed in capitals in the source; the design
  system's display type does the capitals.
- **PRF-14** — The screen SHALL be built from `@d2rmm/design-system` tokens and components only (ADR 041; no raw colour,
  size or font), every control SHALL be reachable and operable by keyboard in reading order with a visible focus ring,
  every text and mark pair SHALL pass AA, no state SHALL rely on colour alone, and at 390 px wide the screen SHALL not
  scroll sideways (NFR-13, brief). A component the design system lacks is reported, not drawn.
  _Note (scenario @PRF-14, 2026-11-29)_: the focus-order scenario names Sign out, the agent's controls, the declaration, the
  language and the region. It no longer names "the hotkey help", which an earlier draft listed: the hotkey is text, not a
  control (PRF-10 and the maintainer's decision), so no keyboard stop can reach it. For the maintainer's record.
- **PRF-15** — The region route and the page's reads SHALL have spans with bounded attributes (the region, never a
  character name, an account id or a pairing code), and the character names SHALL stay out of logs and spans (CHR-13,
  rule 10).
- **PRF-16** — `openapi.json` SHALL list `PUT /v1/me/region` and `MeResponse` SHALL carry `region`; `pnpm
contracts:openapi` SHALL leave no drift (rule 2, ADR 020). _Waits for `room-list` (PR #225), which owns
  `packages/contracts` until it merges._

## Sources

| ID     | Source                                                                                                                       |
| ------ | ---------------------------------------------------------------------------------------------------------------------------- |
| PRF-01 | Brief exit criterion "Profile"; artboard 07; FR-02; direction-2026-11 (screens table, 07)                                    |
| PRF-02 | FR-02; CHR-11, CHR-12; artboard 07 ("Your characters", "Another character?")                                                 |
| PRF-03 | FR-02 ("uma vez por personagem"); CHR-15, CHR-09; artboard 07 (chips, Save); direction decision 5                            |
| PRF-04 | FR-02 ("sem a declaração o personagem não entra em sala nem em fila"); QUE-03, QUE-15; brief exit criterion                  |
| PRF-05 | FR-02; FR-26; `room-list` D-04 (`undeclared-character`)                                                                      |
| PRF-06 | FR-05; CHR-05, AWS-06, SHL-02; artboard 07 ("Desktop agent")                                                                 |
| PRF-07 | FR-04; AGT-02; IDB-08; artboard 07                                                                                           |
| PRF-08 | FR-04, FR-05; brief ("pairing a new PC in place of the current one"); AD-037; AWS-10; artboard 07 ("Pair another PC")        |
| PRF-09 | NFR-12; AD-040; AGS-31; artboard 07 ("Language: Site and agent")                                                             |
| PRF-10 | FR-12; rule 5; AGW-12, AGW-18; artboard 07 ("Accept a match without leaving the game")                                       |
| PRF-11 | FR-25 ("região do jogador"); FR-08; `room-list` D-02 and the `decisions.md` row "The player's region is a new account field" |
| PRF-12 | Brief "Not designed yet" row "The sightings switch on the profile" (F4 leaves its place in Preferences)                      |
| PRF-13 | NFR-12; rule 9; ADR 041                                                                                                      |
| PRF-14 | NFR-13; ADR 041; `docs/engineering/design-system.md`; brief exit criterion "Identity and design system"                      |
| PRF-15 | Rule 10; `docs/engineering/telemetry.md`; CHR-13                                                                             |
| PRF-16 | Rule 2; ADR 020; `room-list` RLS-17                                                                                          |

## Requirement Traceability

| Requirement ID | Story                                         | Proof                                                                                                   |
| -------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| PRF-01         | The player has one page for the account       | acceptance `@PRF-01` (signed in and signed out); component test of the page                             |
| PRF-02         | The player sees the characters the agent read | acceptance `@PRF-02`; CHR-11, CHR-12 scenarios stay green                                               |
| PRF-03         | The player declares ladder and era once       | acceptance `@PRF-03` by keyboard; CHR-09, CHR-15, CHR-16 scenarios stay green                           |
| PRF-04         | An undeclared character cannot queue          | acceptance `@PRF-04`; `entry-reason` unit test; QUE scenario "cannot queue" stays green                 |
| PRF-05         | An undeclared character cannot join a room    | acceptance `@PRF-05` (after #225); unit test of the shared reason text                                  |
| PRF-06         | The player sees the agent's state             | acceptance `@PRF-06`; component test over the table of agent views; SHL-02, CHR-05 scenarios stay green |
| PRF-07         | The player revokes the agent                  | acceptance `@PRF-07`; dialog component test (focus, Escape); IDB-08 scenarios stay green                |
| PRF-08         | The player moves the agent to a new PC        | acceptance `@PRF-08`; AWS-10 and AWS-06 scenarios stay green                                            |
| PRF-09         | The player switches the language              | acceptance `@PRF-09` (English and pt-BR); unit test of the stored choice and its failures               |
| PRF-10         | The player sees the accept hotkey             | acceptance `@PRF-10`; test that the site sends no command to the agent                                  |
| PRF-11         | The player sets the region                    | acceptance `@PRF-11` (after #225); API route unit and integration tests                                 |
| PRF-12         | A row can be added later                      | component test: every row is label, help and control; no placeholder text; no scenario                  |
| PRF-13         | English and Portuguese                        | locale completeness test; a source rule against literal text; acceptance `@PRF-09` reads pt-BR          |
| PRF-14         | Keyboard, contrast, phone                     | acceptance `@PRF-14` (keyboard, 390 px); contrast test over the token pairs; `check-tokens.mjs`         |
| PRF-15         | Telemetry without personal data               | unit tests with an in-memory span exporter; no scenario                                                 |
| PRF-16         | The contract lists the region route           | `pnpm contracts:check` and the OpenAPI route-list integration test; no scenario                         |

## Decisions (conservative defaults)

Marked ★ are the ones the maintainer should confirm; they go to the phase `decisions.md` at the first PR.

- **D-01 The profile is the page `/profile`, found by pathname like `/code-signing`.** The site has no router; the
  existing pages are chosen by `window.location.pathname` in `App.tsx`. The agent's footer "Settings" target
  (`site_links.rs`, `settings`) points to `/profile` once the route exists (AGW-10 says every path is `/` "until the
  owning feature adds its route"). Reversal: one constant.
- **D-02 ★ The language switcher changes the site only and is kept in this browser.** The agent follows the Windows
  display language and the site cannot command it (rule 5); the artboard's "Site and agent" becomes "Site" with one
  line on the agent. Storing it on the account would add a column and a route for a convenience. Reversal: an account
  field later.
- **D-03 [maintainer] The hotkey is described, never shown as the player's key and never set, on the site.** The player
  can change it in the agent's options, so the site would state something false; it says where it is set and the
  default. Reporting the hotkey in the heartbeat is a contract change for a later feature. Reversal: an optional
  `hotkey` in the heartbeat and `AgentView`.
- **D-04 ★ Changing the region does not touch an open ticket or room.** A ticket and a room carry the region they were
  made with (RLS-01); the new region applies to the next list read and the next ticket. No 409 while queued. Reversal:
  refuse the change while a ticket is open.
- **D-05 [maintainer] A declaration is made once and has no edit in F3.** The requirement (FR-02) wins over the canvas's
  Edit button. A wrong declaration is a support case until a later feature decides what a change means for ratings.
- **D-06 Revoking is offered as a text button with a confirmation dialog**, next to "Pair another PC". The artboard draws
  only the second; FR-04 needs the first on the site, and today's site already has it (`revokeAgent`).
- **D-07 The existing character list and pairing components are moved and restyled, not rewritten.** `CharacterList`,
  `PairingSteps` and `PresencePanel` keep their logic and tests (migrated one to one, never dropped); the screen
  composes them from design-system parts. The home page's pairing steps (SHM-08) stay.
- **D-08 No rating, no "Unranked" line.** Ratings belong to Ranking (F5); a card that says "Unranked" would promise a
  number the product does not yet compute.
- **D-09 The region control lists three options** (`americas`, `europe`, `asia`), the contract's `Region`. Their labels
  are Americas, Europe, Asia; the remote configuration's region groupings are not read here.

## Open questions (with the default taken)

1. **Where does the language choice live?** Default: this browser only (D-02).
2. **The hotkey** — settled by the maintainer: described in words, never shown as the player's key (D-03).
3. **May the region change while a ticket is open?** Default: yes, the ticket keeps its own region (D-04).
4. **Edit on a declared character** — settled by the maintainer: none in F3 (D-05).
5. **Is a revoke button wanted on the profile, or is "Pair another PC" the only way?** Default: both (D-06).

## Risks

- `packages/contracts` is held by `room-list` (PR #225). Every task that changes a contract, the API or the identity
  module waits for its merge into `phase/F3`; Batch 1 touches `apps/web` only (and the agent's link table) and uses
  `MeResponse` as it is.
- `App.tsx` is shared with `room-list` and `quick-match`, which also move panels out of it. The profile adds its own
  page file and a pathname branch, and moves no other feature's panel; a merge from `phase/F3` before each push settles
  the rest.
- The ready-check overlay and the pairing steps already have tests; moving them must keep every one of them (rule 3).
