import {
  err,
  ok,
  type AnyDomainEvent,
  type IdGenerator,
  type MatchFormedPayload,
  type MatchMember,
  type Result,
  type RoomMemberChange,
  type RoomStage,
} from '../../../shared-kernel/index.ts';
import { GameName, type GameDifficulty } from './game-name.ts';
import type { Observation } from './observation.ts';
import {
  acceptsJoin,
  capacityOf,
  modeOfActivity,
  type ListedActivity,
  type RoomListingFacts,
} from './room-listing.ts';

export type { RoomListingFacts } from './room-listing.ts';
import { parseTags, type RoomTag } from './room-tags.ts';

/** The room expires when the host has not created the game this long after the room entered `awaiting_host` (INV-07). */
export const AWAITING_HOST_EXPIRY_MS = 3 * 60 * 1000;

/** A member of a room: the match's member and whether the member's agent confirmed the current run (INV-06). */
export type RoomMember = MatchMember & {
  readonly confirmed: boolean;
  readonly elsewhere: boolean;
  /** Present and true only while the member's game is closed (GCM-01); absent otherwise. */
  readonly gameClosed?: boolean;
};

/** Stage change or assignment produced by the aggregate, with the events to write to the outbox. */
export interface RoomChange {
  readonly room: LobbyRoom;
  readonly events: readonly AnyDomainEvent[];
}

export type ObservationOutcome =
  | { readonly outcome: 'ignored' }
  | ({ readonly outcome: 'created' | 'confirmed' | 'active' | 'elsewhere' | 'returned' } & RoomChange);

/** Why a member's request to the room is refused. */
export type RoomRefusal = 'not-member' | 'not-host' | 'wrong-stage';

/** Why a join is refused (OPR-08): the room ended, the player is in it already, it is full, or it no longer takes joins. */
export type JoinRefusal = 'room-closed' | 'already-member' | 'room-full' | 'room-not-joinable';

/** How a room came to be: formed by a match (a ready check) or opened from the room list by its host (FR-37). */
export type RoomSource = 'match' | 'list';

/** What a host gives to open a room from the list (OPR-01); region, ladder and era come from the host's account and character. */
export interface OpenRoomInput {
  readonly hostAccountId: string;
  readonly hostCharacterId: string;
  readonly activity: ListedActivity;
  readonly difficulty: GameDifficulty;
  readonly tags: readonly string[];
  readonly region: RoomListingFacts['region'];
  readonly ladder: RoomListingFacts['ladder'];
  readonly era: RoomListingFacts['era'];
}

/** Stored state of a room, as `LobbyRoom.restore` takes it. The host is named explicitly and checked against the members. */
export interface RestoredRoomProps {
  readonly id: string;
  readonly matchId: string;
  readonly mode: 'pvp' | 'leveling';
  readonly activity: string;
  readonly difficulty: GameDifficulty;
  readonly hostAccountId: string;
  readonly stage: RoomStage;
  readonly currentRun: number;
  readonly gameName: GameName;
  readonly members: readonly MatchMember[];
  /** When the room entered `awaiting_host` for the current run: required in that stage, ignored in the others. */
  readonly awaitingSince?: Date | null;
  /** When the room opened (LBR-05: a room still `formed` 3 minutes after it opened expires). */
  readonly createdAt: Date;
  /** The listing facts; null or absent for a room opened before they were kept (RLS-01). */
  readonly listing?: RoomListingFacts | null;
  /** The predefined tags of a room opened from the list; absent on a room that has none. */
  readonly tags?: readonly RoomTag[];
  /** How the room came to be; absent means a match. */
  readonly source?: RoomSource;
  /** The name the next run will have, reserved when the current run opened; null or absent for a room that holds none. */
  readonly nextGameName?: GameName | null;
}

export interface LobbyRoomProps {
  readonly id: string;
  readonly matchId: string;
  readonly mode: 'pvp' | 'leveling';
  readonly activity: string;
  readonly difficulty: GameDifficulty;
  readonly stage: RoomStage;
  readonly currentRun: number;
  readonly gameName: GameName;
  readonly members: readonly RoomMember[];
  readonly awaitingSince: Date | null;
  readonly createdAt: Date;
  readonly listing: RoomListingFacts | null;
  readonly tags: readonly RoomTag[];
  readonly source: RoomSource;
  readonly nextGameName: GameName | null;
}

function withoutGameClosed<T extends MatchMember>(member: T): Omit<T, 'gameClosed'> {
  const copy: { -readonly [K in keyof T]: T[K] } = { ...member };
  delete copy.gameClosed;
  return copy;
}

function isTerminal(stage: RoomStage): boolean {
  return stage === 'closed' || stage === 'expired';
}

/**
 * A room the host creates in the game and the agents confirm (INV-06, INV-08), through the stages `formed`,
 * `awaiting_host`, `created`, `active`, `expired` and `closed`. The password is always empty. Every transition returns
 * the events to write; the aggregate reads no clock (`now` arrives as a parameter).
 */
export class LobbyRoom {
  readonly id: string;
  readonly matchId: string;
  readonly mode: 'pvp' | 'leveling';
  readonly activity: string;
  readonly difficulty: GameDifficulty;
  readonly stage: RoomStage;
  readonly currentRun: number;
  readonly gameName: GameName;
  readonly members: readonly RoomMember[];
  /** When the room entered `awaiting_host` for the current run; null in every other stage. */
  readonly awaitingSince: Date | null;
  /** When the room opened. */
  readonly createdAt: Date;
  /** Region, ladder, era and capacity (RLS-01); null on a room that predates them, which is never listed. */
  readonly listing: RoomListingFacts | null;
  /** The predefined tags the host put on the room (OPR-02); empty for a match's room. */
  readonly tags: readonly RoomTag[];
  /** Whether a match or the room list opened the room. */
  readonly source: RoomSource;
  /**
   * The name run n + 1 will have, drawn from the sequence when run n opened so the site can show it before the host starts
   * the run (room-screens RSC-13). Null when none is reserved and in a room that is over: a reserved number that is never
   * used leaves a gap in the sequence, which ADR 017 allows.
   */
  readonly nextGameName: GameName | null;
  readonly password = '' as const;

  private constructor(props: LobbyRoomProps) {
    this.id = props.id;
    this.matchId = props.matchId;
    this.mode = props.mode;
    this.activity = props.activity;
    this.difficulty = props.difficulty;
    this.stage = props.stage;
    this.currentRun = props.currentRun;
    this.gameName = props.gameName;
    this.members = props.members;
    this.awaitingSince = props.awaitingSince;
    this.createdAt = props.createdAt;
    this.listing = props.listing;
    this.tags = props.tags;
    this.source = props.source;
    this.nextGameName = props.nextGameName;
  }

  /** The account of the host: the member the room names as host (the lowest join order when none is named). */
  get hostAccountId(): string {
    const host = this.members.find((member) => member.role === 'host') ?? this.members[0];
    if (host === undefined) {
      throw new Error('a lobby room always has a member');
    }
    return host.accountId;
  }

  /**
   * The instant the room expires if the host has not created the game: 3 minutes after it entered `awaiting_host`, or
   * after it opened while it is still `formed` (LBR-05); null in every other stage.
   */
  get expiresAt(): Date | null {
    // `awaitingSince` is non-null only in `awaiting_host`: `restore` keeps it in no other stage and every stage change clears it
    if (this.awaitingSince !== null) {
      return new Date(this.awaitingSince.getTime() + AWAITING_HOST_EXPIRY_MS);
    }
    return this.stage === 'formed' ? new Date(this.createdAt.getTime() + AWAITING_HOST_EXPIRY_MS) : null;
  }

  /**
   * Opens the room for a match in stage `formed`, run 1. The match names its host (the teleporter of a leveling
   * group, the oldest ticket otherwise, queues QUE-12); a match that names none takes the lowest join order as host.
   * Emits `RoomAssignmentChanged` and `RoomStageChanged` (AD-039).
   */
  static fromMatch(
    match: MatchFormedPayload,
    n: number,
    ids: IdGenerator,
    now: Date,
    reservedN?: number,
  ): Result<RoomChange, 'unsupported-difficulty'> {
    const gameName = GameName.of(match.activity, match.difficulty, n);
    if (!gameName.ok) {
      return err('unsupported-difficulty');
    }
    // The next run's name is reserved with the first (room-screens RSC-13); the difficulty was checked just above.
    const reserved =
      reservedN === undefined ? null : GameName.of(match.activity, match.difficulty, reservedN);
    const ordered = [...match.members].sort((a, b) => a.joinOrder - b.joinOrder);
    const named = ordered.findIndex((member) => member.role === 'host');
    const hostIndex = named === -1 ? 0 : named;
    const assigned = ordered.map((member, index) => ({
      ...member,
      role: index === hostIndex ? ('host' as const) : ('member' as const),
    }));
    const room = new LobbyRoom({
      id: ids.next(),
      matchId: match.matchId,
      mode: match.mode,
      activity: match.activity,
      difficulty: match.difficulty,
      stage: 'formed',
      currentRun: 1,
      gameName: gameName.value,
      members: assigned.map((member) => ({ ...member, confirmed: false, elsewhere: false })),
      awaitingSince: null,
      createdAt: now,
      listing: {
        region: match.region,
        ladder: match.ladder,
        era: match.era,
        capacity: match.members.length,
      },
      tags: [],
      source: 'match',
      nextGameName: reserved?.ok === true ? reserved.value : null,
    });
    return ok({
      room,
      events: [
        {
          type: 'RoomAssignmentChanged',
          payload: { roomId: room.id, run: 1, expectedGameName: room.gameName.value, members: assigned },
        },
        { type: 'RoomStageChanged', payload: { roomId: room.id, stage: 'formed', members: room.members } },
      ],
    });
  }

  /**
   * Opens a room from the room list (FR-37): the host is its only member, `formed`, run 1, with the predefined tags the host
   * chose, the capacity of the activity and the game name `mm{activity}{difficulty}-{n}` (a duel is `pvp`, as a matched duel
   * is). The room is its own match: its `matchId` is its id. Emits `RoomAssignmentChanged` and `RoomStageChanged` as a match does.
   */
  static open(
    input: OpenRoomInput,
    n: number,
    ids: IdGenerator,
    now: Date,
    reservedN?: number,
  ): Result<RoomChange, 'unsupported-difficulty' | 'invalid-tags'> {
    const tags = parseTags(input.tags);
    if (!tags.ok) {
      return err('invalid-tags');
    }
    const mode = modeOfActivity(input.activity);
    const gameName = GameName.of(mode === 'pvp' ? 'pvp' : input.activity, input.difficulty, n);
    if (!gameName.ok) {
      return err('unsupported-difficulty');
    }
    // The next run's name is reserved with the first, as a match's room does (room-screens RSC-13).
    const reserved =
      reservedN === undefined
        ? null
        : GameName.of(mode === 'pvp' ? 'pvp' : input.activity, input.difficulty, reservedN);
    const id = ids.next();
    const host: RoomMember = {
      accountId: input.hostAccountId,
      characterId: input.hostCharacterId,
      joinOrder: 1,
      role: 'host',
      confirmed: false,
      elsewhere: false,
    };
    const room = new LobbyRoom({
      id,
      matchId: id,
      mode,
      activity: mode === 'pvp' ? 'pvp' : input.activity,
      difficulty: input.difficulty,
      stage: 'formed',
      currentRun: 1,
      gameName: gameName.value,
      members: [host],
      awaitingSince: null,
      createdAt: now,
      listing: {
        region: input.region,
        ladder: input.ladder,
        era: input.era,
        capacity: capacityOf(input.activity),
      },
      tags: tags.value,
      source: 'list',
      nextGameName: reserved?.ok === true ? reserved.value : null,
    });
    return ok({
      room,
      events: [
        {
          type: 'RoomAssignmentChanged',
          payload: { roomId: room.id, run: 1, expectedGameName: room.gameName.value, members: room.members },
        },
        { type: 'RoomStageChanged', payload: { roomId: room.id, stage: 'formed', members: room.members } },
      ],
    });
  }

  /**
   * Rebuilds a room from stored state (the Postgres repository's read path). Raises no event: the stored room already
   * had its events. Refuses state that breaks the aggregate's invariants: a run below 1, an `awaiting_host` room
   * without its start, members with a repeated account, and a host that is not the one member with role `host`
   * (every other member has role `member`).
   */
  static restore(props: RestoredRoomProps): Result<LobbyRoom, 'invalid-room'> {
    if (!Number.isInteger(props.currentRun) || props.currentRun < 1) {
      return err('invalid-room');
    }
    const awaitingSince = props.awaitingSince ?? null;
    if (props.stage === 'awaiting_host' && awaitingSince === null) {
      return err('invalid-room');
    }
    const members = [...props.members].sort((a, b) => a.joinOrder - b.joinOrder);
    // The host is the one member the match named (queues QUE-12), whatever its join order; every other member is a member.
    const hosts = members.filter((member) => member.role === 'host');
    const host = hosts[0];
    if (host === undefined || host.accountId !== props.hostAccountId) {
      return err('invalid-room');
    }
    if (members.some((member) => member !== host && member.role !== 'member')) {
      return err('invalid-room');
    }
    if (new Set(members.map((member) => member.accountId)).size !== members.length) {
      return err('invalid-room');
    }
    return ok(
      new LobbyRoom({
        id: props.id,
        matchId: props.matchId,
        mode: props.mode,
        activity: props.activity,
        difficulty: props.difficulty,
        stage: props.stage,
        currentRun: props.currentRun,
        gameName: props.gameName,
        members: members.map((member) => ({
          ...withoutGameClosed(member),
          confirmed: member.confirmed ?? false,
          elsewhere: member.elsewhere ?? false,
          ...(member.gameClosed === true ? { gameClosed: true } : {}),
        })),
        awaitingSince: props.stage === 'awaiting_host' ? awaitingSince : null,
        createdAt: props.createdAt,
        listing: props.listing ?? null,
        tags: props.tags ?? [],
        source: props.source ?? 'match',
        nextGameName: props.nextGameName ?? null,
      }),
    );
  }

  /**
   * The host's agent has fetched or received the assignment: `formed` becomes `awaiting_host`, and the 3 minutes of
   * INV-07 start at `now` (LBR-02). Any other account, any other stage and a repeat change nothing (null).
   */
  markAssignmentDelivered(accountId: string, now: Date): RoomChange | null {
    if (this.stage !== 'formed' || accountId !== this.hostAccountId) {
      return null;
    }
    return this.#stageChange({ stage: 'awaiting_host', awaitingSince: now });
  }

  /**
   * Applies a `GAME_NAME_SEEN` of this room for the current run with the expected game name (ignoring case); every
   * other observation is ignored (INV-06, INV-09):
   * - from the host while `formed` or `awaiting_host`: the room is `created` and the host is confirmed (a host who
   *   reads the name has the assignment, so `formed` needs no separate delivery);
   * - from another member while `created`: that member is confirmed, and the room is `active` once every member is.
   */
  observe(observation: Observation): ObservationOutcome {
    if (observation.type === 'OTHER_GAME_SEEN') {
      return this.#observeElsewhere(observation);
    }
    const matches =
      observation.roomId === this.id &&
      observation.type === 'GAME_NAME_SEEN' &&
      observation.run === this.currentRun &&
      this.gameName.matches(observation.value);
    if (!matches) {
      return { outcome: 'ignored' };
    }
    const seen = this.members.find((candidate) => candidate.accountId === observation.accountId);
    if (seen?.elsewhere === true || seen?.gameClosed === true) {
      // Back in the room's game (ARL-10, GCM-03): the member is confirmed again. No stage moves.
      return this.#lift(seen.accountId);
    }
    const isHost = observation.accountId === this.hostAccountId;
    if (isHost && (this.stage === 'formed' || this.stage === 'awaiting_host')) {
      const change = this.#stageChange({
        stage: 'created',
        awaitingSince: null,
        confirm: observation.accountId,
      });
      return { outcome: 'created', ...change };
    }
    if ((this.stage !== 'created' && this.stage !== 'active') || isHost) {
      // The host was confirmed when the room was created: a repeat sighting of the host changes nothing.
      return { outcome: 'ignored' };
    }
    const member = this.members.find((candidate) => candidate.accountId === observation.accountId);
    if (member === undefined || member.confirmed) {
      return { outcome: 'ignored' };
    }
    const confirmed = this.#with({
      members: this.members.map((candidate) =>
        candidate === member ? { ...candidate, confirmed: true } : candidate,
      ),
    });
    const memberEvent = confirmed.#memberEvent('confirmed', member.accountId);
    // A member who joined an `active` leveling room is confirmed without moving the stage (OPR-09).
    if (this.stage === 'active' || !confirmed.readyToStart) {
      return { outcome: 'confirmed', room: confirmed, events: [memberEvent] };
    }
    const active = confirmed.#with({ stage: 'active' });
    return { outcome: 'active', room: active, events: [memberEvent, active.#stageEvent()] };
  }

  /**
   * An `OTHER_GAME_SEEN` of this room's current run from a confirmed member whose game is `created` or `active`: the
   * member is elsewhere (ARL-10). Any other case changes nothing, and the stage never moves (INV-06 untouched).
   */
  #observeElsewhere(observation: Observation): ObservationOutcome {
    const member = this.members.find((candidate) => candidate.accountId === observation.accountId);
    const live = this.stage === 'created' || this.stage === 'active';
    if (
      observation.roomId !== this.id ||
      observation.run !== this.currentRun ||
      !live ||
      member === undefined ||
      !member.confirmed ||
      member.elsewhere
    ) {
      return { outcome: 'ignored' };
    }
    return this.#setElsewhere(member.accountId, true);
  }

  #setElsewhere(accountId: string, elsewhere: boolean): ObservationOutcome {
    const room = this.#with({
      members: this.members.map((member) =>
        member.accountId === accountId ? { ...member, elsewhere } : member,
      ),
    });
    return {
      outcome: elsewhere ? 'elsewhere' : 'returned',
      room,
      events: [room.#memberEvent(elsewhere ? 'elsewhere' : 'returned', accountId)],
    };
  }

  /** The member is back in the room's game: both the "elsewhere" and the "game closed" marks go (ARL-10, GCM-03). */
  #lift(accountId: string): ObservationOutcome {
    const room = this.#with({
      members: this.members.map((member) =>
        member.accountId === accountId ? { ...withoutGameClosed(member), elsewhere: false } : member,
      ),
    });
    return { outcome: 'returned', room, events: [room.#memberEvent('returned', accountId)] };
  }

  /**
   * The member's agent reports the game not running: a confirmed member of a `created` or `active` room is marked game closed
   * and the site shows it instead of the confirmation (GCM-01). The stage, host, ready check and run never move (GCM-04), and
   * a repeat, an unconfirmed member, a stranger or a room in any other stage changes nothing (null). Only the member's agent
   * reading the room's game name again lifts the mark (`observe`, GCM-03).
   */
  gameStopped(accountId: string): RoomChange | null {
    const member = this.members.find((candidate) => candidate.accountId === accountId);
    const live = this.stage === 'created' || this.stage === 'active';
    if (!live || member === undefined || !member.confirmed || member.gameClosed) {
      return null;
    }
    const room = this.#with({
      members: this.members.map((candidate) =>
        candidate === member ? { ...candidate, gameClosed: true } : candidate,
      ),
    });
    return { room, events: [room.#memberEvent('game_closed', accountId)] };
  }

  /**
   * Expires a room that is still `awaiting_host` once 3:00.000 have passed since it entered that stage, or still
   * `formed` once 3:00.000 have passed since it opened (LBR-05).
   */
  expireIfDue(now: Date): RoomChange | null {
    const due = this.expiresAt;
    if (due === null || now.getTime() < due.getTime()) {
      return null;
    }
    return this.#stageChange({ stage: 'expired', awaitingSince: null });
  }

  /**
   * The host opens the next run of an `active` room with `nextName`: run n + 1, confirmations cleared, back to
   * `awaiting_host` with the 3 minutes starting at `now` (LBR-06). `reserveAfter` is the name reserved for the run after it
   * (null when none is).
   */
  openNextRun(
    by: string,
    nextName: GameName,
    now: Date,
    reserveAfter: GameName | null = null,
  ): Result<RoomChange, RoomRefusal> {
    const refusal = this.nextRunRefusal(by);
    if (refusal !== null) {
      return err(refusal);
    }
    const room = this.#with({
      stage: 'awaiting_host',
      currentRun: this.currentRun + 1,
      gameName: nextName,
      nextGameName: reserveAfter,
      awaitingSince: now,
      members: this.members.map((member) => ({
        ...withoutGameClosed(member),
        confirmed: false,
        elsewhere: false,
      })),
    });
    return ok({
      room,
      events: [
        {
          type: 'RoomRunOpened',
          payload: {
            roomId: room.id,
            run: room.currentRun,
            expectedGameName: room.gameName.value,
            members: room.members,
          },
        },
        room.#stageEvent(),
      ],
    });
  }

  /**
   * Whether the room may be `active` (INV-06 as revised, OPR-10): every member is confirmed and, for a room opened from the
   * list, it holds at least two members and, in PvP, every slot is taken. A room a match formed keeps the rule it had: every
   * member confirmed (it is full from the start).
   */
  get readyToStart(): boolean {
    if (!this.members.every((member) => member.confirmed)) {
      return false;
    }
    if (this.source === 'match') {
      return true;
    }
    const full = this.listing !== null && this.members.length >= this.listing.capacity;
    return this.members.length >= 2 && (this.mode === 'leveling' || full);
  }

  /**
   * A player joins directly (FR-26, OPR-06): added after the last member, not confirmed, with no ready check. The stage never
   * moves: a `created` room stays `created` and an `active` leveling room stays `active` (OPR-09). Refused, in this order,
   * when the room ended, the player is in it, it is full, or it is a PvP room already `active`. Emits the member change and
   * the assignment of the current run, so the joiner's agent learns which game to look for (OPR-11).
   */
  join(accountId: string, characterId: string): Result<RoomChange, JoinRefusal> {
    if (isTerminal(this.stage)) {
      return err('room-closed');
    }
    if (this.members.some((member) => member.accountId === accountId)) {
      return err('already-member');
    }
    if (this.listing === null) {
      return err('room-not-joinable');
    }
    const facts = {
      mode: this.mode,
      stage: this.stage,
      members: this.members.length,
      capacity: this.listing.capacity,
    };
    if (facts.members >= facts.capacity) {
      return err('room-full');
    }
    if (!acceptsJoin(facts)) {
      return err('room-not-joinable');
    }
    const joinOrder = Math.max(...this.members.map((member) => member.joinOrder)) + 1;
    const room = this.#with({
      members: [
        ...this.members,
        { accountId, characterId, joinOrder, role: 'member', confirmed: false, elsewhere: false },
      ],
    });
    return ok({
      room,
      events: [
        room.#memberEvent('joined', accountId),
        {
          type: 'RoomAssignmentChanged',
          payload: {
            roomId: room.id,
            run: room.currentRun,
            expectedGameName: room.gameName.value,
            members: room.members,
          },
        },
      ],
    });
  }

  /**
   * A member leaves. The host role passes to the remaining member with the lowest join order (LBR-07); the last
   * member to leave closes the room and stays listed as its member. A room that is `created` becomes `active` when the
   * members left are all confirmed.
   */
  leave(accountId: string): Result<RoomChange, RoomRefusal> {
    const refusal = this.#refusal(accountId, { host: false });
    if (refusal !== null) {
      return err(refusal);
    }
    const remaining = this.members.filter((member) => member.accountId !== accountId);
    if (remaining.length === 0) {
      const closed = this.#with({ stage: 'closed', awaitingSince: null, nextGameName: null });
      return ok({
        room: closed,
        events: [closed.#memberEvent('left', accountId), closed.#stageEvent()],
      });
    }
    const wasHost = accountId === this.hostAccountId;
    const successor = wasHost ? remaining[0] : undefined;
    let room = this.#with({
      members: remaining.map((member) =>
        successor !== undefined && member.accountId === successor.accountId
          ? { ...member, role: 'host' as const }
          : member,
      ),
    });
    const events: AnyDomainEvent[] = [room.#memberEvent('left', accountId)];
    if (successor !== undefined) {
      events.push(room.#memberEvent('host_changed', successor.accountId));
    }
    if (room.stage === 'created' && room.readyToStart) {
      room = room.#with({ stage: 'active' });
      events.push(room.#stageEvent());
    }
    return ok({ room, events });
  }

  /** The host closes the room; every member is released (LBR-09). */
  close(by: string): Result<RoomChange, RoomRefusal> {
    const refusal = this.#refusal(by, { host: true });
    if (refusal !== null) {
      return err(refusal);
    }
    return ok(this.#stageChange({ stage: 'closed', awaitingSince: null }));
  }

  /**
   * Why `by` cannot open the next run now, or null when they can: not a member, not the host, or the room is not `active`.
   * The use case asks before it draws a number from the sequence, so a refused request spends none.
   */
  nextRunRefusal(by: string): RoomRefusal | null {
    const refusal = this.#refusal(by, { host: true });
    if (refusal !== null) {
      return refusal;
    }
    return this.stage === 'active' ? null : 'wrong-stage';
  }

  /** Refuses an account that is no member, a non-host where the host is required, and a room that is over. */
  #refusal(accountId: string, need: { readonly host: boolean }): RoomRefusal | null {
    if (!this.members.some((member) => member.accountId === accountId)) {
      return 'not-member';
    }
    if (need.host && accountId !== this.hostAccountId) {
      return 'not-host';
    }
    return isTerminal(this.stage) ? 'wrong-stage' : null;
  }

  #stageEvent(): AnyDomainEvent {
    return {
      type: 'RoomStageChanged',
      payload: { roomId: this.id, stage: this.stage, members: this.members },
    };
  }

  #memberEvent(change: RoomMemberChange, accountId: string): AnyDomainEvent {
    return {
      type: 'RoomMemberChanged',
      payload: { roomId: this.id, change, accountId, members: this.members },
    };
  }

  #stageChange(next: {
    readonly stage: RoomStage;
    readonly awaitingSince: Date | null;
    readonly confirm?: string;
  }): RoomChange {
    const room = this.#with({
      stage: next.stage,
      awaitingSince: next.awaitingSince,
      // A room that is over holds no reservation (room-screens RSC-27).
      nextGameName: isTerminal(next.stage) ? null : this.nextGameName,
      members: this.members.map((member) =>
        member.accountId === next.confirm ? { ...member, confirmed: true } : member,
      ),
    });
    return { room, events: [room.#stageEvent()] };
  }

  #with(changes: Partial<LobbyRoomProps>): LobbyRoom {
    return new LobbyRoom({
      id: this.id,
      matchId: this.matchId,
      mode: this.mode,
      activity: this.activity,
      difficulty: this.difficulty,
      stage: this.stage,
      currentRun: this.currentRun,
      gameName: this.gameName,
      members: this.members,
      awaitingSince: this.awaitingSince,
      createdAt: this.createdAt,
      listing: this.listing,
      tags: this.tags,
      source: this.source,
      nextGameName: this.nextGameName,
      ...changes,
    });
  }
}
