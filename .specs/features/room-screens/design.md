# Room screens — Design (T8 only)

The feature is Medium and the screens need no design. This section exists for **T8**, the one task that changes the
server: the next run's name ahead of time (RSC-13, RSC-27). It waits for `room-list` (PR #225) to merge, because the
contract and the API's room view are edited by one feature at a time (AD-035). Spec: `spec.md`; tasks: `tasks.md`.

## What the site needs

`RoomView` carries `expectedGameName` (the current run) and `runs[]` (number and name). The screens also show:

| Need                                    | RSC    | Already stored?                                                        |
| --------------------------------------- | ------ | ---------------------------------------------------------------------- |
| The name the next run will have         | 13, 14 | **No**: the name is drawn from the global sequence at the host's click |
| When each run opened (clock, durations) | 10, 15 | **Yes**: `lobby.runs.opened_at`; `runsOf()` does not return it yet     |
| When the room opened ("room open for")  | 15     | **Yes**: `lobby.rooms.created_at` (`LobbyRoom.createdAt`)              |

So the only new stored fact is the reservation. The two times are reads the repository and the view already have the data for.

## Where the reservation lives

**Aggregate (`LobbyRoom`, domain).** The room gains `nextGameName: GameName | null`, the name its next run will have.

- `fromMatch(…)` takes the run 1 name as today and a second `GameName` to reserve for run 2.
- `openNextRun(by, nextName, now, reserveAfter)`: the use case passes the reserved name as `nextName` (it draws one only for a
  room that holds none) and the room reserves `reserveAfter` as the one after. A room whose `nextGameName` is `null` (a room opened
  before the migration) cannot open a run from the aggregate: the use case fills it first (below).
- A transition to `closed` or `expired` sets `nextGameName` to `null`; no other transition touches it.
- `restore()` takes it back. It is built with `GameName.of(activity, difficulty, n)` like every name (INV-08).

The aggregate still reads no clock and no sequence; the numbers arrive as parameters (rule 1).

**Use cases (`application`).** The port is unchanged: `GameNameSequence.next()`.

- Opening a room (`MatchFormed`): two draws, `n` for run 1 and `n + k` for the reservation, each through `GameName.of` so an
  unsupported difficulty is refused before any number is spent (the existing guard at `lobby-room-use-cases.ts` ~219).
- `openNextRun`: the name of run N+1 is the reserved one; one draw reserves run N+2. If the stored room has no reservation
  (opened before this change), the use case draws one first, so a room that was open at the deploy still works.
- `getCurrentRoom` / `toRoomSnapshot`: `nextGameName` comes from the aggregate; `openedAt` comes from `runsOf`.

**Port and adapter.** `LobbyRoomRepository.runsOf()` returns `{ run, gameName, openedAt }` (the column is read, not added).
The Postgres repository writes and reads `next_game_number`. No new port.

## The migration

One new file, `apps/api/migrations/0013_lobby_next_game_number.ts` (the next free number after `0012_room_listing`; **never an edit of a
committed migration**), in the style of `0011_lobby_member_elsewhere.ts`:

```sql
alter table lobby.rooms add column next_game_number int null
-- down: alter table lobby.rooms drop column next_game_number
```

Nullable and with no default, so existing rooms stay valid and need no backfill; `schema.ts` gets the column. No index:
the column is never queried, only read with its room.

## The contract

In `packages/contracts/src/http/lobby.ts` (`RoomView`), then `pnpm contracts:openapi` and commit the JSON (rule 2):

- `nextGameName: GameName.nullable()` — null while no name is reserved, and in an ended room.
- `openedAt: IsoDateTime` on the room.
- `RoomRun` gains `openedAt: IsoDateTime`.

All three are **required in the schema** (the server always has them); the site reads them as optional until T14 maps them.
The agent's assignment (`Assignment`) and the stream events are **unchanged**: the agent never needs the next name and
receives data it already had (rule 5), and the stream's payloads stay as small as they are (NFR-14). The site refetches the
room view on a stage or run event instead (spec Decisions, 13).

## Why a gap in the sequence is allowed (INV-08, ADR 017)

- **INV-08** says game names follow `mm{activity}{difficulty}-{n}` with an empty password. A reserved name is built by the
  same `GameName.of`, so it follows the pattern the moment it is reserved, not when it is used.
- **ADR 017** says `{n}` is "a sequence number". It asks for a readable, OCR-verifiable name, not for numbers without
  holes; the sequence is already a Postgres `nextval`, which leaves a hole whenever a transaction rolls back. A closed or
  expired room leaves exactly one reserved number unused.
- **Cost.** A room that runs `r` runs spends `r + 1` numbers instead of `r`. `n` is not shown as a count anywhere.
- **Collisions.** Two rooms cannot hold the same reserved name: the number comes from the one global sequence, and the
  agent's name match still compares the whole string with the room's current run name, so a reserved name that is never
  created has no effect in game.
- **Not reserved at click time.** Drawing the number when the host clicks is what makes the name unknown ahead (the F1
  behaviour). Computing it on the site would show a name the server then does not use and break the group's "join this
  exact name" step (FR-18).

## Tests (the T8 gate)

- **Domain, first:** the name reserved at run N is the name of run N+1; `openNextRun` reserves a new one; a closed and an
  expired room hold none; `restore` keeps it; a room with no reservation is refused by the aggregate's `openNextRun`.
- **Use cases:** opening a room draws two numbers and builds both names; `openNextRun` draws one; a room with no
  reservation draws one more; an unsupported difficulty spends no number.
- **Repository (integration):** the column is written and read; `runsOf` returns `openedAt`; the 0012 migration applies on a
  database that holds a room without it.
- **Contract:** `RoomView` and `RoomRun` accept and require the new fields; the OpenAPI drift check is clean.
