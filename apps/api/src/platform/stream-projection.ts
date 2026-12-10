import type { AgentStreamEvent, SiteMember, SiteStreamEvent } from '@d2rmm/contracts';
import type { AgentsPort } from '../modules/agents/index.ts';
import {
  err,
  ok,
  type AnyDomainEvent,
  type ReadyCheckChangedPayload,
  type Result,
} from '../shared-kernel/index.ts';

/** One message for one stream: a site stream of an account, or the agent stream of an agent. */
export type Delivery =
  | { readonly stream: 'site'; readonly accountId: string; readonly event: SiteStreamEvent }
  | { readonly stream: 'agent'; readonly agentId: string; readonly event: AgentStreamEvent }
  // The room list of a region: every site stream that watches it takes the delivery (room-list RLS-11, RLS-15).
  | {
      readonly stream: 'rooms';
      readonly region: 'americas' | 'europe' | 'asia';
      readonly event: Extract<SiteStreamEvent, { type: 'rooms.snapshot' | 'rooms.changed' }>;
    };

/** The stages whose site stage change lists the members (stream-budget SBG-02): `created` confirms the host with no other message,
 * and `expired` is pinned with its members by stream-egress SEG-01. */
const LISTS_MEMBERS: ReadonlySet<string> = new Set(['created', 'expired']);

/**
 * A member as the site's stream shows it (stream-budget SBG-03): the account, the join order, the role and the marks. The character
 * and the team are not sent: nothing on the site reads them, and a character id is a new, incompressible id for each member.
 */
function siteMember(member: {
  readonly accountId: string;
  readonly joinOrder: number;
  readonly role: 'host' | 'member';
  readonly confirmed?: boolean;
  readonly elsewhere?: boolean;
  readonly gameClosed?: boolean;
}): SiteMember {
  return {
    accountId: member.accountId,
    joinOrder: member.joinOrder,
    role: member.role,
    ...(member.confirmed === undefined ? {} : { confirmed: member.confirmed }),
    ...(member.elsewhere === undefined ? {} : { elsewhere: member.elsewhere }),
    ...(member.gameClosed === true ? { gameClosed: true } : {}),
  };
}

export type CurrentAgentLookup = Pick<AgentsPort, 'currentAgentOf'>;

/**
 * Looks up the current agent of every account at once (UPK-04), then builds each account's deliveries in the order of
 * `accountIds`: the lookups are independent, so they run together, and the result order never depends on which finishes first.
 */
async function perAccount(
  accountIds: readonly string[],
  agents: CurrentAgentLookup,
  build: (accountId: string, agentId: string | null) => Delivery[],
): Promise<Delivery[]> {
  const agentIds = await Promise.all(accountIds.map((accountId) => agents.currentAgentOf(accountId)));
  return accountIds.flatMap((accountId, index) => build(accountId, agentIds[index] ?? null));
}

/**
 * Maps a domain event to the stream messages it produces (design.md § Platform, stream projection):
 * `RoomAssignmentChanged` → `room.assigned` to each member's site and to each member's current agent;
 * `RoomStageChanged` → `room.stage_changed` to each member's site, and to the current agent when the room expired or closed; `RoomRunOpened` → `room.run_opened` to each member's
 * site and agent; `RoomMemberChanged` → `room.member_changed` to each member's site (and the member who left), and `room.assignment_ended` to the current agent of the member who left; `AgentPresenceChanged` → `agent.presence_changed`
 * to the owner's site; `RoomListingChanged` → `rooms.changed` to every site stream that watches the region's room list. `MatchFormed` and `AgentRevoked` are not streamed (AgentRevoked closes streams instead).
 */
export async function projectStreamEvent(
  event: AnyDomainEvent,
  agents: CurrentAgentLookup,
): Promise<Delivery[]> {
  switch (event.type) {
    case 'RoomAssignmentChanged': {
      const { payload } = event;
      const data = {
        roomId: payload.roomId,
        run: payload.run,
        expectedGameName: payload.expectedGameName,
        members: payload.members.map(siteMember),
      };
      // The agent's copy keeps the key with no members: it reads the room, the run and the name (stream-egress SEG-03).
      const agentData = { ...data, members: [] };
      return perAccount(
        payload.members.map((member) => member.accountId),
        agents,
        (accountId, agentId) => [
          { stream: 'site', accountId, event: { type: 'room.assigned', data } },
          ...(agentId === null
            ? []
            : [
                {
                  stream: 'agent' as const,
                  agentId,
                  event: { type: 'room.assigned' as const, data: agentData },
                },
              ]),
        ],
      );
    }
    case 'RoomStageChanged': {
      const { payload } = event;
      // The site's copy lists the members for two stages only: `created`, the one stage whose change alone confirms a member
      // (the host who creates the room, LBR-03), and `expired`, which stream-egress SEG-01 pins with its members. Every other change of a mark has its own message (`room.assigned`, `room.run_opened`, `room.member_changed`).
      // The key stays, empty, so a site from before the cut keeps reading it (stream-budget SBG-02).
      const data = {
        roomId: payload.roomId,
        stage: payload.stage,
        members: LISTS_MEMBERS.has(payload.stage) ? payload.members.map(siteMember) : [],
      };
      // The agent's copy is the room and the stage: it reads nothing of the members (stream-egress SEG-01).
      const agentData = { roomId: payload.roomId, stage: payload.stage };
      // The agent holds an assignment only while the room lives: it needs to hear the end (ARL-01), and no other stage.
      const agentHears = payload.stage === 'expired' || payload.stage === 'closed';
      return perAccount(
        payload.members.map((member) => member.accountId),
        agentHears ? agents : { currentAgentOf: async () => null },
        (accountId, agentId) => [
          { stream: 'site', accountId, event: { type: 'room.stage_changed', data } },
          ...(agentId === null
            ? []
            : [
                {
                  stream: 'agent' as const,
                  agentId,
                  event: { type: 'room.stage_changed' as const, data: agentData },
                },
              ]),
        ],
      );
    }
    case 'RoomRunOpened': {
      // The next run (LBR-06): every member's site and current agent get the new name; the agent reads for it from now on.
      const { payload } = event;
      const data = {
        roomId: payload.roomId,
        run: payload.run,
        expectedGameName: payload.expectedGameName,
        members: payload.members.map(siteMember),
      };
      // The agent's copy keeps the key with no members, as the assignment's does (stream-egress SEG-03).
      const agentData = { ...data, members: [] };
      return perAccount(
        payload.members.map((member) => member.accountId),
        agents,
        (accountId, agentId) => [
          { stream: 'site', accountId, event: { type: 'room.run_opened', data } },
          ...(agentId === null
            ? []
            : [
                {
                  stream: 'agent' as const,
                  agentId,
                  event: { type: 'room.run_opened' as const, data: agentData },
                },
              ]),
        ],
      );
    }
    case 'RoomMemberChanged': {
      // A confirmation, a departure or a new host (LBR-04, LBR-07, LBR-08): the remaining members' sites, and the member
      // who left, who is no longer among the members.
      const { payload } = event;
      const change = payload.change;
      const accountIds = payload.members.map((member) => member.accountId);
      if (change === 'left' && !accountIds.includes(payload.accountId)) {
        accountIds.push(payload.accountId);
      }
      const toSites: Delivery[] = accountIds.map((accountId) => ({
        stream: 'site' as const,
        accountId,
        event: {
          type: 'room.member_changed' as const,
          data: {
            roomId: payload.roomId,
            change,
            accountId: payload.accountId,
            members: payload.members.map(siteMember),
          },
        },
      }));
      // The member who left no longer holds the room: their current agent drops it (agent-rejoin-fix ARJ-01). Only a leave
      // reaches it; a confirmation, a new host or a join changes nothing for an agent. The room and the reason, no account.
      if (change !== 'left') {
        return toSites;
      }
      const agentId = await agents.currentAgentOf(payload.accountId);
      return agentId === null
        ? toSites
        : [
            ...toSites,
            {
              stream: 'agent' as const,
              agentId,
              event: {
                type: 'room.assignment_ended' as const,
                data: { roomId: payload.roomId, reason: 'left' as const },
              },
            },
          ];
    }
    case 'AgentPresenceChanged': {
      const { payload } = event;
      return [
        {
          stream: 'site',
          accountId: payload.accountId,
          event: {
            type: 'agent.presence_changed',
            data: {
              agentId: payload.agentId,
              online: payload.online,
              gameRunning: payload.gameRunning,
              screen: payload.screen,
            },
          },
        },
      ];
    }
    case 'QueueUpdated': {
      // The waiting view, or `left` with its reason (QUE-14, QUE-15). The body carries no account id: the stream routes by owner.
      return [
        {
          stream: 'site',
          accountId: event.payload.accountId,
          event: { type: 'queue.updated', data: event.payload.update },
        },
      ];
    }
    case 'ReadyCheckStarted': {
      // The open check goes to each member's site and agent (RDY-01).
      const { payload } = event;
      return perAccount(
        payload.members.map((member) => member.accountId),
        agents,
        (accountId, agentId) => {
          const data = readyCheckViewFor(payload, accountId);
          // The agent's hotkey reads the id and the deadline: its copy keeps the key with no members (stream-egress SEG-03).
          const agentData = { ...data, members: [] };
          return [
            { stream: 'site', accountId, event: { type: 'ready_check.started', data } },
            ...(agentId === null
              ? []
              : [
                  {
                    stream: 'agent' as const,
                    agentId,
                    event: { type: 'ready_check.started' as const, data: agentData },
                  },
                ]),
          ];
        },
      );
    }
    case 'ReadyCheckUpdated': {
      // An acceptance, while the check is open, goes to each member's site only (RDY-02).
      const { payload } = event;
      return payload.members.map((member) => ({
        stream: 'site' as const,
        accountId: member.accountId,
        event: {
          type: 'ready_check.updated' as const,
          data: readyCheckViewFor(payload, member.accountId),
        },
      }));
    }
    case 'ReadyCheckResolved': {
      // The outcome goes to every member's site and agent; the body names no one (RDY-03 … RDY-05).
      const { payload } = event;
      const data = { id: payload.readyCheckId, outcome: payload.outcome };
      return perAccount(payload.accountIds, agents, (accountId, agentId) => [
        { stream: 'site', accountId, event: { type: 'ready_check.resolved', data } },
        ...(agentId === null
          ? []
          : [{ stream: 'agent' as const, agentId, event: { type: 'ready_check.resolved' as const, data } }]),
      ]);
    }
    case 'RoomListingChanged': {
      // One batch of a region's list: one delivery, taken by every site stream watching that region (room-list RLS-12).
      const { payload } = event;
      return [
        {
          stream: 'rooms',
          region: payload.region,
          event: {
            type: 'rooms.changed',
            data: {
              seq: payload.seq,
              added: payload.added.map((row) => ({ ...row, tags: [...row.tags] })),
              changed: [...payload.changed],
              removed: [...payload.removed],
            },
          },
        },
      ];
    }
    case 'CharactersRecorded': {
      // The site refetches its list; the event carries no character (CHR-12, CHR-13).
      return [
        {
          stream: 'site',
          accountId: event.payload.accountId,
          event: { type: 'characters.updated', data: {} },
        },
      ];
    }
    default:
      return [];
  }
}

/**
 * The open check as one member sees it: the members by position and class mark, and the member's own mark as `you`
 * (RDY-01, RDY-02). No account id and no name leaves the server.
 */
function readyCheckViewFor(payload: ReadyCheckChangedPayload, accountId: string) {
  return {
    id: payload.readyCheckId,
    mode: payload.mode,
    difficulty: payload.difficulty,
    deadline: payload.deadline,
    now: payload.serverNow,
    members: payload.members.map((other) => ({
      position: other.position,
      class: other.characterClass,
      level: other.level,
      accepted: other.accepted,
      you: other.accountId === accountId,
    })),
  };
}

/** A stream event id: `<outboxId>` for a durable event, `<outboxId>.<k>` for a transient one (AWS-39). */
export interface StreamId {
  readonly outboxId: bigint;
  readonly k: number;
}

const STREAM_ID_PATTERN = /^(\d+)(?:\.(\d+))?$/;

/** Parses an id the stream hub issued. Anything else, including a client's `Last-Event-ID`, is refused. */
export function parseStreamId(raw: string): Result<StreamId, 'invalid-stream-id'> {
  const match = STREAM_ID_PATTERN.exec(raw);
  if (match === null) {
    return err('invalid-stream-id');
  }
  return ok({ outboxId: BigInt(match[1] ?? '0'), k: Number(match[2] ?? '0') });
}

/**
 * Orders two stream ids by `(outboxId, k)`, so `12 < 12.1 < 12.2 < 13`. Callers parse untrusted input with
 * `parseStreamId` first; this function throws on a malformed id.
 */
export function compareStreamIds(a: string, b: string): number {
  const left = parseStreamId(a);
  const right = parseStreamId(b);
  if (!left.ok || !right.ok) {
    throw new RangeError('stream ids have the form <outboxId> or <outboxId>.<k>');
  }
  if (left.value.outboxId !== right.value.outboxId) {
    return left.value.outboxId < right.value.outboxId ? -1 : 1;
  }
  return Math.sign(left.value.k - right.value.k);
}
