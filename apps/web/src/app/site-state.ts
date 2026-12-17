// Applies one live stream event to the site state. Pure: the App owns the state and this computes the next one.
import type {
  AgentView,
  SiteMember,
  QueueTicketView,
  ReadyCheckResolved,
  ReadyCheckView,
  RoomView,
  SiteStreamEvent,
} from '@d2rmm/contracts';
import { screenOf } from '../features/lobby-room/room-logic.ts';
import type { RoomMemberShown, RoomShown } from '../features/lobby-room/room-shown.ts';

/**
 * Why a queue ticket left the queue, as the page may tell the player (QUE-14, QMT-05); null when nothing is shown. `left-by-player`
 * is the stream's answer for the player's own leave and for joining or creating a room (INV-04): the page tells them apart by
 * whether it asked for the leave itself.
 */
export type SiteNotice = 'agent-offline' | 'agent-revoked' | 'site-closed' | 'left-by-player' | null;

/** How the last ready check ended, as the stream said it, and whether the player had accepted by then (QMT-07). */
export interface ReadyOutcome {
  readonly id: string;
  readonly outcome: ReadyCheckResolved['outcome'];
  readonly acceptedByYou: boolean;
}

interface SiteView {
  agent: AgentView | null;
  room: RoomShown | null;
  /** The signed-in account: a `left` event about it clears the room. */
  session?: { accountId: string } | null;
  /** The player's waiting ticket, or null when not queued (QUE-15). */
  queue?: QueueTicketView | null;
  /** Why the last ticket left the queue, when the player should be told (QUE-14); null otherwise. */
  queueNotice?: SiteNotice;
  /** The open ready check the player is in, or null (RDY-01 … RDY-03). */
  readyCheck?: ReadyCheckView | null;
  /** How the last ready check ended, until the player dismisses it or the next check opens (QMT-07). */
  readyOutcome?: ReadyOutcome | null;
}

/** True when the room has ended (`closed` or `expired`): the player is free of it and has no open room (ERL-01, INV-04). */
export function isEndedRoom(room: RoomShown | null): boolean {
  if (room === null) return false;
  const screen = screenOf(room.stage, room.run);
  return screen === 'expired' || screen === 'closed';
}

/** The room list shows to a signed-in player with no room, or whose newest room is ended (ERL-01, D1). */
export function roomListShown(signedIn: boolean, ready: boolean, room: RoomShown | null): boolean {
  return signedIn && ready && (room === null || isEndedRoom(room));
}

/** The room the API read, as the panel shows it. */
export function shownRoom(view: RoomView): RoomShown {
  return {
    roomId: view.roomId,
    gameName: view.expectedGameName,
    stage: view.stage,
    run: view.run,
    members: view.members.map((member) => ({
      accountId: member.accountId,
      joinOrder: member.joinOrder,
      role: member.role,
      confirmed: member.confirmed ?? false,
      elsewhere: member.elsewhere ?? false,
      gameClosed: member.gameClosed ?? false,
      class: member.class,
      level: member.level,
    })),
    runs: view.runs.map((run) => ({ run: run.run, gameName: run.gameName, openedAt: run.openedAt })),
    nextGameName: view.nextGameName,
    openedAt: view.openedAt,
    activity: view.activity,
    difficulty: view.difficulty,
    expiresAt: view.expiresAt,
    serverNow: view.serverNow,
  };
}

/**
 * Takes a fresh read of the room into the room the events built (RSC-07, RSC-24). A read carries what events do not: the
 * activity and difficulty, the expiry and the server's time, the members' class and level. The members' marks and the
 * room's activity and difficulty never change within a room, so they are taken from any read of it. The expiry and the
 * server's time belong to the stage and run the read saw: they are taken only when the events reached the same stage and
 * run, and otherwise the room stays as the events left it (the newer event asked for a read of its own).
 */
export function mergeRoomRead(current: RoomShown, view: RoomShown): RoomShown {
  if (current.roomId !== view.roomId) {
    return current;
  }
  const marks = new Map(view.members.map((member) => [member.accountId, member]));
  const members = current.members.map((member) => {
    const mark = marks.get(member.accountId);
    return mark === undefined ? member : { ...member, class: mark.class, level: mark.level };
  });
  if (current.stage !== view.stage || current.run !== view.run) {
    return { ...current, activity: view.activity, difficulty: view.difficulty, members };
  }
  return { ...view, members };
}

/** The time of a room an event announced before any read: nothing counts down from it, because no expiry is known. */
const UNREAD_AT = new Date(0).toISOString();

/** The members an event lists, each keeping the class and level already read for it (events carry neither). */
function withMarks(known: readonly RoomMemberShown[], listed: readonly SiteMember[]): RoomMemberShown[] {
  return listed.map((member) => {
    const before = known.find((candidate) => candidate.accountId === member.accountId);
    return {
      accountId: member.accountId,
      joinOrder: member.joinOrder,
      role: member.role,
      confirmed: member.confirmed ?? false,
      elsewhere: member.elsewhere ?? false,
      gameClosed: member.gameClosed ?? false,
      class: before?.class ?? null,
      level: before?.level ?? null,
    };
  });
}

export function applyStreamEvent<S extends SiteView>(state: S, event: SiteStreamEvent): S {
  switch (event.type) {
    case 'agent.presence_changed': {
      const { agentId, online, gameRunning, screen } = event.data;
      const lastSeenAt = state.agent?.status === 'paired' ? state.agent.lastSeenAt : null;
      return { ...state, agent: { status: 'paired', agentId, online, gameRunning, screen, lastSeenAt } };
    }
    case 'room.assigned':
      // A newer assignment replaces the room on screen; a fresh room starts "Formed" (LBR-01). The panel reads the
      // members' class and level on the next read.
      return {
        ...state,
        room: {
          roomId: event.data.roomId,
          gameName: event.data.expectedGameName,
          stage: 'formed',
          run: event.data.run,
          members: withMarks([], event.data.members),
          runs: [{ run: event.data.run, gameName: event.data.expectedGameName }],
          expiresAt: null,
          serverNow: UNREAD_AT,
          nextGameName: null,
          openedAt: UNREAD_AT,
        },
      };
    case 'room.stage_changed':
      return state.room !== null && state.room.roomId === event.data.roomId
        ? {
            ...state,
            room: {
              ...state.room,
              stage: event.data.stage,
              // Only `formed` and `awaiting_host` have an expiry (LBR-05) and an event does not carry it: none is shown
              // until the room is read again, which the App asks for when the new stage has one (RSC-07).
              expiresAt: null,
              // An empty list is "no mark changed": the API lists the members only for the stages that need them (SBG-02).
              members:
                event.data.members.length === 0
                  ? state.room.members
                  : withMarks(state.room.members, event.data.members),
            },
          }
        : state;
    // The host opened the next run (LBR-06): the new name and run join the history; nobody is confirmed for it yet.
    case 'room.run_opened': {
      const { room } = state;
      if (room === null || room.roomId !== event.data.roomId) {
        return state;
      }
      const runs = room.runs.some((known) => known.run === event.data.run)
        ? room.runs
        : [...room.runs, { run: event.data.run, gameName: event.data.expectedGameName }];
      return {
        ...state,
        room: {
          ...room,
          gameName: event.data.expectedGameName,
          run: event.data.run,
          runs,
          // A new run waits for its game for 3 minutes from now; the room is read again for the exact instant (RSC-07).
          expiresAt: null,
          members: withMarks(room.members, event.data.members),
        },
      };
    }
    // A member confirmed, left, or the host changed (LBR-04, LBR-07): the room lists the members after the change. The
    // player's own departure clears the room.
    case 'room.member_changed': {
      const { room } = state;
      if (room === null || room.roomId !== event.data.roomId) {
        return state;
      }
      if (event.data.change === 'left' && event.data.accountId === state.session?.accountId) {
        return { ...state, room: null };
      }
      return { ...state, room: { ...room, members: withMarks(room.members, event.data.members) } };
    }
    // The character list refetches on this event; the presence and room state do not change.
    case 'characters.updated':
      return state;
    case 'queue.updated': {
      const { data } = event;
      if (data.status === 'waiting') {
        return { ...state, queue: data, queueNotice: null };
      }
      // A match is not news to the player; the other reasons are (QUE-14, QMT-05).
      const notice = data.reason === 'matched' ? null : data.reason;
      return { ...state, queue: null, queueNotice: notice };
    }
    // The check opens for the group (RDY-01); an acceptance replaces its view (RDY-02); its end clears it (RDY-03 … RDY-05).
    case 'ready_check.started':
      return { ...state, readyCheck: event.data, readyOutcome: null };
    case 'ready_check.updated':
      return state.readyCheck?.id === event.data.id ? { ...state, readyCheck: event.data } : state;
    case 'ready_check.resolved':
      return state.readyCheck?.id === event.data.id
        ? {
            ...state,
            readyCheck: null,
            readyOutcome: {
              id: event.data.id,
              outcome: event.data.outcome,
              acceptedByYou: state.readyCheck.members.some((member) => member.you && member.accepted),
            },
          }
        : state;
    // The room list's events (room-list RLS-11, RLS-12) arrive only on a stream opened with `rooms=1`, which no screen opens
    // yet: the list screen (room-list-screen) reads them. Until then they change nothing.
    case 'rooms.snapshot':
    case 'rooms.changed':
      return state;
  }
}
