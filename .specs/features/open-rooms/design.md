# Open rooms — Design

Relies on ADR 002 (five modules), 003 (hexagonal layers), 006 (no Redis, one instance), 007 (SSE), 008 (outbox), 010 (the agent
only reads), 013 (OTLP), 017 (game names), 020 (contracts), 032 (twelve factors), 036 (no names) and on the features
`lobby-rooms` (the room and its stages), `room-list` (the row, `acceptsJoin`, `fitOf`, the projector) and `queues` (the entry
checks and the one-at-a-time rule). It conflicts with no accepted ADR. Points for the architecture reviewer: Lobby Room asks
Matchmaking to remove a ticket (§ Cross-module), and the activation rule changes for rooms that are not full (§ Domain).

## Who owns what

Lobby Room owns creating and joining (`docs/domain/contexts.md`). No sixth module; no new aggregate: `LobbyRoom` gains two
doors (`open`, `join`) and one rule (`isReadyToStart`).

| Layer       | What                                                                                                                                                                                                                                                                                                                                                                      |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| domain      | `LobbyRoom.open(...)` (a room from the list: host only, `formed`, tags, source `list`), `LobbyRoom.join(member, now)` (stage rule via `acceptsJoin`, the next join order), `isReadyToStart` (OPR-10), `room-tags.ts` (`ROOM_TAGS`, `parseTags`), `capacityOf(activity)`; `leave` and `observe` use `isReadyToStart` instead of "every member confirmed". No clock, no I/O |
| application | `createRoom` and `joinRoom` in `lobby-room-use-cases.ts` (or `open-room-use-cases.ts` if the file passes 600 lines), `RoomEntryChecks` port, `RoomCreationLimits` port; outcomes as `Result`                                                                                                                                                                              |
| adapters    | `http/open-room-routes.ts` (`POST /v1/rooms`, `POST /v1/rooms/:id/join`); Postgres repository learns `tags`, `source` and inserting a member into an existing room; `telemetry` gains the two counters                                                                                                                                                                    |
| main        | wires `RoomEntryChecks` over Identity (`linked`, `characterOf`), Agents (presence), the stream hub (site stream open) and Matchmaking's `checkEntry`; `QueueExit` over Matchmaking's new public `leaveQueueOf(accountId)`; the creation limit store                                                                                                                       |

## Contract

`packages/contracts`, last of the three features that edit it (AD-035); its tasks are their own batch (T5), started only when the
orchestrator says it is this feature's turn.

- `RoomTag` — enum of `teleporter | leechers-welcome | no-leechers | beginners-welcome | fast-runs | chill`.
- `RoomListRow` gains `tags: RoomTag[]` (required, `[]` when none). `rooms.changed` `added` rows carry it; `changed` entries do
  not (tags never change after creation, so a tags difference never makes a row `added` again).
- **`POST /v1/rooms`** (session cookie, same-origin check): body `{ activity: ListedActivity, difficulty, tags: RoomTag[]
(max 3, unique), characterId }`, strict. Answers `201 RoomView`; `400` (schema, tags), `401`, `403` (origin), `404`
  `not-your-character`, `409` `already-in-room` | `in-ready-check`, `422` `{ error, reasons? }` with `not-linked` |
  `agent-offline` | `site-not-open` | `undeclared-character` | `difficulty-locked` | `below-floor`, `429` `too-many-rooms`.
- **`POST /v1/rooms/{id}/join`** (same guards): body `{ characterId }`. Answers `200 RoomView`; `400`, `401`, `403`, `404`
  `room-not-found` | `not-your-character`, `409` `already-in-room` | `in-ready-check` | `room-full` | `room-not-joinable` |
  `room-closed`, `422` `{ error: 'not-fit', reasons: FitReason[] }` or the entry reasons above.
- `RoomView` is unchanged (the room screen does not show tags; room-screens edits it too). `RoomMemberChange` gains `joined`; the `room.member_changed`
  stream event (existing) carries it, so every member's site updates the party from an event the site already reads.
- `openapi.json` and `asyncapi.json` regenerated (`pnpm contracts:openapi`); the Rust types (`cargo run -p xtask -- contracts`)
  are unchanged because the agent reads no new field: it gets a joiner's assignment as the `room.assigned` it already reads.

## Data

New migration `0014_open_rooms.ts` (committed migrations are never edited; room-screens took 0013; the number is the next free one at merge):

- `lobby.rooms`: `tags text[] not null default '{}'` with a check that every element is in the set and the array has at most 3;
  `source text not null default 'match'` with a check in (`match`, `list`).
- A room from the list takes its own id as `match_id` (D-08): `match_id uuid not null unique` stays, `findByMatchId` stays
  idempotent for matches, and nothing else reads `match_id` for a `list` room.
- No change to `lobby.members`: a join inserts a row with the next `join_order` (max + 1 over all members ever, left or not, so
  an order is never reused) and `confirmed = false`. The member's `left_at` stays null while present.

## Domain

- **`LobbyRoom.open({accountId, characterId, characterClass, activity, difficulty, tags, listing}, n, ids, now)`** returns the room
  and its events, as `fromMatch` does: `RoomAssignmentChanged` (run 1) and `RoomStageChanged` (`formed`). It has the host as
  `role: 'host'`, `joinOrder: 0`, `confirmed: false`. The activity token of the game name is the activity for leveling and
  `pvp` for a duel (a matched duel room is `mmpvph-n` today), the capacity is `capacityOf(activity)`. `listing` holds the
  region, ladder, era and capacity (RLS-01).
- **`room.join(member, now)`**: `Result<RoomChange, 'room-closed' | 'room-full' | 'room-not-joinable' | 'already-member'>`. The
  order of the checks is closed, already member, full, stage rule (`acceptsJoin` of `room-list` is the single source: it is
  called with the room's mode, stage, member count and capacity). Success appends the member (`confirmed: false`, next join
  order, `role: 'member'`) and emits `RoomMemberChanged{change: 'joined'}` and `RoomAssignmentChanged` (the current run, the
  expected game name and the members) so that the stream projection reaches the joiner's agent (§ Stream). No stage moves:
  a `created` room stays `created`, an `active` leveling room stays `active` (OPR-09).
- **`isReadyToStart(room)`** = every member confirmed ∧ members ≥ 2 ∧ (mode is leveling ∨ members = capacity). Used by `observe`
  (a member confirmed in a `created` room), by `leave` (the room becomes `active` when the members left are all confirmed) and
  by the join of a PvP duel's last member being confirmed. For a match-made room members = capacity and ≥ 2 hold from the
  start, so its behaviour is unchanged (the existing tests are the proof). `observe` of the host moves `formed`/`awaiting_host`
  to `created` and then also tests `isReadyToStart` (a host alone never passes the ≥ 2 rule).
- A joiner confirmed in an `active` leveling room: `observe` today ignores an unseen member when the stage is not `created`; it
  gains the case "stage `active`, member unconfirmed, name matches → confirmed, stage stays `active`" (OPR-09).
- `room-tags.ts`: `ROOM_TAGS`, `parseTags(unknown) → Result<RoomTag[], 'invalid-tags'>` (zero to three, unique, in the set). It
  mirrors `packages/contracts`' enum because `domain` imports nothing from it (rule 1); one test compares both lists.

## Application

`createRoom({accountId, request})`:

1. creation limit (`RoomCreationLimits.recent(accountId)` ≥ 5 in 10 min → `too-many-rooms`; the attempt is recorded only when
   every later check passes, so a refused request costs no quota);
2. `RoomEntryChecks.check(accountId, characterId, {mode, difficulty, activity})`: linked, agent online, site stream open
   (INV-03), then the character (`not-your-character`), declared ladder and era, `checkEntry` (INV-02);
3. one room or check: `hasOpenRoom` (already used by the queue) → `already-in-room`; the open ready check → `in-ready-check`;
4. the game name numbers (`GameNameSequence`: this run's and the next run's), `LobbyRoom.open`, then under `QueueExit.exclusive`: the
   ready-check check again, insert + outbox in one transaction, the ticket removed (idempotent, a no-op without one) and the
   creation counted.

`joinRoom({accountId, roomId, characterId})` does the same checks 2 and 3 (reusing one function), then under `locked(roomId)`:
reads the room, answers `room-not-found` when it is missing or of another region (D-07), runs `fitOf` over the room's facts and
the character (`not-fit` with every reason), calls `room.join`, and persists (`save` + the new member row + outbox) in one
transaction, under `QueueExit.exclusive` as above: the ticket is removed only after the member is stored. The per-room `keyed-lock`
already serialises every change of a room, so two joins for the last slot are ordered and the second sees the room full
(OPR-08). The checks that read other modules run before the lock so the lock is short.

**Under Matchmaking's lock (review of #233).** The last step of both use cases runs inside `QueueExit.exclusive`, which takes the
lock a queue join, the matcher and the answers of a ready check run under: it asks again whether the account is in an open ready
check, stores the room or the member, and only then removes the ticket and, for a creation, counts it. So no queue join or ready
check of the account lands between the checks and the room (INV-04), and a failed insert changes neither the ticket nor the limit.
The lock order is account, room, Matchmaking; Matchmaking's work never takes either of the others.

**The creation limit lives in memory and resets when the process restarts** (ADR 006, Twelve-Factor VI): a restart forgives at most
five rooms per account, and INV-04 still caps open rooms at one.

**A join sends `room.assigned` to every member's agent**, not only to the joiner's: the agent keys an assignment on its room and run,
so a repeat changes nothing (checked in `PartyProgress::follow` and `RoomAssignment::receive`). A joiner-only copy would need the
projection to read the member list differently and saves no state.

Where the order matters: the ticket is removed only after every refusal is behind us (a refused join never costs the ticket,
the scenario "A refused join leaves the quick-match ticket alone"); a failure of the persist after the cancel returns the
account to no ticket and no room, which is a safe state (they press Quick match again).

## Cross-module

- **Matchmaking → `exclusively(work)`** on its use cases: runs `work` under the queue's lock with `leaveQueueOf(accountId)` (the
  `leave-queue.ts` code that tells the site the player left) and `inReadyCheck(accountId)`. Lobby Room receives it through a port
  `QueueExit` wired in `main/`; it never imports Matchmaking. The reverse direction already exists (`RoomsPort.hasOpenRoom`).
- **Identity** supplies the character and its declared ladder and era through the existing `CharacterEligibility`
  (`room-list`); **Agents** the presence; the **stream hub** whether a site stream is open: the same three ports the queue
  uses, now behind `RoomEntryChecks` so the queue and the rooms cannot disagree (the queue's own use is not changed here).
- **Ready check**: `ReadyCheckStore.openOf` is Matchmaking's; the port `OpenCheckOf` is a second function of the same `main/`
  adapter.

## Stream and the joiner's agent

- `RoomMemberChanged{joined}` is a durable event (outbox, as the others); the existing projection already sends a room's member
  changes to every member's site as `room.member_changed`; the contracts gain the `joined` value only.
- `RoomAssignmentChanged` is the event the projection turns into `room.assigned` to each member's site and current agent
  (`stream-projection.ts`); the join emits it with the whole member list, so the joiner's agent receives the assignment and
  the other members' agents receive a repeat they already treat idempotently (the agent keys it on room and run). T7 holds a test
  that the repeat changes nothing in the agent core's assignment handling by reading its tests; if a repeat does cause work, the
  join emits the assignment for the joiner only (the payload carries `members`, which the projection reads to choose agents).
- The listing projector already listens to `RoomMemberChanged`, `RoomStageChanged` and `RoomAssignmentChanged` and compares the
  row it last sent: a join changes `members` (a `changed` entry), a full room is `removed(full)`, a freed slot is `added` again
  because the room entered the list (RLS-13). T7 adds `tags` to the row mapper and one test per case of OPR-05 and OPR-12.

## Telemetry (rule 10)

Spans `lobby.create-room` and `lobby.join-room`, children of the request span: attributes `d2r.activity`, `d2r.difficulty`,
`d2r.mode`, `d2r.outcome` (`created`, `joined` or the refusal), `d2r.room.members` (a count). Never a name, a game name or an id
of a person. Counters: `d2r.rooms.opened` by `source` (`match` | `list`) and `d2r.rooms.join_refused` by `reason`, added to the
AD-087 list and the dashboard. The existing `lobby.room` span attributes and the room's trace link (RTL) are reused: a room from
the list records its own trace context as a match does.

## Security notes (for the reviewer)

- Both routes are state-changing: session guard + same-origin guard, strict body schemas, no `region` or `ladder` from the
  client (D-02). The character is the account's or 404.
- A direct room id of another region answers 404, as an unknown id (D-07).
- Creation is limited per account (D-03); INV-04 caps open rooms at one per account.
- Tags are a closed set; there is no free text anywhere (AD-183); the row and the view carry counts and enum values only (RLS-10).
- The server sends a joiner's agent data only, never a command (rule 5).
- The staging bots add no server route; their scenarios run only against `STAGING_API_URL` (SBT-02).

## Staging bots (OPR-16)

`scripts/staging/bots.mjs` gains the input `scenario` (`queue` default, `join-open-room`, `host-open-room`), validated like every
input before any request (SBT-01).

- `join-open-room`: each bot signs in, registers a character with the declared ladder, core and era, pairs a fake agent (as the
  queue scenario does), then polls `GET /v1/rooms?...` with its `characterId` (every 5 s, bounded by `minutes`) for the oldest
  room that matches mode, activity and difficulty and `fit.ok`, joins it with `POST /v1/rooms/:id/join`, and its fake agent
  reports `GAME_NAME_SEEN` for the room's current run (so the joiner is confirmed). When the room is full the remaining bots
  stop with a message. `human_first` does not apply (the room is the human's).
- `host-open-room`: one bot creates the room with `POST /v1/rooms`, its fake agent reports the game name (the room becomes
  `created`) and stays `minutes`; the maintainer joins from the list, and the bot's agent confirms the maintainer's presence is
  the agent's own job, so the bot reports nothing else. The bot leaves the room when the run ends (SBT-10's leave steps), which closes it when it is the last member.
- Only reads and the two new routes; same refusal of any non-staging target (SBT-02). The skill `staging-bots` gains the two
  phrases ("bots entram na minha sala", "bot cria uma sala") and the runbook `docs/engineering/staging-bots.md` a section.

## Site (Part B)

`apps/web/src/features/room-list/`: `CreateRoomDialog.tsx` (design-system `Dialog`, `Select`, `Chip`s for tags, status text for
the disabled reason), `use-create-room.ts` and `use-join-room.ts` (the two POSTs; a refusal maps to its message key),
`RoomRow` gains the Join button and the tags (`Tag` component), `EmptyState` and the header enable "Create a room" (OPW-05).
Strings in `i18n` en and pt-BR with a key-parity test. The form is drawn from tokens and components, never the canvas's inline
styles (ADR 041) and is described in the PR with a screenshot, as the brief's "Not designed yet" asks. After a success the site
asks the room screen (`GET /v1/me/room`) and the stream's `room.assigned` does the rest, as for a match.

## Edge cases and how they are covered

| Case                                                                    | Where                                                   |
| ----------------------------------------------------------------------- | ------------------------------------------------------- |
| Two joins for the last slot                                             | `keyed-lock` + concurrency integration test (T6)        |
| Create then immediately close then create again (limit)                 | limit store unit test, 5 in 10 min on a fake clock      |
| Host leaves with joiners in `formed`                                    | domain test of `leave` (host succession exists)         |
| Join of the one whose character became undeclared between list and join | the join re-reads the character: `undeclared-character` |
| A joined member who never confirms                                      | FR-32 drop (existing sweep), D-06                       |
| A room of the list that is `created` for a long time with its host only | D-05: guarded by FR-32 and Close room                   |
