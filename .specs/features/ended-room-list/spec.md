# Ended room list — Specification

**Phase**: F3 (maintainer's finding on `phase-preview`, 2026-12-08) · **Size**: Small · **Security review**: no (no
route, contract, cookie, session or provider change; one new index migration on `lobby.members`).

**Fixes**: `room-list-screen` (RLU-01) and `room-screens` (RSC-20). It edits no requirement of theirs; their scenarios
stay green and unedited.

## Problem

On 2026-12-08 the maintainer, signed in on `phase-preview` with a paired agent, saw only "Your characters" and the test
match button: no room list, no filters, no quick match. The staging database showed one room for the account, stage
`closed` (the test match of 2026-12-06).

1. **The API answers the newest room of any stage.** `GET /v1/me/room` → `getCurrentRoom` →
   `findNewestByAccount` returns the account's newest room whatever its stage, so an ended room comes back as "your
   room". The API's own rules already treat an ended room as free (`inOpenRoom` in `open-room-use-cases.ts`,
   `hasOpenRoom` for the queue, `getAssignment` for the agent; INV-04).
2. **The site hides the list while it holds any room.** `App.tsx`: `listShown = signedIn && boot.room === null`. With a
   closed room the list is hidden; `RoomArea` shows the ended card (RSC-20), and once the card is put away it shows
   nothing. The player is left on a screen with no way to find or create a room.
3. **Why no test saw it.** Every list scenario starts from an account with no room; every ended-room scenario stops at
   the ended card.
4. **The lookup.** `findNewestByAccount` joins every room the account was ever in, orders by a regex over the current
   run's game name (`cast(substring(u.game_name from '[0-9]+$') as int)`), sends no `LIMIT` (Kysely's
   `executeTakeFirst` fetches every row), and `lobby.members` has no index on `account_id` (its key is
   `(room_id, account_id)`), so every read scans the table. Six use cases call it, the site's `GET /v1/me/room` on
   every load and every room event.

## Requirements

- **ERL-01** — WHEN a signed-in player's newest room is ended (`closed` or `expired`) THEN the site SHALL show the room
  list screen as it does for a player with no room: the list, its filters, "Create a room" and quick match, with the
  list stream (`rooms=1`).
- **ERL-02** — WHILE the signed-in player's newest room is ended, the room list screen SHALL show a notice that the
  player has no open room, only ended ones, and that they can join a room from the list, create one or use quick match.
  The notice SHALL be shown whether or not the ended room's card was put away, SHALL be a polite status (not an alert),
  and SHALL exist in English and pt-BR.
- **ERL-03** — The ended room's card (RSC-20) SHALL keep showing above the list until the player puts it away; putting
  it away SHALL keep the list and the notice on screen.
- **ERL-04** — WHEN the player joins or creates a room, or quick match places them in one, THEN the notice SHALL go and
  the room screen SHALL show, as today.
- **ERL-05** — The lookup of the account's newest room SHALL return the same room as today, and SHALL: read the account's
  current memberships through an index on `lobby.members (account_id)` limited to members who have not left; keep
  today's order (the game number of the room's current run, newest first); and fetch one row (`LIMIT 1`).
- **ERL-06** — `GET /v1/me/room` and every other route SHALL keep their contract: `openapi.json` and `asyncapi.json`
  SHALL not change. The agent's assignment (ARL-01, ARL-02) SHALL be unchanged.

## Sources

| ID             | Source                                                                                                                |
| -------------- | --------------------------------------------------------------------------------------------------------------------- |
| ERL-01, ERL-04 | FR-25 (the room list is the main screen); `room-list-screen` RLU-01; INV-04; maintainer, 2026-12-08                   |
| ERL-02         | FR-25; RLU-07 (English and pt-BR); maintainer, 2026-12-08: "o sistema deve informar que eu só tenho salas encerradas" |
| ERL-03         | FR-18; `room-screens` RSC-20                                                                                          |
| ERL-05         | NFR-01; maintainer, 2026-12-08: "A busca pela minha última sala deve ser otimizada"                                   |
| ERL-06         | ADR 020 (contracts first); `agent-room-lifecycle` ARL-01, ARL-02                                                      |

## Decisions

- **D1** — The site decides "ended" from the room's stage it already reads (`screenOf` → `expired` | `closed`). The API
  keeps answering the newest room of any stage: the ended card needs it, and the contract does not change (ERL-06).
- **D2** — The notice is one line in the list screen's header area, above the filters, with `role="status"`; it is not
  a dialog and has no button of its own (the list, "Create a room" and quick match are the way out).
- **D3** — The order stays today's: the game number of the current run, newest first, over the join on `lobby.runs`.
  Revised on 2026-12-09 after the first CI run of #271: ordering by `rooms.created_at` tied whenever rooms were created
  at the same instant (every test on a `FakeClock`, and the acceptance suite on staging, which runs on a fake clock), and
  the `id` tie-breaker then picked a random room (`open-room-routes.int.test.ts` "limits a player to five rooms" answered
  409). The index and `LIMIT 1` are what remove the table scan and the fetch of every row; sorting the few rooms of one
  account by an expression costs nothing next to them. The in-memory repository already orders the same way.
- **D4** — A new migration `0016_lobby_members_account.ts` creates
  `lobby_members_account_idx on lobby.members (account_id) where left_at is null`; no existing migration is edited.
- **D5** — The full load after the id (`findById`) stays: it is a primary-key read, and the room aggregate needs its
  members and runs.
