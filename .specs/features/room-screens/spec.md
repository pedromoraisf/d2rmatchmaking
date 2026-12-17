# Room screens — Specification

**Phase**: F3 (covered by the brief's approval, ADR 029) · **Size**: Medium · **Security review**: no (the site only
reads a room it already reads and calls the room actions that exist; no new route is called, no auth, no secret, no
upload; one contract field set is added by a task that waits for `room-list`, see RSC-27).

## Problem

The room a player lands in after a quick-match ready check or a direct join is `RoomPanel`, a F1 panel styled with raw
values and one card for every stage. The approved identity (AD-185, ADR 041) draws it as two screens: artboard 03b, the
room before the game starts (headline, four-step stage, game name with "No password", what to do, the party), and
artboard 05, the run in progress (run number and clock, current game name, the agent's line, the next run's name before
the host starts it, the party, the run history). The canvas leaves four room endings undrawn: **expired, closed, left
and host changed** (brief, "Not designed yet"); this feature draws them from the tokens and components.

The room's behaviour is not changed here: stages, expiry, presence, next run, leave, close and the host handover are
Lobby Room's (FR-14…FR-18, FR-32, `lobby-rooms` LBR-01…LBR-13, `agent-room-lifecycle`). This feature is what the
player sees and how they operate it, plus the one server fact the canvas shows and the contract does not carry yet:
the next run's name ahead of time (FR-18, revised by AD-182: "the next run's name is visible before").

## Out of scope

- Any change to the room's lifecycle, expiry, presence rules or the agent's reading (Lobby Room, Agents).
- The room list, quick match, the ready check and the create-room form (`room-list`, `quick-match`, `open-rooms`); this
  feature starts at the room the player is already in.
- A manual presence confirmation or a "mark as in game" control: there is none, ever (Design Doc, LBR-12).
- Ranking, score reports, ELO and PvP disputes (F5); the spotted rooms' detail view (F4).
- Free text, chat or names of other players in a room (LBR-13 keeps names out; moderation is F6).
- A light theme, a new brand asset, any game art: the class marks are two-letter text codes, as in the canvas.
- Editing `packages/contracts` outside RSC-27's task, which waits for PR #225 (`room-list`) to merge (AD-035).

## Requirements

The **room screen** is the room while it forms, waits for the host and has its game created (artboard 03b). The
**in-game screen** is the run in progress (artboard 05). Both are built from `@d2rmm/design-system` and the
translation files only.

### Room screen (artboard 03b)

- **RSC-01** — WHILE the room is `formed`, `awaiting_host` or `created` on run 1, THE SITE SHALL show the room screen:
  a headline that depends on the stage and the viewer's role (host: create the game, game created and party joining;
  member: waiting for the host, you are in and join the game), the room's activity and difficulty, and the actions
  Leave room (everyone) and Close room (host only).
- **RSC-02** — The room screen SHALL show the stage as four steps (Formed, Awaiting host, Created, Active) with the
  reached steps, the current step and the steps to come told apart by more than colour, the current one exposed with
  `aria-current="step"`; `closed` and `expired` are not steps (FR-15).
- **RSC-03** — The room screen SHALL show the game name for the current run in a framed card with the label "No
  password" and a button that copies it; WHEN the copy works THEN a status says the name was copied; WHEN the browser
  refuses it THEN the name is selected and an alert tells the player to press Ctrl+C (the F1 behaviour kept).
- **RSC-04** — The room screen SHALL show three numbered steps for the host (create a public game with this exact name
  and no password; open the Party panel so the agent can read the name; the 3-minute expiry rule) and three for a
  member (join the game with this exact name; open the Party panel; this screen updates by itself when the agent sees
  you), chosen by the viewer's role (FR-14, FR-16, FR-17).
- **RSC-05** — The room screen SHALL show the party as one tile per member in join order: a two-letter class code, the
  class, the level, a Host mark and a You mark where they apply, and the member's presence, and above the tiles the
  count of members confirmed in game against the members of the room. A member whose character is unknown shows "Character
  not shown" (LBR-13: no names).
- **RSC-06** — A member's presence SHALL be exactly one of: Waiting (the stage or the member's agent has not yet
  confirmed), In game (the member's agent confirmed them for this run), In another game (the agent saw them in another
  game, ARL-11). THE SITE SHALL show no control that confirms or changes anyone's presence, and SHALL say that each
  player's own desktop agent confirms it (FR-16, LBR-12).
- **RSC-07** — WHILE the room is `formed` or `awaiting_host` THE SITE SHALL show the time left before it expires,
  counted from the server's `expiresAt` and `serverNow` and not from the player's own clock, as minutes and seconds; WHEN
  it reaches zero THEN the screen SHALL wait for the server's `expired` and SHALL NOT draw the expired state itself
  (FR-17, INV-07).
- **RSC-08** — WHEN the host asks to close the room THEN a modal dialog SHALL ask them to confirm before the room closes
  (it releases everyone), and leaving SHALL need no confirmation; both actions keep their F1 traced action names
  (`web.action.close-room`, `web.action.leave-room`) and WHEN the server refuses one THEN an alert says it did not go
  through and the screen stays as it was.

### In-game screen (artboard 05)

- **RSC-09** — WHEN the room is `active`, or the run is 2 or more and the room is `awaiting_host` or `created` for it,
  THE SITE SHALL show the in-game screen in place of the room screen; the choice is one pure function of stage and run,
  and the player is never shown both (the canvas's "fresh run" state is the second case).
- **RSC-10** — The in-game screen SHALL show the run number, a clock of the time since the run opened as minutes and
  seconds, driven by the server's times (`serverNow` and the run's `openedAt`, RSC-27) and not by the time the player
  opened the page, so a reload shows the same figure; the clock stops at the room's end (FR-18).
- **RSC-11** — The in-game screen SHALL show the current game name with the copy button of RSC-03, "No password", and
  one line from the viewer's own agent: "Confirmed by your agent" when it confirmed the viewer for this run, "Waiting
  for your agent to see the new game" otherwise; it SHALL name no time in the line (the contract has none).
- **RSC-12** — The in-game screen SHALL show the party tiles of RSC-05 and RSC-06, with the line that a free slot opens
  in the room list when someone leaves (FR-14, FR-26).
- **RSC-13** — The in-game screen SHALL show the **next run's name** before the host starts it, taken from the server's
  reserved name (RSC-27), the host's button "Start next run", and for a member the same name with the line that the host
  starts it; WHILE no next name is reserved yet THE SITE SHALL show the card without a name and with the button
  disabled, never a name the site made up (FR-18).
- **RSC-14** — WHEN the host starts the next run THEN the in-game screen of every member SHALL show the new run number,
  the new game name, a reset clock and the agent line of RSC-11 in "waiting"; and every member, including the host,
  SHALL be told by a status message that run N was opened with its name (FR-18, "o grupo é avisado"; LBR-06).
- **RSC-15** — The in-game screen SHALL show the run history, oldest first: run number, game name and the run's
  duration as minutes and seconds, the current run marked "now" with the time it has run; and the age of the room
  (RSC-27); the history stays visible in every ended state of the room (FR-18).

### Endings the canvas does not draw

- **RSC-16** — WHEN the room is `expired` THEN the screen SHALL say that the game was not created within 3 minutes, that
  everyone was released and can queue or join again, and show the run history; its one primary action is "Back to open
  rooms" (FR-17).
- **RSC-17** — WHEN the room is `closed` THEN the screen SHALL say that the host closed the room and that everyone was
  released, show the run history, and offer "Back to open rooms" (FR-15).
- **RSC-18** — WHEN the viewer leaves the room, or the server removes them from it while it stays open (LBR-07, LBR-08),
  THEN the screen SHALL say "You are no longer in this room", that their slot reopens on the room list while it has
  room (FR-14), and offer "Back to open rooms"; WHEN the viewer pressed Leave room THEN it SHALL say they left, and
  otherwise that the server removed them, without naming a cause the contract does not carry (conservative default).
- **RSC-19** — WHEN the host role passes to another member (LBR-07, FR-32) THEN every remaining member's screen SHALL
  show a status message that the room has a new host, SHALL say "You are the host" to the new host and show them the
  host steps, Close room and Start next run, and SHALL remove those from the previous host's view; the message names the
  class and level, not the player (LBR-13).
- **RSC-20** — An ended room (expired, closed or left) SHALL be put away by the player with one button and stay put
  away after a reload (`dismissed-rooms`, ARL-05 kept), and WHILE it is not put away its card SHALL not hide a newer open
  room of the same player; a room that is open is never dismissable.

### Identity, accessibility, language and size

- **RSC-21** — The screens SHALL be built from the design system's tokens and components; a component the screens need
  and the system lacks (the stage stepper, the party tile) SHALL be added to the system with its stories in this feature
  (ADR 041); no raw colour, font name or canvas inline style SHALL be in a file of this feature, and
  `apps/web/src/features/lobby-room/room.css` SHALL be gone (DSY-03).
- **RSC-22** — Every control of both screens SHALL be reachable and operable by keyboard alone in this order: the copy
  button, the host's next run and close buttons, Leave room; the focus ring is the system's; WHEN the screen changes
  (room to in game, to an ended state) THEN the focus SHALL move to the screen's heading, and the changes of stage,
  presence, run and host SHALL be announced in a polite live region, once each (NFR-13).
- **RSC-23** — Every text and mark pair of the new components SHALL pass AA through the design system's contrast manifest,
  and no state is told by colour alone (a word or a shape goes with each presence and each step) (NFR-13).
- **RSC-24** — Every string the screens show SHALL come from the translation files in English and pt-BR with the same
  keys in both, display capitals SHALL be CSS and not typed, and no string SHALL be built from pieces in code (NFR-12,
  rule 9).
- **RSC-25** — At a viewport 390 px wide neither screen SHALL scroll sideways: the party tiles wrap to one column, the run
  history stays inside its own box, and the actions stack (brief, "Identity and design system").
- **RSC-26** — The screens SHALL use no Blizzard logo, font or image and no game art; the class marks are text; WHEN a
  stage, a presence or a run changes THEN the screen SHALL change within the NFR-01 budget the stream already meets and
  SHALL open no new request or stream (`scripts/check-images.mjs` stays green).
- **RSC-27** — The room view the site reads SHALL carry what RSC-10, RSC-13 and RSC-15 show and the server alone knows:
  `nextGameName` (the name run N+1 will have, reserved by the room when run N opens, `null` while none is reserved and
  in an ended room), `openedAt` on the room and on each run in `runs`. The reserved name is the one the room uses when
  the host starts the run (INV-08: `mm{activity}{difficulty}-{n}`, ADR 017). **Waits for `room-list` (PR #225) to
  merge**: the contract and the API's room view are edited by one feature at a time (AD-035).

## Sources

| ID     | Source                                                                                                                                         |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| RSC-01 | PRD FR-18, FR-15; canvas 03b (headline, role, stage prop); `lobby-rooms` LBR-12                                                                |
| RSC-02 | PRD FR-15 (Formed, Aguardando host, Criada, Ativa; Encerrada e Expirada end it); canvas 03b stepper; NFR-13                                    |
| RSC-03 | PRD FR-14 (public game, no password), FR-16; ADR 017; canvas 03b and 05 game name card; F1 `RoomPanel` copy behaviour                          |
| RSC-04 | PRD FR-14, FR-16, FR-17; canvas 03b `hostLines` and `memberLines`; `lobby-rooms` LBR-12                                                        |
| RSC-05 | PRD FR-16, FR-18; canvas 03b and 05 party tiles; `lobby-rooms` LBR-12, LBR-13 (names stay out)                                                 |
| RSC-06 | PRD FR-16; INV-06; Design Doc ("não existe confirmação manual"); `agent-room-lifecycle` ARL-11; LBR-12                                         |
| RSC-07 | PRD FR-17; INV-07; `lobby-rooms` LBR-05; `RoomView.expiresAt` and `serverNow` (LBR-05 comment)                                                 |
| RSC-08 | PRD FR-15 (Closed), FR-32; `lobby-rooms` LBR-07, LBR-09; `docs/engineering/telemetry.md` (traced web actions); AGENTS.md rule 10               |
| RSC-09 | PRD FR-18; brief exit criterion "Room and in-game screens (FR-18)"; canvas 05 (`fresh` state after Start next run)                             |
| RSC-10 | PRD FR-18 (brief: "its clock"); canvas 05 clock; RSC-27                                                                                        |
| RSC-11 | PRD FR-16; canvas 05 `agentLine`; contract has no per-member confirmation time, so no seconds are shown                                        |
| RSC-12 | PRD FR-14, FR-26 (slot reopens on the list); canvas 05 party footer                                                                            |
| RSC-13 | PRD FR-18 as revised by AD-182 ("o nome da próxima run já fica visível antes"); canvas 05 NEXT RUN card; RSC-27                                |
| RSC-14 | PRD FR-18 ("e o grupo é avisado"); `lobby-rooms` LBR-06 (`room.run_opened`); `agent-game-name` AGN-05                                          |
| RSC-15 | PRD FR-18; canvas 05 RUNS list and "room open for"; RSC-27                                                                                     |
| RSC-16 | PRD FR-17, FR-15 (Expirada); INV-07; brief "Not designed yet: room states expired, closed, left, host changed"                                 |
| RSC-17 | PRD FR-15 (Encerrada); `lobby-rooms` LBR-09; same brief row                                                                                    |
| RSC-18 | PRD FR-32, FR-14; INV-12; `lobby-rooms` LBR-07, LBR-08; same brief row                                                                         |
| RSC-19 | PRD FR-32; INV-12; `lobby-rooms` LBR-07 (lowest join order), LBR-13; same brief row                                                            |
| RSC-20 | `agent-room-lifecycle` ARL-05 (the F1 dismissal); INV-04 (an ended room frees the player)                                                      |
| RSC-21 | ADR 041 (3, 4); `docs/engineering/design-system.md` ("a screen never styles around the system"); DSY-03; brief "Identity and design system"    |
| RSC-22 | NFR-13; PRD FR-18; `lobby-rooms` LBR-12 ("usable by keyboard")                                                                                 |
| RSC-23 | NFR-13 (AA contrast); ADR 041 (3); DSY-04                                                                                                      |
| RSC-24 | NFR-12; AGENTS.md rule 9; ADR 041 (7)                                                                                                          |
| RSC-25 | NFR-13; brief exit criterion "Identity and design system" (390 px); DSY-09                                                                     |
| RSC-26 | PRD "no Blizzard logos or assets"; AGENTS.md "Never do"; NFR-01 (`lobby-rooms` LBR-11); ADR 041 (6)                                            |
| RSC-27 | PRD FR-18 (AD-182); ADR 017, INV-08; AD-035 (contracts edited by one feature at a time); rule 2 (contracts first); canvas 05 NEXT RUN and RUNS |

## Requirement Traceability

| Requirement ID | Story                       | Proof                                                                                           |
| -------------- | --------------------------- | ----------------------------------------------------------------------------------------------- |
| RSC-01         | Room screen                 | acceptance `@RSC-01` (host and member)                                                          |
| RSC-02         | Stage steps                 | acceptance `@RSC-02`; component test and stories of the stepper                                 |
| RSC-03         | Game name                   | acceptance `@RSC-03`; component test (clipboard refused)                                        |
| RSC-04         | What to do                  | acceptance `@RSC-04`                                                                            |
| RSC-05         | Party                       | acceptance `@RSC-05`; component test and stories of the party tile                              |
| RSC-06         | Presence                    | acceptance `@RSC-06`                                                                            |
| RSC-07         | Expiry countdown            | acceptance `@RSC-07`; unit test of the countdown function at its boundaries                     |
| RSC-08         | Leave and close             | acceptance `@RSC-08`; component test of the dialog flow                                         |
| RSC-09         | Which screen                | unit test of the pure screen choice at every boundary; acceptance `@RSC-09`                     |
| RSC-10         | Run clock                   | unit test of the clock function; acceptance `@RSC-10` (reload keeps the figure)                 |
| RSC-11         | The agent's line            | acceptance `@RSC-11`                                                                            |
| RSC-12         | In-game party               | acceptance `@RSC-12`                                                                            |
| RSC-13         | Next run ahead              | acceptance `@RSC-13`; API unit test of the reserved name (RSC-27)                               |
| RSC-14         | Next run opened             | acceptance `@RSC-14`                                                                            |
| RSC-15         | Run history                 | acceptance `@RSC-15`; unit test of the duration function                                        |
| RSC-16         | Expired                     | acceptance `@RSC-16`                                                                            |
| RSC-17         | Closed                      | acceptance `@RSC-17`                                                                            |
| RSC-18         | Left                        | acceptance `@RSC-18` (left on purpose and removed)                                              |
| RSC-19         | Host changed                | acceptance `@RSC-19`; unit test of the host-change detection                                    |
| RSC-20         | Put away                    | acceptance `@RSC-20`                                                                            |
| RSC-21         | Built on the system         | token checker and legacy list (`pnpm lint`), stories of the new components, dependency-cruiser  |
| RSC-22         | Keyboard and focus          | acceptance `@RSC-22` (`@NFR-13`); story interaction tests                                       |
| RSC-23         | Contrast                    | contrast manifest tests of the new components, run by `pnpm --filter @d2rmm/design-system test` |
| RSC-24         | en and pt-BR                | locale parity test over the screens' keys; acceptance `@RSC-24` in pt-BR                        |
| RSC-25         | 390 px                      | acceptance `@RSC-25` (Playwright viewport check); story snapshots at 390 px                     |
| RSC-26         | No game art, no new request | acceptance `@RSC-26` (no request beyond the stream); `scripts/check-images.mjs`                 |
| RSC-27         | Contract                    | contract tests and the OpenAPI drift check; API unit and integration tests of the reserved name |

## Review proof for the phase exit criteria

- **Room and in-game screens (FR-18)**: the `@FR-18`, `@FR-15` and `@FR-16` scenarios of this file (the brief names
  `@FR-18`, `@FR-15`, `@FR-16`; `@FR-17` and `@FR-32` are added because the endings and the host change are shown here).
- **Identity and design system**: `room.css` leaves the code (RSC-21), the contrast tests (RSC-23), `@NFR-13` scenarios
  (RSC-22, RSC-25), `scripts/check-images.mjs` (RSC-26). The four undrawn endings are listed in the phase `decisions.md`
  with a screenshot in the PR.

## Decisions (conservative defaults)

Marked **[maintainer]** when the review should show them. Nothing here blocks the batch plan.

1. **The in-game screen replaces the room screen from `active`, and from run 2 on** **[maintainer]**. The canvas draws
   both after "Start next run" (artboard 05, `fresh`), while the room is `awaiting_host` for run N+1; showing the room
   screen there would drop the run history the player just had. RSC-09, one pure function.
2. **The next run's name is reserved by the room when run N opens** **[maintainer]**. The sequence is global
   (`deps.sequence.next()`), so the site cannot compute the next name; showing a name the server then does not use would
   break the group's "join this name" step. The server reserves it and the view carries it (RSC-27). A reserved name that
   is never used is a gap in the sequence, which ADR 017 allows ("a sequence number").
3. **The clock counts from the run's opening, not from the game's creation** **[maintainer]**. The room already knows
   when a run opened; the time to create the game (up to 3 minutes) is part of the run. Changing it later is one field.
4. **No "N seconds ago" in the agent line** (RSC-11). The contract has no confirmation time per member and nothing in
   this feature needs one.
5. **No open-slot tiles and no "of 8"**. `RoomView` carries no capacity; the count is confirmed members against the
   members present. Adding `capacity` waits with the other contract fields; the canvas's dashed "Open slot" tile is
   drawn when it exists (not in this feature).
6. **Ladder and era are not in the room's context line** (the canvas shows "Baal runs · Hell · Ladder"): `RoomView` has
   activity and difficulty only; ladder and core come with `open-rooms`' room fields.
7. **Leave needs no confirmation; Close does.** Leaving is undoable by joining again and the host role passes on;
   closing releases everyone.
8. **"Left" and "removed" share one screen with two sentences, and carry no cause** (RSC-18). A cause (agent offline,
   site stream closed) needs a field the contract does not have; the sentence stays true without one.
9. **The host-change message names a class and a level, not a player** (RSC-19), as LBR-13 keeps names out of the room.
10. **Detection of "host changed" and "left" is client-side** (a change of the host member between two room views; the
    room view disappearing after the viewer pressed Leave), so it needs no contract field.
11. **Two design-system components are added** by this feature, with stories: a stage stepper and a party tile
    (ADR 041: a screen adds what the system lacks in the same PR). The stage count, the clock and the run list are
    composed from the existing Panel, Tag, StatusDot, Button and Dialog.
12. **A stale expiry is fixed by reading the room again, not by extrapolating** **[maintainer]**. Stream events
    (`room.stage_changed`, `room.run_opened`, `room.assigned`) carry neither `expiresAt`, `serverNow`, `activity` nor the
    next name. Only `formed` and `awaiting_host` have an expiry (LBR-05), so on an event that enters one of them, on a
    new run and on a new assignment the site makes the same GET it makes today (`myRoom`) and merges the server's view into
    the room the events built (a read of another stage or run is dropped: the newer event asked for a read of its own); on
    every other stage change the event clears the expiry itself, because there is none. Nothing is computed on the client
    that the server owns (INV-07 stays the server's). The cost is one GET per room entering a waiting stage.
13. **Copy fallback and traced actions are kept as in F1** (RSC-03, RSC-08), so no telemetry decision changes.

## Open questions

None blocks batch 0 or batch 1. The ones for the orchestrator are the defaults marked **[maintainer]** above and
RSC-27's wait on `room-list`.
