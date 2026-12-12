// Stream events of GET /v1/stream (ADR 007). The SSE event name is `type`; the JSON body is the `data` payload.
// Room events carry the same Assignment and Member shapes the agent and the site read (docs/domain/events.md).
import { z } from 'zod';
import { Assignment } from '../http/lobby.ts';
import { Id, Member, RoomStage, Screen, SiteMember } from '../http/common.ts';
import { QueueLeft, QueueTicketView, Region } from '../http/queues.ts';
import { RoomChange, RoomRemoval, RoomRow } from '../http/rooms.ts';
import { ReadyCheckMember, ReadyCheckResolved, ReadyCheckView } from '../http/ready-checks.ts';

// The site's copy of an assignment lists each member without the character and the team (stream-budget SBG-03).
const SiteAssignment = Assignment.extend({ members: z.array(SiteMember).min(1) });

export const RoomAssignedEvent = z.object({
  type: z.literal('room.assigned'),
  data: SiteAssignment,
});
export type RoomAssignedEvent = z.infer<typeof RoomAssignedEvent>;

// The agent's copy of an assignment: the member list is empty. The agent reads the room, the run and the game name and
// nothing of the members (stream-egress SEG-03). The key stays, as `[]`, so an agent from before this change, whose parser
// still requires it, holds the event; an agent now accepts a full list too.
export const AgentRoomAssignedEvent = z.object({
  type: z.literal('room.assigned'),
  data: Assignment.extend({ members: z.array(Member).max(0) }),
});
export type AgentRoomAssignedEvent = z.infer<typeof AgentRoomAssignedEvent>;

export const RoomStageChangedEvent = z.object({
  type: z.literal('room.stage_changed'),
  data: z.object({
    roomId: Id,
    stage: RoomStage,
    // The site's copy lists the members only for `created` and `expired`; for any other stage the list is empty and the site keeps
    // the members and marks it holds (stream-budget SBG-02). Every change of a mark has its own event.
    members: z.array(SiteMember),
  }),
});
export type RoomStageChangedEvent = z.infer<typeof RoomStageChangedEvent>;

// The agent's copy of a stage change carries the room and the stage only: the agent holds a room until it ends and reads
// nothing of its members, so the member list stays off its stream (stream-egress SEG-01).
export const AgentRoomStageChangedEvent = z.object({
  type: z.literal('room.stage_changed'),
  data: z.object({
    roomId: Id,
    stage: RoomStage,
  }),
});
export type AgentRoomStageChangedEvent = z.infer<typeof AgentRoomStageChangedEvent>;

// The host opened the next run (LBR-06): the same assignment shape with the new run and name. The agent replaces the
// name it reads for; the site refetches its room.
export const RoomRunOpenedEvent = z.object({
  type: z.literal('room.run_opened'),
  data: SiteAssignment,
});
export type RoomRunOpenedEvent = z.infer<typeof RoomRunOpenedEvent>;

// The agent's copy of a new run: the member list is empty, as in `AgentRoomAssignedEvent` (stream-egress SEG-03).
export const AgentRoomRunOpenedEvent = z.object({
  type: z.literal('room.run_opened'),
  data: Assignment.extend({ members: z.array(Member).max(0) }),
});
export type AgentRoomRunOpenedEvent = z.infer<typeof AgentRoomRunOpenedEvent>;

// A member confirmed, left, went to another game or came back, closed the game, or the host changed (LBR-04, LBR-07, LBR-08, ARL-10, GCM-01): the members after the change.
export const RoomMemberChangedEvent = z.object({
  type: z.literal('room.member_changed'),
  data: z.object({
    roomId: Id,
    change: z.enum(['confirmed', 'left', 'host_changed', 'elsewhere', 'returned', 'joined', 'game_closed']),
    accountId: Id,
    members: z.array(SiteMember),
  }),
});
export type RoomMemberChangedEvent = z.infer<typeof RoomMemberChangedEvent>;

// The member's own agent hears that the member no longer holds the room: they left it, or were removed from it (agent-rejoin-fix
// ARJ-01). The room and the reason only: no member, name or account id travels (stream-egress SEG-01). The agent drops that
// room's assignment the way it drops an ended room (ARL-01).
export const AgentRoomAssignmentEndedEvent = z.object({
  type: z.literal('room.assignment_ended'),
  data: z.object({
    roomId: Id,
    reason: z.enum(['left', 'removed']),
  }),
});
export type AgentRoomAssignmentEndedEvent = z.infer<typeof AgentRoomAssignmentEndedEvent>;

export const AgentPresenceChangedEvent = z.object({
  type: z.literal('agent.presence_changed'),
  data: z.object({
    agentId: Id,
    online: z.boolean(),
    gameRunning: z.boolean(),
    screen: Screen,
  }),
});
export type AgentPresenceChangedEvent = z.infer<typeof AgentPresenceChangedEvent>;

// The account's characters changed (CHR-12). The body is empty: the site refetches GET /v1/me/characters.
export const CharactersUpdatedEvent = z.object({
  type: z.literal('characters.updated'),
  data: z.object({}),
});
export type CharactersUpdatedEvent = z.infer<typeof CharactersUpdatedEvent>;

// The account's ticket changed (QUE-14): the waiting view, or `left` with the reason the site shows.
export const QueueUpdatedEvent = z.object({
  type: z.literal('queue.updated'),
  data: z.discriminatedUnion('status', [QueueTicketView, QueueLeft]),
});
export type QueueUpdatedEvent = z.infer<typeof QueueUpdatedEvent>;

// A ready check opened for the account's group (RDY-01): the view of that member, with the deadline.
export const ReadyCheckStartedEvent = z.object({
  type: z.literal('ready_check.started'),
  data: ReadyCheckView,
});
export type ReadyCheckStartedEvent = z.infer<typeof ReadyCheckStartedEvent>;

// The agent's copy of an open check: the id, the mode, the difficulty and the two instants, with an empty member list. The
// agent's hotkey reads the id and the deadline (RDY-07) and nothing of the members (stream-egress SEG-03). The key stays,
// as `[]`, for an agent from before this change.
export const AgentReadyCheckStartedEvent = z.object({
  type: z.literal('ready_check.started'),
  data: ReadyCheckView.extend({ members: z.array(ReadyCheckMember).max(0) }),
});
export type AgentReadyCheckStartedEvent = z.infer<typeof AgentReadyCheckStartedEvent>;

// A member accepted, or the check changed for the members still in it (RDY-02): the same view, with the new marks.
export const ReadyCheckUpdatedEvent = z.object({
  type: z.literal('ready_check.updated'),
  data: ReadyCheckView,
});
export type ReadyCheckUpdatedEvent = z.infer<typeof ReadyCheckUpdatedEvent>;

// The check ended (RDY-03 … RDY-05): accepted, declined or timed out.
export const ReadyCheckResolvedEvent = z.object({
  type: z.literal('ready_check.resolved'),
  data: ReadyCheckResolved,
});
export type ReadyCheckResolvedEvent = z.infer<typeof ReadyCheckResolvedEvent>;

// The list as it stands, the first event of a site stream opened with `rooms=1` (room-list RLS-11). `seq` is the sequence number
// of the last change the rows already include: a client applies a `rooms.changed` only when its `seq` is higher (RLS-14).
export const RoomsSnapshotEvent = z.object({
  type: z.literal('rooms.snapshot'),
  data: z.object({
    region: Region,
    seq: z.number().int().min(0),
    rooms: z.array(RoomRow),
  }),
});
export type RoomsSnapshotEvent = z.infer<typeof RoomsSnapshotEvent>;

// Rooms that entered the list (whole rows), rooms already listed whose count or stage changed (id, members, stage) and rooms
// that left it (id, reason), within one window of the region (RLS-12, RLS-13). A batch with all three empty is never sent.
export const RoomsChangedEvent = z.object({
  type: z.literal('rooms.changed'),
  data: z.object({
    seq: z.number().int().min(1),
    added: z
      .array(RoomRow)
      .describe(
        'An upsert by id: the client puts each row in place of the one it holds with that id, or adds it.',
      ),
    changed: z.array(RoomChange),
    removed: z
      .array(RoomRemoval)
      .describe(
        'A removal by id: an id the client does not hold is ignored (a snapshot may already lack it).',
      ),
  }),
});
export type RoomsChangedEvent = z.infer<typeof RoomsChangedEvent>;

// The site stream carries room changes of its account, the presence of its agent, its characters, its queue ticket and
// its ready check.
export const SiteStreamEvent = z.discriminatedUnion('type', [
  RoomAssignedEvent,
  RoomStageChangedEvent,
  RoomRunOpenedEvent,
  RoomMemberChangedEvent,
  AgentPresenceChangedEvent,
  CharactersUpdatedEvent,
  QueueUpdatedEvent,
  ReadyCheckStartedEvent,
  ReadyCheckUpdatedEvent,
  ReadyCheckResolvedEvent,
  RoomsSnapshotEvent,
  RoomsChangedEvent,
]);
export type SiteStreamEvent = z.infer<typeof SiteStreamEvent>;

// The agent stream carries the assignment, the end of a room (`room.stage_changed` to `expired` or `closed`, ARL-01), the end of the member's own place in it
// (`room.assignment_ended`, a leave or a removal) and the
// ready check's start and end (the agent answers its hotkey, RDY-07); it never receives presence of itself or of others.
export const AgentStreamEvent = z.discriminatedUnion('type', [
  AgentRoomAssignedEvent,
  AgentRoomStageChangedEvent,
  AgentRoomRunOpenedEvent,
  AgentRoomAssignmentEndedEvent,
  AgentReadyCheckStartedEvent,
  ReadyCheckResolvedEvent,
]);
export type AgentStreamEvent = z.infer<typeof AgentStreamEvent>;
