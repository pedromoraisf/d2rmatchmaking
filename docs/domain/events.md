# Domain events

Written to `platform.outbox` in the same transaction as the state change (ADR 008), relayed in-process to the
`EventBus`, and projected to SSE where a client needs them. Consumers are idempotent by event id.

| Event                   | Publisher   | Consumers               | Payload (minimum)                                                                                                                        |
| ----------------------- | ----------- | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `AgentPresenceChanged`  | Agents      | Matchmaking, Lobby Room | agentId, accountId, online, gameRunning, screen                                                                                          |
| `MatchFormed`           | Matchmaking | Lobby Room              | matchId, mode, activity, difficulty, region, ladder, era, members[] (accountId, characterId, joinOrder, role)                            |
| `ReadyCheckFailed`      | Matchmaking | Matchmaking             | matchId, accepted[], declined[], timedOut[]                                                                                              |
| `RoomAssignmentChanged` | Lobby Room  | Agents                  | roomId, run, expectedGameName, members[]                                                                                                 |
| `RoomStageChanged`      | Lobby Room  | SSE                     | roomId, stage, members[] presence                                                                                                        |
| `RoomMemberChanged`     | Lobby Room  | SSE, room list          | roomId, change (`confirmed` \| `left` \| `host_changed` \| `elsewhere` \| `returned` \| `joined` \| `game_closed`), accountId, members[] |
| `RunCompleted`          | Lobby Room  | Ranking                 | roomId, run, characterIds[], difficulty                                                                                                  |
| `MatchResultConfirmed`  | Lobby Room  | Ranking                 | roomId, winners[], losers[], difficulty, decidedBy (`agents` \| `moderator`)                                                             |
| `MemberAbandoned`       | Lobby Room  | Ranking                 | roomId, accountId, characterId, mode                                                                                                     |

## SSE projection (`GET /v1/stream`)

`queue.updated`, `ready_check.started`, `ready_check.resolved`, `room.assigned`, `room.stage_changed`,
`room.run_opened`, `match.result`. Each has an `id` for `Last-Event-ID` resume; keep-alive comment every 25 s.
Documented in `packages/contracts/asyncapi.json` (generated, ADR 020).

## The room list (F3)

Settled by `room-list` (RLS-11 … RLS-15). The list stays inside the stream budget (NFR-14, AD-128): a snapshot on connect plus
one coalesced change per region per second, never one event per presence or member change. A site stream takes the list only when
it opens with `rooms=1`.

| Event                | Publisher  | Consumers | Payload                                                                                                                   | Phase |
| -------------------- | ---------- | --------- | ------------------------------------------------------------------------------------------------------------------------- | ----- |
| `RoomListingChanged` | Lobby Room | SSE       | region, seq, added[] (whole rows), changed[] (id, members, stage), removed[] (id, reason `full` \| `closed` \| `expired`) | F3    |

`RoomListingChanged` is transient, like `AgentPresenceChanged` (AD-056): it is built from the durable room events (`RoomAssignmentChanged`,
`RoomStageChanged`, `RoomMemberChanged`, `RoomRunOpened`) and projected to `rooms.changed`; the list's first event, `rooms.snapshot`,
is built by the stream when the stream opens. This replaces the three events (`RoomListed`, `RoomListingChanged`, `RoomUnlisted`) the
2026-11-28 draft proposed.

## Proposed for F4

| Event             | Publisher  | Consumers | Payload (minimum)                                                              | Phase |
| ----------------- | ---------- | --------- | ------------------------------------------------------------------------------ | ----- |
| `SpottedRoomSeen` | Lobby Room | SSE       | name, origin `spotted`, region, ladder, core, difficulty?, players, lastSeenAt | F4    |

`SpottedRoomSeen` is transient, like `AgentPresenceChanged` (AD-056): spotted rooms are not in Postgres (ADR 039).
