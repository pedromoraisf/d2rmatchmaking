# Open rooms — Specification

**Phase**: F3 (covered by the brief's approval, ADR 029) · **Size**: Large · **Security review**: yes for Part A (two new
authenticated, state-changing routes that put an account into a room: session, same-origin, eligibility, creation limit,
and what a joiner's agent is told).

**Depends on**: `room-list` (merged, PR #225: `listingOf`, `acceptsJoin`, `fitOf`, `GET /v1/rooms`, the `rooms.*` stream
events). Part B also waits for `design-system` and `room-list-screen`. `quick-match` waits for this feature. **Contracts**:
this feature edits `packages/contracts` last of the three (AD-035: `room-screens`, then `profile`, then this one).

## Problem

Today a room exists only after a quick-match group accepts a ready check. The product the maintainer wants to launch has a
list of open rooms where a player can **create** a room (activity, difficulty, predefined tags) and become its host, and
another player can **join it directly**, with no queue and no ready check (FR-37, FR-26, FR-14). The room list shows what
exists; nothing creates a room from it, nothing lets a player in, a PvP room is always full when it opens, and a leveling room
never takes a member after it goes `active`. Joining must keep the guarantees queueing has: the agent is paired and online
(FR-31), region, ladder, era and difficulty match (FR-08), the difficulty is unlocked and the level is enough (FR-09), one
room or ticket at a time (INV-04), and presence is confirmed by the agent (INV-06).

## Parts (how the feature is delivered)

- **Part A — API** (`OPR-`): create, join, tags, the stage rules, slots that reopen, the joiner's assignment, the staging bots.
  Needs only `room-list`.
- **Part B — site** (`OPW-`): the create-room form, the Join button and the tags on a row. Needs `design-system` and
  `room-list-screen`. Its scenarios stay in `acceptance.draft.feature` until their steps exist; like `room-list`'s T12, task
  T11 splits Part B into its own feature `open-rooms-screen` so that Part A's PR carries no scenario whose steps need an
  unbuilt screen (lessons: a feature's `acceptance.feature` reaches the phase branch together with its steps).

## Out of scope

| Out of scope                                                                              | Why / who                                                                |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Quick match, the ready check, cancelling a ticket from the quick-match banner             | `quick-match` (FR-06, FR-07, FR-12). Here only: joining/creating cancels |
| The room screen, the in-game screen, the "expired / closed / left" states                 | `room-screens` (FR-18)                                                   |
| Free-text names, notes or descriptions on a room; moderation; editing tags after creation | F6 (moderation); the form has predefined tags only (AD-183)              |
| Kicking a member, a password, inviting a friend, a private room                           | not in the PRD; a room is public and open                                |
| Spotted rooms (`origin: spotted`), the region of the list, the account's region           | F4; `room-list` D-02 and `profile`                                       |
| Min level, role, ELO band or "format and rules" of a created room                         | the form asks activity, difficulty and tags only (FR-37)                 |
| PvP score, ELO, disputes                                                                  | F5                                                                       |
| A host's way to start a PvP duel with fewer than the capacity                             | not asked; the room waits to be full (D-04)                              |
| Tuning the 1 s window or the stream's bytes                                               | `stream-budget`                                                          |

## Requirements

### Part A — API

- **OPR-01** — WHEN a signed-in player asks `POST /v1/rooms` with `activity`, `difficulty`, `tags` and `characterId` of one
  of their characters THEN Lobby Room SHALL open a platform room in stage `formed`, run 1, with the player as its host and
  only member, in the account's region, with the ladder, core and era of that character, a capacity of 8 for a leveling
  activity (`baal`, `chaos`, `cows`, `tz`, `heralds`) or 2, 4 or 6 for `duel1v1`, `duel2v2` or `arena6`, the game name
  `mm{activity}{difficulty}-{n}` (INV-08, ADR 017) and an empty password, and SHALL answer 201 with the room's view. The
  room SHALL be recorded as opened from the list, not from a match.
- **OPR-02** — A room's tags SHALL come only from the predefined set `teleporter`, `leechers-welcome`, `no-leechers`,
  `beginners-welcome`, `fast-runs`, `chill`; a request SHALL carry zero to three of them, with no repeats. Any other value
  (free text included), more than three or a repeat SHALL answer 400 and create nothing. A room SHALL keep its tags for as
  long as it lives, and the list row SHALL carry them (`tags`, an array of the same values, empty when none).
- **OPR-03** — IF the account lacks a linked Battle.net account, an online paired agent or an open site stream (INV-03,
  FR-31), or the character is not the account's, or its ladder or era is undeclared, or the difficulty is not unlocked on
  it, or (leveling) its level is below the difficulty's floor (INV-02, FR-09), THEN the API SHALL refuse the creation with
  the reason (`not-linked`, `agent-offline`, `site-not-open`, `not-your-character`, `undeclared-character`,
  `difficulty-locked`, `below-floor`) and create nothing. A request with no valid session SHALL answer 401 and a request
  from another origin 403 (the guards of every mutating route).
- **OPR-04** — IF the account is a member of an open room or of an open ready check THEN creating or joining SHALL answer
  409 `already-in-room` or `in-ready-check` and change nothing (INV-04). WHEN the account has a waiting quick-match ticket
  THEN creating or joining a room SHALL remove the ticket before the room changes, and the account SHALL no longer be
  queued (INV-04 as revised). An account SHALL create at most 5 rooms in 10 minutes; the next attempt SHALL answer 429
  and create nothing.
- **OPR-05** — WHEN a room opened from the list has a free slot THEN it SHALL be listed (`GET /v1/rooms` and one `added`
  row of `rooms.changed` within 2 s, NFR-01) with its tags, origin `platform`, game name, activity, difficulty, ladder,
  core, era, stage, `1` member and its capacity; and it SHALL leave the list with reason `full` when its last slot is taken.
- **OPR-06** — WHEN a signed-in player asks `POST /v1/rooms/:id/join` with `characterId` of one of their characters and the
  room accepts them THEN Lobby Room SHALL add the player as a member with the next join order, with no queue and no
  ready check, and answer 200 with the room's view. The member count in the list SHALL rise by one.
- **OPR-07** — A join SHALL be refused with the reason, changing nothing, when the account fails the checks of OPR-03, when
  the room is of another region than the account's (answered as `room-not-found`, 404, so a room of another region is not
  revealed), or when the character does not fit the room: ladder, core or era differ (FR-08), or the entry rule fails
  (FR-09). The fit reasons SHALL be the ones of RLS-07 (`ladder-mismatch`, `era-mismatch`, `difficulty-locked`,
  `below-floor`, `undeclared-character`), all that apply, answered 422.
- **OPR-08** — A join SHALL be accepted only while the room accepts one (FR-26): a free slot, in a leveling room at any live
  stage (`formed`, `awaiting_host`, `created`, `active`), in a PvP room only before `active`. Otherwise the API SHALL answer
  409 with `room-full`, `room-not-joinable` (a PvP room already `active`) or `room-closed` (`closed` or `expired`), and an
  unknown room SHALL answer 404. WHEN two players ask for the last slot at once THEN exactly one SHALL join and the other
  SHALL be answered `room-full`; the room SHALL never hold more members than its capacity.
- **OPR-09** — WHEN a member joins a leveling room that is `active` THEN the room SHALL stay `active` and the new member
  SHALL be unconfirmed until their agent reads the room's current game name (INV-06 as revised). WHEN a member joins a
  room that is `created` THEN the room SHALL stay `created` and become `active` only under OPR-10.
- **OPR-10** — A room SHALL become `active` only when every member is confirmed by their agent and, for a PvP room, the room
  is full, and, for any room, it holds at least two members: a room with only its host stays `created`, and a PvP duel with
  open slots stays `created` until the last one joins and is confirmed. A room made by a match keeps the rule it has today
  (every member confirmed; its members are all there from the start).
- **OPR-11** — WHEN a member joins THEN the joiner's agent SHALL be sent the room's assignment for the current run (the game
  name to look for) on its stream, and every member's site SHALL receive the member change; the server SHALL send data
  only (AGENTS rule 5). The joiner SHALL see the room as theirs (`GET /v1/rooms/current`), and the host and members SHALL see
  the joiner in the party, unconfirmed.
- **OPR-12** — WHEN a member leaves, or the controlled drop of FR-32 removes one, THEN the slot SHALL reopen: a room that was
  full SHALL come back to the list as one `added` row within 2 s and accept joins again under OPR-08; the host role
  SHALL pass by join order (INV-12) and a room whose last member leaves SHALL close and leave the list.
- **OPR-13** — A room opened from the list SHALL expire when its host has not created the game 3 minutes after it opened
  (INV-07, LBR-05) whoever joined meanwhile; an expired or closed room SHALL leave the list and release every member.
- **OPR-14** — Creating and joining SHALL each have a span (`lobby.create-room`, `lobby.join-room`) with bounded attributes
  (activity, difficulty, mode, outcome, member count; never a name, a game name or an id of a person) and a counter by
  outcome (`d2r.rooms.opened` by source `match` | `list`, `d2r.rooms.join_refused` by reason) (rule 10, NFR-04).
- **OPR-15** — `openapi.json` SHALL list `POST /v1/rooms` and `POST /v1/rooms/{id}/join`, the `tags` of a list row and the
  `RoomTag` set, and `asyncapi.json` SHALL list the member change `joined`; both SHALL be regenerated and committed (rule 2,
  ADR 020).
- **OPR-16** — The staging bots workflow SHALL gain a scenario `join-open-room`: bots of a given count sign in, pair fake
  agents, join the oldest open room of the staging region that matches the mode, activity and difficulty given, and confirm
  presence as members; and a scenario `host-open-room`: one bot creates an open room and its fake agent creates the game,
  so the lone maintainer can join it from the list. Both SHALL refuse a target that is not staging and add no server route.

### Part B — site (waits for `room-list-screen`)

- **OPW-01** — WHEN the player presses "Create a room" (the list's header and its empty state) THEN the site SHALL open a form
  dialog with the activity, the difficulty and the tags, showing the active character's ladder, core and era read-only, and
  SHALL create the room with `POST /v1/rooms`; on success it SHALL go to the room screen.
- **OPW-02** — The form SHALL offer only the difficulties unlocked on the active character and only the glossary's activities,
  SHALL allow at most three tags from the predefined set, and SHALL disable "Create" with the reason shown when the
  character has not declared ladder and era, the agent is offline or the account is already in a room.
- **OPW-03** — Each row SHALL carry a "Join" action enabled only when the row accepts a join and the active character fits;
  otherwise it SHALL be disabled with the reason (full, PvP already started, the fit reason). WHEN the join succeeds THEN the
  site SHALL go to the room screen; WHEN the API refuses it THEN the site SHALL show the reason and keep the list.
- **OPW-04** — A row SHALL show its tags, built from the design system's tag component.
- **OPW-05** — The list's two empty-state buttons and the header button, disabled by `room-list-screen` (RLU-05) until this
  feature merges, SHALL be enabled for "Create a room".
- **OPW-06** — Every string of the form and the join action SHALL exist in English and pt-BR, be operable by keyboard alone
  and not scroll the page sideways at 390 px (NFR-12, NFR-13).

## Sources

| ID     | Source                                                                                                       |
| ------ | ------------------------------------------------------------------------------------------------------------ |
| OPR-01 | FR-37, FR-14, INV-08, ADR 017; glossary `Activity`, `RoomCapacity`; `room-list` D-05                         |
| OPR-02 | FR-37 ("etiquetas predefinidas, sem texto livre"); glossary `RoomTag`; brief (predefined tags, no free text) |
| OPR-03 | FR-31, FR-09, INV-02, INV-03 as revised; `matchmaking/application/join-queue.ts` (the same checks)           |
| OPR-04 | INV-04 as revised, AD-184 (joining or creating cancels the ticket); brief; lessons on abuse limits (QUE-18)  |
| OPR-05 | FR-37 ("listada enquanto tiver vaga"), FR-25; NFR-01; `room-list` RLS-12, RLS-13                             |
| OPR-06 | FR-26, FR-14; brief ("with no queue and no ready check")                                                     |
| OPR-07 | FR-26 ("valem FR-08, FR-09 e FR-31"), FR-08, FR-09; RLS-07; `room-list` D-04                                 |
| OPR-08 | FR-26 (leveling also after Ativa, PvP only while it forms); `room-list` D-01, `acceptsJoin`                  |
| OPR-09 | INV-06 as revised (AD-180); FR-15                                                                            |
| OPR-10 | INV-06; FR-15, FR-16; D-04, D-05 below                                                                       |
| OPR-11 | FR-16 (agent confirms presence), FR-18; `stream-projection` (`room.assigned`); rule 5, ADR 010               |
| OPR-12 | FR-37 / brief ("a slot freed by a member who leaves reopens"), FR-32, INV-12; `room-list` RLS-13             |
| OPR-13 | INV-07, FR-17, LBR-05                                                                                        |
| OPR-14 | AGENTS rule 10; NFR-09, NFR-04; `docs/engineering/telemetry.md`                                              |
| OPR-15 | AGENTS rule 2; ADR 020                                                                                       |
| OPR-16 | brief exit criterion "a staging run with bots that join an open room"; `staging-bots` SBT-01…; ADR 032 XII   |
| OPW-01 | FR-37; canvas 03 ("CREATE ROOM"); brief ("Not designed yet": the form to create a room)                      |
| OPW-02 | FR-37, FR-09, FR-31; PRD FR-02 (declared ladder and era)                                                     |
| OPW-03 | FR-26; canvas 03 ("JOIN", "FULL"); RLU-04                                                                    |
| OPW-04 | FR-37; canvas 03; ADR 041 (tag component)                                                                    |
| OPW-05 | RLU-05                                                                                                       |
| OPW-06 | NFR-12, NFR-13; AGENTS rule 9                                                                                |

## Requirements to prove

The `## Requirement Traceability` table, and the `acceptance.feature` it needs, arrive with the steps in task T10
(Part A) and with the split feature `open-rooms-screen` (Part B, T11). Until then the scenarios are in
`acceptance.draft.feature` and `acceptance.feature` is a stub, because a feature's file reaches the phase branch together
with its steps (lessons). The proof planned for each requirement:

| Requirement ID | Story                    | Proof                                                                                      |
| -------------- | ------------------------ | ------------------------------------------------------------------------------------------ |
| OPR-01         | Create a room            | domain unit tests + integration + acceptance `@OPR-01`                                     |
| OPR-02         | Predefined tags          | schema + domain unit tests + acceptance `@OPR-02` (outline)                                |
| OPR-03         | Who may create           | use-case unit tests (every refusal) + acceptance `@OPR-03`                                 |
| OPR-04         | One at a time            | use-case unit tests + integration + acceptance `@OPR-04`                                   |
| OPR-05         | Listed while it has room | listing unit tests + stream integration + acceptance `@OPR-05 @NFR-01`                     |
| OPR-06         | Join directly            | domain + use-case unit tests + integration + acceptance `@OPR-06`                          |
| OPR-07         | Who may join             | use-case unit tests (shared fit case table) + acceptance `@OPR-07`                         |
| OPR-08         | Stage rule and last slot | domain unit tests (stage table) + concurrency integration test + acceptance `@OPR-08`      |
| OPR-09         | Join an active room      | domain unit tests + acceptance `@OPR-09`                                                   |
| OPR-10         | When a room is active    | domain unit tests (boundaries) + acceptance `@OPR-10`                                      |
| OPR-11         | The joiner's assignment  | stream projection integration test + acceptance `@OPR-11`                                  |
| OPR-12         | Slots reopen             | domain + projector unit tests + acceptance `@OPR-12`                                       |
| OPR-13         | Expiry unchanged         | domain unit test on a fake clock + acceptance `@OPR-13`                                    |
| OPR-14         | Telemetry                | unit tests with an in-memory span exporter + `reader.collect()` (no scenario)              |
| OPR-15         | Contracts first          | `pnpm contracts:check` + `openapi.int.test.ts` (no scenario)                               |
| OPR-16         | Staging bots             | `scripts/staging` unit tests + dry run against the acceptance stack + acceptance `@OPR-16` |
| OPW-01         | The create form          | component tests + acceptance `@OPW-01`                                                     |
| OPW-02         | Form limits              | component tests + acceptance `@OPW-02`                                                     |
| OPW-03         | Join action              | component tests + acceptance `@OPW-03`                                                     |
| OPW-04         | Tags on a row            | component test + acceptance `@OPW-04`                                                      |
| OPW-05         | Empty-state calls        | component test + acceptance `@OPW-05`                                                      |
| OPW-06         | Language, keyboard, 390  | i18n key parity + viewport check + acceptance `@OPW-06 @NFR-13`                            |

## Decisions (conservative defaults; ★ = the maintainer should see it)

- **D-01 ★ The tag set is six predefined labels**: `teleporter`, `leechers-welcome`, `no-leechers`, `beginners-welcome`,
  `fast-runs`, `chill`; at most three per room. The glossary names two examples ("teleporter hosting, leechers welcome");
  the rest is the minimum that lets a leveling host say who the room is for. The set lives in `packages/contracts` and each
  label has an English and a pt-BR string. Reversal: edit the list and the strings; a stored tag that leaves the set is
  dropped when read.
- **D-02 ★ The room's ladder, core, era and region come from the host's character and account; the form never asks them.** FR-37
  names activity, difficulty and tags only, and FR-02 puts ladder and era on the profile. Reversal: none needed.
- **D-03 ★ Creation is limited to 5 rooms per account per 10 minutes** (429), as the queue limits joins (QUE-18). Without it
  one account could create and abandon rooms to flood the list; INV-04 already caps it at one open room.
- **D-04 ★ A room becomes `active` only with at least two members, and a PvP room only when full.** A host-only room stays
  `created`; a duel for 4 or 6 waits until every slot is taken and confirmed. Otherwise a 6-player arena would close its
  own joins (FR-26: PvP accepts joins only before `active`) with one opponent in it. Reversal: one predicate (`isReadyToStart`).
- **D-05 A solo host room is not timed after `created`.** INV-07 covers the host creating the game (3 min); a host who
  waits for players in a `created` room is guarded by FR-32 (the controlled drop of an absent member) and by closing the room.
  No new timer.
- **D-06 A join into `active` leveling does not wait for the confirmation of the others**, and its new member shows as
  unconfirmed (AD-180); a join that is never confirmed is dropped by the same rule as an absent member (FR-32).
- **D-07 A room of another region answers 404 on join**, never 403: the list shows the player's region only (RLS-04), so a
  direct id of another region is as unknown as any id.
- **D-08 An open room has no match.** Its `matchId` is its own id and a new column records the source (`list`), so the unique
  `match_id` and `findByMatchId` idempotency stay as they are.
- **D-09 A join is not idempotent by retry**: a second `POST` by a member answers 409 `already-in-room`. The site disables the
  button on the first answer.
- **D-10 The form's character is the one the site names with `characterId`** (as `GET /v1/rooms`, D-03 of `room-list`).
- **D-11 The bots' two scenarios are one new input (`scenario`)** of the existing workflow, default `queue`, so nothing
  that runs today changes.

## Edge cases

- Two players press Join on the last slot in the same millisecond: the per-room lock serialises them; one wins (OPR-08).
- The host leaves a `formed` room with joiners: the next member by join order becomes host, the 3-minute clock keeps
  running from `createdAt`, and the new host's agent receives the assignment (OPR-11, INV-12).
- A member joins a room and the same instant the host closes it: the join answers `room-closed`.
- A player creates a room while a quick-match ticket waits: the ticket is removed first; if the creation then fails (a
  refusal after the cancel), the ticket stays removed only when the room was created (the cancel happens in the same
  use case after every check passed, never before).
- An account in an open ready check can neither create nor join (409): the check's 1-minute clock resolves it.
- A leveling room that is `active` with 8 of 8 is not listed; a member leaves, it is listed again as `added`.
- A room opened before this feature has no tags: its row carries `tags: []`.
- The joiner's agent goes offline right after joining: the FR-32 drop applies as for any member.
