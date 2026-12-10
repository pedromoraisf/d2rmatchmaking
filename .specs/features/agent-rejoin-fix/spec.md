# Agent rejoin fix — Specification

**Phase**: F3 (added on the maintainer's "sim", 2026-12-10; see the phase's `decisions.md`) · **Size**: Medium (no
`design.md`: one stream message added to the agent's copy, one agent state fix; no new route) · **Security review**: no
(no auth, no new endpoint; the new agent message carries a room id and a fixed reason only) · **Rule 14**: yes,
`core/src/party.rs` is a reading module (`scripts/agent/reading-modules.json`); the change there is to its run state, not to
the OCR, and still needs the real-print proof

## Problem

Found on staging with the staging bots on 2026-12-10 (staging = `phase/F3` at 7425643c, agent 0.3.0) and reported by the
bots' session; the maintainer asked that it be recorded and fixed in F3. Leveling Baal Hell, run 1 `mmbaalh-14`: the
maintainer hosted, was confirmed, left the room on the site (the host role passed to a bot, LBR-07), and joined it again from
the room list while the room was `active` (FR-26, OPR-06). The site then showed them **awaiting** for ever, and the agent
window still said **presence confirmed `mmbaalh-14`**, the confirmation from before the leave.

Tempo: 02:42:57Z `agent.observation.post` accepted; 02:43:33Z `POST /v1/lobby-rooms/:id/leave`; 02:43:46Z
`POST /v1/rooms/:id/join` and `lobby.on-assignment-delivered` (the agent was handed the room again); afterwards no
`agent.observation.post`, while `agent.vision.*` ran about every second.

## Cause (read in the code of `phase/F3`)

1. **The agent never hears the leave.** `stream-projection.ts` sends `room.member_changed` to the sites only; the agent's
   stream hears a room's end only as `room.stage_changed` to `expired` or `closed` (ARL-01). A member who leaves an open
   room keeps the assignment on its agent.
2. **The same run handed again is not a new run to the agent.** `PartyProgress::follow` (`core/src/party.rs`) resets only
   when the `RunKey` (room, run, name) changes; the rejoin delivers the same room, run 1 and name, so `posted` stays true
   and no observation is posted again, by the Party step or the automap.
3. **"Confirmed" is never forgotten.** `DeviceState.confirmed_run` (`core/src/device_state.rs`) is set by `confirm_run`
   and cleared nowhere: not by `replace_assignment(None)`, not by `ClearRoom`.

The API is right: `LobbyRoom.observe` confirms a member who joined an `active` room (OPR-09) once an observation arrives.

## Decisions taken

- **D1 — The API tells the leaving member's agent** (fixes cause 1 at its source): on a `RoomMemberChanged` of change
  `left` or `removed`, the member's current agent gets a new agent stream message, `room.assignment_ended`
  `{ roomId, reason: 'left' | 'removed' }`. No member, name or account id travels (stream-egress SEG-01). Contracts first:
  the schema in `packages/contracts`, `asyncapi.json` regenerated, the Rust types regenerated (typify).
- **D2 — The agent treats it like an ended room** (ARL-01): it drops the assignment of that room, the Party progress and
  the confirmed run. An `assignment_ended` for another room than the one it holds changes nothing.
- **D3 — The confirmed run goes with its assignment**: `replace_assignment(None)`, `ClearRoom` and an assignment of another
  room or run clear `confirmed_run`; the window shows "waiting for the game" until the API accepts a new observation
  (ARL-03).
- **D4 — A repeated delivery is harmless**: the same assignment delivered again without an end between (a stream replay or
  reconnect, seen for a PvP bot at 02:37:35Z) keeps the progress and the confirmation as they are, and posts nothing twice.
- **D6 — A closed game is shown in the window, not on the server** (maintainer, 2026-12-10, with a print of the window:
  "eu fechei o jogo e ainda estou com presença confirmada"). The window's "presence confirmed — you are in" looks only at
  the held room and run (`DeviceState::publish_room`), never at whether the game runs. Conservative default: while the game
  is not running, the window says the game is closed (the run stays confirmed on the server, as a fact of the run; the room
  rules do not change). Whether closing the game should also undo the confirmation on the site is the maintainer's to
  decide (phase `decisions.md`, waiting).
- **D5 — No reset of the Party progress on a repeated delivery alone** (the conservative reading of D4): the rejoin is
  fixed by D1 and D2, which end the assignment between the leave and the join.

## Requirements (EARS)

- **ARJ-01** (FR-17, LBR-07) — WHEN a member leaves an open room or is removed from it THEN the API SHALL send that
  member's current agent `room.assignment_ended` with the room id and the reason, and nothing else.
- **ARJ-02** (FR-17) — WHEN the agent receives `room.assignment_ended` for the room it holds THEN it SHALL drop that
  assignment, its Party progress and its confirmed run, and the window SHALL say it holds no room.
- **ARJ-03** (FR-16, FR-26) — WHEN a member who left a room joins it again while the same run is current THEN their agent
  SHALL post an observation for that run again when it sees the game, and the site SHALL show them confirmed once the API
  accepts it.
- **ARJ-04** (FR-16) — WHILE the agent's confirmed run is not the run of the assignment it holds, or it holds none, THE
  window SHALL NOT show presence confirmed.
- **ARJ-05** (ADR 007) — WHEN the agent receives the assignment it already holds again, with no end between THEN it SHALL
  keep its progress and confirmation and SHALL NOT post the same observation twice.
- **ARJ-06** (rule 10) — The agent SHALL record the dropped assignment as a span event with the reason `left` or
  `removed` (ARL-07's event), with no name.
- **ARJ-08** (FR-16) — WHILE the game is not running, THE agent window SHALL NOT say the player is in the game: it SHALL
  say the game is closed, for a confirmed run too, and return to its run's state when the game runs again.
- **ARJ-07** (ADR 020) — `asyncapi.json` SHALL carry the new message, regenerated and committed; `openapi.json` SHALL NOT
  change.

## Out of scope

- The site's own rejoin view (it already reads `room.member_changed`).
- Any change to the OCR reading of `party.rs` (only its run state moves).

## Proof

| Req    | Proof                                                                                                                   |
| ------ | ----------------------------------------------------------------------------------------------------------------------- |
| ARJ-01 | `stream-projection.test.ts` (left, removed, a confirmation: no agent message); API integration on the stream; `@ARJ-01` |
| ARJ-02 | Rust unit tests in core (device state, runtime) and adapters (SSE decoding); `@ARJ-02`                                  |
| ARJ-03 | `@ARJ-03` (headless agent: confirm, leave, join again, observation posted again, site shows confirmed)                  |
| ARJ-04 | Rust unit tests on `DeviceState` and the window view                                                                    |
| ARJ-05 | Rust unit tests (same assignment twice: one observation, still confirmed)                                               |
| ARJ-06 | Rust unit tests with the in-memory span exporter                                                                        |
| ARJ-08 | Rust unit tests on the device state and the window view (game closed after a confirmation; opened again); locales       |
| ARJ-07 | `pnpm contracts:openapi` drift check in CI                                                                              |
