import type { CharacterClassName, RoomStage, Transaction } from '../../../shared-kernel/index.ts';
import type { GameDifficulty } from '../domain/game-name.ts';
import type { LobbyRoom } from '../domain/lobby-room.ts';
import type { Observation } from '../domain/observation.ts';
import type { FitCharacter } from '../domain/room-fit.ts';
import type { RoomListing } from '../domain/room-listing.ts';

export interface LobbyRoomRepository {
  insert(tx: Transaction, room: LobbyRoom): Promise<void>;
  save(tx: Transaction, room: LobbyRoom): Promise<void>;
  findById(roomId: string): Promise<LobbyRoom | null>;
  findByMatchId(matchId: string): Promise<LobbyRoom | null>;
  /** The room of the account with the highest game name number: the newest one (AWS-25, design.md § Lobby Room). */
  findNewestByAccount(accountId: string): Promise<LobbyRoom | null>;
  /** The instant the room opened (`lobby.rooms.created_at`), or undefined for an unknown room. */
  openedAt(roomId: string): Promise<Date | undefined>;
  /** Every room that is neither `closed` nor `expired`: the timers' sweep (LBR-05, LBR-08). */
  findOpen(): Promise<LobbyRoom[]>;
  /** The room's runs, oldest first (the run history of the site's panel). */
  runsOf(roomId: string): Promise<readonly RoomRunRecord[]>;
}

/** One run of a room: its number, game name and the instant it opened (`lobby.runs.opened_at`). */
export interface RoomRunRecord {
  readonly run: number;
  readonly gameName: string;
  readonly openedAt: Date;
}

/**
 * Whether a member is still there, as the Lobby Room reads it from the Agents module and the stream hub (FR-32): since
 * when the member's agent has been offline and since when the member's site stream has been closed. Implemented in
 * `main/`.
 */
export interface MemberConnectivity {
  /** The instant the account's agent went offline, or null when it is online or the account has no agent. */
  agentOfflineSince(accountId: string): Promise<Date | null>;
  /** The instant the account's last site stream closed, or null when one is open or none was ever opened. */
  siteStreamClosedSince(accountId: string): Date | null;
}

/**
 * The class and level of a member's character, for the room panel, and its name, for matching a chat sighting (SNM-03).
 * Implemented in `main/` over Identity. The name is read for one request and never stored, logged or put in a view.
 */
export interface RoomCharacters {
  /** The names of these members' characters, in one query and in the order given; `null` where there is none. */
  namesOf(
    members: readonly { readonly accountId: string; readonly characterId: string }[],
  ): Promise<(string | null)[]>;
  characterOf(
    accountId: string,
    characterId: string,
  ): Promise<{ readonly characterClass: CharacterClassName; readonly level: number } | null>;
}

/**
 * The W3C traceparent of the match that opened each room (RTL-01, RTL-08). Internal: it is read by the observation span
 * and never sent in a view or an event (RTL-07). The domain `LobbyRoom` holds no trace field.
 */
export interface RoomTraceContexts {
  /** Stores the traceparent of the span that opened the room, in the transaction that inserts the room. */
  record(tx: Transaction, roomId: string, traceparent: string): Promise<void>;
  /** The stored traceparent, or null for a room with none or an unknown room. */
  find(roomId: string): Promise<string | null>;
}

export interface ObservationRepository {
  /** True when this agent already stored an observation with this idempotency key (INV-09). */
  exists(agentId: string, idempotencyKey: string): Promise<boolean>;
  insert(tx: Transaction, observation: Observation): Promise<void>;
}

/** Hands out the next game name number (Postgres `lobby.game_name_seq` in production). */
export interface GameNameSequence {
  next(): Promise<number>;
}

/** Room metrics the use cases report (OBS-34). The OpenTelemetry adapter lives in `adapters/telemetry`. */
export interface RoomMetrics {
  /** The seconds a room spent in `stage` before it left it, with the bounded attributes of the room (`room.stage_duration`). */
  stageLeft(stage: RoomStage, difficulty: GameDifficulty, mode: 'pvp' | 'leveling', seconds: number): void;
  /** A room reached `closed` or `expired` (`d2r.room.final_stage`). */
  finalStage(stage: 'closed' | 'expired', difficulty: GameDifficulty, mode: 'pvp' | 'leveling'): void;
  /** The seconds a room took from opening to its first `active` (`d2r.room.time_to_active`). */
  timeToActive(difficulty: GameDifficulty, mode: 'pvp' | 'leveling', seconds: number): void;
  /** A room opened, from a match or from the room list (`d2r.rooms.opened`, open-rooms OPR-14). */
  opened(source: 'match' | 'list'): void;
  /** A join was refused for this reason (`d2r.rooms.join_refused`, open-rooms OPR-14). */
  joinRefused(reason: string): void;
}

/** The rooms the list shows, read in one statement (room-list design.md § Data). Implemented over Postgres. */
export interface RoomListReader {
  /** The live platform rooms of a region that have a free slot, oldest first, as list rows. */
  listLive(region: 'americas' | 'europe' | 'asia'): Promise<RoomListing[]>;
}

/** The region of an account's room list (room-list D-02). Implemented in `main/` over Identity. */
export interface AccountRegions {
  /** The account's region, or null when the account does not exist. */
  regionOf(accountId: string): Promise<'americas' | 'europe' | 'asia' | null>;
}

/**
 * The facts of the player's character that decide whether it fits a room (room-list D-03, D-04). Implemented in `main/`
 * over Identity. Null when the account holds no such character.
 */
export interface CharacterEligibility {
  characterOf(accountId: string, characterId: string): Promise<FitCharacter | null>;
}

/** The room list's metric (room-list RLS-16): changes sent to watchers, by kind. The OpenTelemetry adapter lives in `adapters/telemetry`. */
export interface RoomListMetrics {
  /** `count` rooms were sent as `kind` in one window (`d2r.room_list.changes`). */
  changes(kind: 'added' | 'changed' | 'removed', count: number): void;
}

/** Why an account may not enter a room at all (INV-03, FR-31): the same three checks queueing makes, in the same order. */
export type AccountRefusal = 'not-linked' | 'agent-offline' | 'site-not-open';

/**
 * What an account must be, to create or join a room, besides its character: a linked Battle.net account, an online paired
 * agent and an open site stream (INV-03), and not in an open ready check (INV-04). Implemented in `main/` over Identity,
 * Agents, the stream hub and Matchmaking, the three ports the queue uses.
 */
export interface RoomEntryChecks {
  /** The first failing check in the order `not-linked`, `agent-offline`, `site-not-open`, or null when all pass. */
  accountRefusal(accountId: string): Promise<AccountRefusal | null>;
  /** Whether the account is a member of an open ready check. */
  inReadyCheck(accountId: string): Promise<boolean>;
}

/** What Lobby Room may ask of the queue while it holds Matchmaking's lock (open-rooms OPR-04, INV-04). */
export interface QueueTools {
  /** Removes the account's waiting ticket, if it has one; a no-op otherwise. */
  leaveQueueOf(accountId: string): Promise<void>;
  /** Whether the account is a member of an open ready check. */
  inReadyCheck(accountId: string): Promise<boolean>;
}

/**
 * What creating or joining a room does to a quick-match ticket (INV-04 as revised). The work runs under Matchmaking's own lock,
 * the one a queue join and the matcher run under, so a room and a ticket or a ready check of one account never exist together.
 * Implemented in `main/` over Matchmaking.
 */
export interface QueueExit {
  exclusive<T>(work: (queue: QueueTools) => Promise<T>): Promise<T>;
}

/** The instants an account created a room, for the creation limit (OPR-04). In memory, ADR 006. */
export interface RoomCreationLimits {
  /** The creations of the account the limit still counts; older ones may be forgotten. */
  timestamps(accountId: string): Promise<readonly Date[]>;
  record(accountId: string, at: Date): Promise<void>;
}
