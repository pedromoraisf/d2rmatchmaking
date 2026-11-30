# Quick match — Specification

**Phase**: F3 (covered by the brief's approval, ADR 029) · **Size**: Medium · **Security review**: no (a screen over routes that
`queues` and `ready-check` built and reviewed; no new route, no new contract).

**Depends on**: `open-rooms` (merged: joining or creating a room removes the ticket, INV-04), `room-list-screen` (the list and
its `onQuickMatch` entry point, PR #234) and `design-system` (tokens, dialog, banner, overlay components). The site part waits
for #234; its pure logic and components do not.

## Problem

Quick match is the second way into a room (FR-06, FR-07): the player presses one button on the list, answers the little the
filters do not say and keeps browsing while Matchmaking looks for a group. Today the same queue is a separate page with its own
form (`QueuePanel`, `SearchingPanel`) and the ready check is drawn over that page. The approved direction (decisions 3 and 4)
replaces the page: quick match lives on the list and the ready check exists only for it, over the blurred list (canvas artboards
03 and 04). The API already does everything this needs; this feature is the site.

## Out of scope

| Out of scope                                                          | Why / who                                  |
| --------------------------------------------------------------------- | ------------------------------------------ |
| The queue, the matcher, the entry rules, the ticket and its routes    | `queues` (QUE-01…QUE-19)                   |
| The ready check's rules, penalties, hotkey and stream                 | `ready-check` (RDY-01…RDY-11)              |
| Cancelling the ticket when a room is joined or created                | `open-rooms` (OPR, INV-04)                 |
| "Create a room", the join action, the tags on a row                   | `open-rooms-screen`                        |
| The room the group lands in                                           | `room-screens`                             |
| Any change to `packages/contracts`, `openapi.json` or `asyncapi.json` | none needed; if one turns up, stop and ask |

## Requirements

- **QMT-01** — WHEN the signed-in player presses "Quick match" on the list THEN the site SHALL start from the list's filters:
  the activity filter sets the mode and the activity (PvP, or a leveling activity), the difficulty filter sets the difficulty, the
  region is the player's own and the character is the active one. IF the filters leave the activity or the difficulty open THEN the
  site SHALL ask for it in the short step (QMT-02) instead of guessing. The button SHALL be disabled, with the reason shown, while
  an entry rule fails (QUE-03…QUE-06: the character's ladder and era not declared, no agent online, already queued or in a room)
  or while the player holds a ticket.
- **QMT-02** — WHEN the player presses "Quick match" THEN the site SHALL open one short step, a dialog, that asks only what the
  filters do not say: for PvP the format (duel, 2v2, arena) and the rules (GM or BM); for leveling the role and the minimum
  level; the activity or the difficulty when a filter left it open. It SHALL show the active character and the values taken from
  the filters read-only, disable "Search" until every answer is given and every answer valid (QUE-03's floor for the minimum
  level), and be closable without queuing.
- **QMT-03** — WHEN the player presses "Search" THEN the site SHALL send `POST /v1/queue/tickets` with the answers and show the
  ticket as a banner (QMT-04); IF the API refuses THEN the site SHALL keep the step open and show the reason of the refusal
  in the player's language, one message per refusal code of QUE-03…QUE-06, QUE-18 and QUE-19.
- **QMT-04** — WHILE the player holds a ticket the list SHALL show a "searching" banner with the time waited, the PvP band
  or the leveling activity, the number of players in the same pool and "Leave queue"; the player SHALL keep filtering, reading
  and joining rows, the "Quick match" button SHALL be replaced by the banner, and the banner SHALL follow the ticket's stream
  updates within 2 seconds (QUE-15, NFR-01). WHEN the player leaves the queue THEN the banner SHALL go and the button SHALL come back.
- **QMT-05** — WHEN a ticket leaves the queue because the player joined or created a room (INV-04), or for any reason of
  QUE-14, THEN the banner SHALL go within 2 seconds of the stream's answer, with no extra request from the site, and the player
  SHALL see one short notice with the reason ("you joined a room", "your agent went offline"…).
- **QMT-06** — WHEN Matchmaking opens a ready check for the player THEN the site SHALL show the ready check as an overlay
  over the blurred list (canvas artboard 04): the countdown, the members' marks, "Accept" and "Decline" and the agent hotkey
  hint, read from the stream only (RDY-01, RDY-08, RDY-11). The ready check SHALL be shown nowhere else: no page, no panel,
  no route of its own. ★ WHILE the player is on another screen of the site (profile, room) the overlay SHALL still appear
  over it, because a missed check costs five minutes (FR-13).
- **QMT-07** — WHEN the ready check ends THEN the site SHALL show the outcome and take the player where it leads: every
  member accepted → the room screen; a member declined → the overlay closes and a notice says that the others went back to
  the top of the queue, with no penalty for the decliner (FR-13); the player did not answer → the overlay closes and a notice
  says the player waits five minutes before searching again, with the time left on the disabled button (FR-13, RDY-05); the
  player accepted and the check failed → the banner is back with the ticket returned to the top.
- **QMT-08** — The `/matchmaking` page SHALL be gone: no route, no menu entry, no link, and its panels (`QueuePanel`,
  `SearchingPanel`, the page composition in `App.tsx`) SHALL be removed with their tests. ★ A visit to the old path SHALL land on
  the list (a redirect, not a 404), so a bookmark keeps working.
- **QMT-09** — Every string of the step, the banner, the notices and the overlay SHALL exist in English and pt-BR, be operable
  by keyboard alone (the dialog traps focus and closes on Escape; the overlay's "Accept" is focused when it opens) and not
  scroll the page sideways at 390 px (NFR-12, NFR-13, AGENTS rule 9).
- **QMT-10** — Pressing "Search" and leaving the queue SHALL each record a browser span (`site.quick-match.search`,
  `site.quick-match.leave`), with no name or id of a person beyond the journey ids the site already sets (AGENTS rule 10,
  `docs/engineering/telemetry.md`). The ready check's outcomes are counted by the API (RDY-10); the site has spans, not instruments.

## Sources

| ID     | Source                                                                                                |
| ------ | ----------------------------------------------------------------------------------------------------- |
| QMT-01 | FR-06, FR-07; PRD "Quick match" rows; brief line 49; `queues` QUE-03…QUE-06; direction doc decision 3 |
| QMT-02 | FR-06, FR-07; brief line 147 and 199 ("asks the rest in one short step"); QUE-01, QUE-02              |
| QMT-03 | QUE-01, QUE-02, QUE-03…QUE-06, QUE-18, QUE-19                                                         |
| QMT-04 | FR-06; QUE-15; NFR-01; canvas 03 (the searching banner)                                               |
| QMT-05 | `open-rooms` INV-04 and OPR (cancel on join or create); QUE-14; brief line 200                        |
| QMT-06 | FR-12; RDY-01, RDY-08, RDY-11; direction doc decision 4; canvas 04; FR-13                             |
| QMT-07 | FR-12, FR-13; RDY-03, RDY-04, RDY-05                                                                  |
| QMT-08 | brief line 49 ("The `/matchmaking` page is gone"); direction doc decision 3                           |
| QMT-09 | NFR-12, NFR-13; AGENTS rule 9                                                                         |
| QMT-10 | AGENTS rule 10; AD-087 (telemetry list)                                                               |

## Decisions (conservative defaults ★, confirm in `decisions.md`)

| ★   | Decision                                                                                                                              |
| --- | ------------------------------------------------------------------------------------------------------------------------------------- |
| ★1  | The region of a ticket is the player's own region, the same one the list shows; there is no region picker.                            |
| ★2  | An open activity or difficulty filter is asked in the short step; the site never picks one for the player.                            |
| ★3  | The minimum level starts at the lowest the API accepts for the difficulty; every other answer starts empty and "Search" waits for it. |
| ★4  | The ready check overlay appears over whatever screen the player is on, not only the list.                                             |
| ★5  | `/matchmaking` redirects to the list instead of answering 404.                                                                        |
| ★6  | No contract, route or API change: if one is needed the feature stops and asks (`packages/contracts` is one feature at a time).        |

## Requirement Traceability

Every requirement has a tagged scenario in `acceptance.feature`, except QMT-10, which unit tests prove (`# not-scenario` in the
feature's header).

| Requirement ID | Story                      | Proof                                                           |
| -------------- | -------------------------- | --------------------------------------------------------------- |
| QMT-01         | The button and its filters | component tests + acceptance `@QMT-01`                          |
| QMT-02         | The short step             | component tests + acceptance `@QMT-02`                          |
| QMT-03         | Searching and refusals     | component tests + acceptance `@QMT-03`                          |
| QMT-04         | The searching banner       | component tests + acceptance `@QMT-04`                          |
| QMT-05         | A room cancels the ticket  | component test + acceptance `@QMT-05`                           |
| QMT-06         | The ready check overlay    | component tests + acceptance `@QMT-06`                          |
| QMT-07         | Outcomes                   | component tests + acceptance `@QMT-07`                          |
| QMT-08         | The page is gone           | route test + acceptance `@QMT-08`                               |
| QMT-09         | Language, keyboard, 390    | i18n key parity + viewport check + acceptance `@QMT-09 @NFR-13` |
| QMT-10         | Telemetry                  | unit tests with an in-memory exporter                           |

### Changes to the scenarios (2026-11-30)

The maintainer approved the first two changes ("pode alterar o teste então", relayed by the orchestrator on 2026-11-30) and the
last two with a second answer ("Sim", 2026-11-30, question 5, asked in ORQ020's session and recorded in `decisions.md`). The RLU-05
revision was accepted by the orchestrator and is listed under "To confirm" in `decisions.md`.

| Change                                                                                                                                          | Why                                                                                                                                                              | Where the rule is proved                                                            |
| ----------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| QMT-01 outline: the row "Ana is already in a room" is taken out                                                                                 | The list is shown only while the player has no room (room-list D-09), so the button is never seen with the account in a room.                                    | `@OPR-04` on the API (`already-in-room`).                                           |
| QMT-07 "A member declines": `When Ana accepts and another member declines`                                                                      | After a decline only the members who had accepted return to the queue (RDY-04); "the banner is back with her ticket" is true for Ana only if she accepted first. | `ready-check` scenarios on the API; the notice of each outcome is component-tested. |
| RLU-05 (room-list-screen): "Quick match" is enabled and opens the step                                                                          | `quick-match` connects the button, so the second step no longer says it is disabled.                                                                             | `@RLU-05`; the empty state's component tests.                                       |
| QMT-01 outline gains `When Ana looks at the list` ("Sim")                                                                                       | The outline had a Given and a Then and no action under test; `specs:check` requires one. No rule changed.                                                        | The outline itself; the button's reasons are component-tested.                      |
| QMT-06: each of the two scenarios splits its Given into "Ana is searching" / "Ana is on her profile" plus `When a group forms with her` ("Sim") | The group forming is the action under test, not a precondition; a new step `a group forms with her` holds the old Given's body. No rule changed.                 | `@QMT-06`; the overlay's component tests and the App test over the profile.         |
