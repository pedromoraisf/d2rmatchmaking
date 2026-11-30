# Open rooms screen — Specification

**Phase**: F3 (covered by the brief's approval, ADR 029) · **Size**: Medium · **Security review**: no (a screen over routes that
`open-rooms` built and reviewed).

**Depends on**: `design-system` (tokens and components), `room-list-screen` (merged: the list, its rows, the empty state's disabled
entry points), `open-rooms` (merged: the routes `POST /v1/rooms` and `POST /v1/rooms/{id}/join`, the `tags` on a row, the
contracts). Reviewed against the merged list on 2026-11-29 (batch 0 revision, below). It shares `RoomListScreen` and `App.tsx` with
`quick-match`, which adds its own button beside this feature's; this feature goes first and keeps its commits small.

Split off from `open-rooms` (its Part B, T11). Its requirements, sources and design notes moved here unchanged; its scenarios wait
in `acceptance.draft.feature` until the steps are written (lessons).

## Problem

The merged list shows rooms and has only the empty state's two calls, both disabled (RLU-05): there is no header button and no Join
column. A player cannot yet create a room from the list nor join a row. This feature
is the form, the Join action and the tags on a row, in the approved identity (canvas artboard 03 `Rooms.dc.html`). The create form
is the one thing the canvas does not draw (the brief's "Not designed yet"): it is built from tokens and components and described
in the PR with a screenshot.

## Out of scope

| Out of scope                                                  | Why / who           |
| ------------------------------------------------------------- | ------------------- |
| The routes, the rules, the tags set, the contracts            | `open-rooms`        |
| The room screen the player lands on after creating or joining | `room-screens`      |
| Quick match and the ready check over the list                 | `quick-match`       |
| Editing a room's tags, free text, a private room              | F6 / not in the PRD |

## Requirements

- **OPW-01** — WHEN the player presses "Create a room" (a button this feature adds to the list's head, and the empty state's call) THEN the site SHALL open a form
  dialog with the activity, the difficulty and the tags, showing the active character's ladder, core and era read-only, and
  SHALL create the room with `POST /v1/rooms`; on success it SHALL go to the room screen.
- **OPW-02** — The form SHALL offer only the difficulties unlocked on the active character and only the glossary's activities,
  SHALL allow at most three tags from the predefined set, and SHALL disable "Create" with the reason shown when the
  character has not declared ladder and era, the agent is offline or the account is already in a room.
- **OPW-03** — Each row SHALL carry, in a new last column, a "Join" action enabled only when the row accepts a join and the active character fits;
  otherwise it SHALL be disabled with the reason (full, PvP already started, the fit reason). WHEN the join succeeds THEN the
  site SHALL go to the room screen; WHEN the API refuses it THEN the site SHALL show the reason and keep the list.
- **OPW-04** — A row SHALL show its tags, built from the design system's tag component.
- **OPW-05** — The empty state's "Create a room", disabled by `room-list-screen` (RLU-05) until this feature merges, SHALL be
  enabled, and the list's head SHALL carry the same call as a button that stays visible while rooms are listed.
- **OPW-06** — Every string of the form and the join action SHALL exist in English and pt-BR, be operable by keyboard alone
  and not scroll the page sideways at 390 px (NFR-12, NFR-13).

## Revision after the list merged (2026-11-29, batch 0 review)

| What the merged list is                                            | What this feature does about it                                                                                                                                                                 |
| ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `RoomListScreen` has no head button; `EmptyState` takes `onCreate` | ★1 Adds a head actions area with "Create a room" (`quick-match` later adds "Quick match" beside it) and passes `onCreate` to the empty state.                                                   |
| `TableBox` has four columns (room, stage, party, status)           | ★2 A fifth column "Join"; the status column keeps the fit and the full / not joinable tags it has now.                                                                                          |
| `RoomRow` shows the row's facts and no tags (D-07: tags are ours)  | Tags join the facts line with the design system's `Tag` (OPW-04); `RoomRow.tags` is already on the stream's row.                                                                                |
| The screen knows `list` and `characters` only                      | ★3 It gains `client`, `agentOnline`, `inRoom` and `onEntered`; `App.tsx` passes them from the state it already holds (agent, room); `onEntered` is the site refresh that shows the room screen. |
| The API client has no `createRoom` or `joinRoom`                   | ★4 Added in T1 with a typed refusal (`RoomRefusal`, with `reasons` for `not-fit`), one message key per code, in en and pt-BR.                                                                   |
| Join uses a character                                              | ★5 The list's active character (the one the fit is read for), never a second picker.                                                                                                            |

## Sources

| ID     | Source                                                                                  |
| ------ | --------------------------------------------------------------------------------------- |
| OPW-01 | FR-37; canvas 03 ("CREATE ROOM"); brief ("Not designed yet": the form to create a room) |
| OPW-02 | FR-37, FR-09, FR-31; PRD FR-02 (declared ladder and era)                                |
| OPW-03 | FR-26; canvas 03 ("JOIN", "FULL"); RLU-04                                               |
| OPW-04 | FR-37; canvas 03; ADR 041 (tag component)                                               |
| OPW-05 | RLU-05                                                                                  |
| OPW-06 | NFR-12, NFR-13; AGENTS rule 9                                                           |

## Requirement Traceability

Every requirement has a tagged scenario in `acceptance.feature`; the unit and component tests below it prove the rules a scenario
cannot reach.

| Requirement ID | Story                   | Proof                                                           |
| -------------- | ----------------------- | --------------------------------------------------------------- |
| OPW-01         | The create form         | component tests + acceptance `@OPW-01`                          |
| OPW-02         | Form limits             | component tests + acceptance `@OPW-02`                          |
| OPW-03         | Join action             | component tests + acceptance `@OPW-03`                          |
| OPW-04         | Tags on a row           | component test + acceptance `@OPW-04`                           |
| OPW-05         | Empty-state calls       | component test + acceptance `@OPW-05`                           |
| OPW-06         | Language, keyboard, 390 | i18n key parity + viewport check + acceptance `@OPW-06 @NFR-13` |

### Two rows the scenarios do not carry (2026-11-30)

The draft had two outline rows that no player can reach on the site. The maintainer approved taking them out ("pode alterar o teste
então", relayed by the orchestrator on 2026-11-30), and the rule each one tests is proved where it can be seen:

| Row removed                                  | Why it cannot be reached                                                                                                                                       | Where the rule is proved                                                                                    |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| OPW-02 "Ana is already in a room" → disabled | The list is shown only while the player has no room (room-list D-09), so the form never opens with the account in a room.                                      | `createBlock` and the dialog's component tests; `@OPR-04` on the API (`already-in-room`).                   |
| OPW-03 "a full room" → Join "Full"           | A full room leaves the list (OPR-05, RLS-13): the stream removes it, so no row is ever shown full. A room that fills just before a click is the next scenario. | `joinBlockKeys` and `RoomRow` component tests; the scenario "A join refused after the click" (`room-full`). |

## Decisions (conservative defaults; ★ = the maintainer should see it)

- **D-01 ★ The create form is drawn here**, from the design system's dialog, select, chip and tag components: activity and
  difficulty as selects, the six tags as toggle chips (at most three), the active character's ladder, core and era as read-only
  text, one "Create" button and one "Cancel". No free text. Reversal: a component change.
- **D-02 The form's active character is the one the list screen holds** (`room-list-screen`'s selection); no second selector.
- **D-03 The reason a button is disabled is text beside it, never only a tooltip**, so a keyboard and a phone user read it.
- **D-04 After a success the site goes to the room screen** through the existing current-room read and the `room.assigned` event.
