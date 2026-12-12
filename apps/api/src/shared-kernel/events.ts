// Event and persistence ports shared by the modules and the platform (design.md § Shared kernel additions).
// Types only: the implementations live in platform/ (Postgres outbox and unit of work, in-memory bus).

/** Room stages of the glossary (`RoomStage`). */
export type RoomStage = 'formed' | 'awaiting_host' | 'created' | 'active' | 'closed' | 'expired';

/** Role of a member of a room or a match (glossary `Host`). */
export type MemberRole = 'host' | 'member';

/** A member of a match or a room, as docs/domain/events.md lists it. */
export interface MatchMember {
  readonly accountId: string;
  readonly characterId: string | null;
  readonly joinOrder: number;
  readonly role: MemberRole;
  /** The team of a 2v2 member (QUE-12); absent in every other group. */
  readonly team?: 'a' | 'b';
  /** Whether this member's agent confirmed the current run's game name (INV-06); present in a room's members only. */
  readonly confirmed?: boolean;
  /** Whether this member's agent saw the member in another game for the current run (ARL-10); present in a room's members only. */
  readonly elsewhere?: boolean;
  /** Whether this member's agent reported the game not running and the member was not read in the room's game since (GCM-01); present in a room's members only. */
  readonly gameClosed?: boolean;
}

/** A domain event: its type name and its payload. */
export interface DomainEvent<T extends string = string, P = unknown> {
  readonly type: T;
  readonly payload: P;
}

export interface MatchFormedPayload {
  readonly matchId: string;
  readonly mode: 'pvp' | 'leveling';
  readonly activity: string;
  readonly difficulty: 'normal' | 'nightmare' | 'hell';
  readonly region: 'americas' | 'europe' | 'asia';
  readonly ladder: 'sc-ladder' | 'sc-nonladder' | 'hc-ladder' | 'hc-nonladder';
  readonly era: 'lod' | 'rotw' | 'classic';
  readonly members: readonly MatchMember[];
}

export interface RoomAssignmentChangedPayload {
  readonly roomId: string;
  readonly run: number;
  readonly expectedGameName: string;
  readonly members: readonly MatchMember[];
}

export interface RoomStageChangedPayload {
  readonly roomId: string;
  readonly stage: RoomStage;
  readonly members: readonly MatchMember[];
}

/** The new run of an active room: its name and the cleared confirmations (LBR-06). */
export interface RoomRunOpenedPayload {
  readonly roomId: string;
  readonly run: number;
  readonly expectedGameName: string;
  readonly members: readonly MatchMember[];
}

/** What changed about a member of a room: confirmed, left (and the room's members after it), or the host changed. */
export type RoomMemberChange =
  'confirmed' | 'left' | 'host_changed' | 'elsewhere' | 'returned' | 'joined' | 'game_closed';

export interface RoomMemberChangedPayload {
  readonly roomId: string;
  readonly change: RoomMemberChange;
  /** The member the change is about. */
  readonly accountId: string;
  /** The members after the change; a member who left is not among them (the projection also tells that member). */
  readonly members: readonly MatchMember[];
}

export interface AgentPresenceChangedPayload {
  readonly agentId: string;
  readonly accountId: string;
  readonly online: boolean;
  readonly gameRunning: boolean;
  readonly screen: 'UNKNOWN' | 'CHARACTER_SELECT' | 'IN_GAME' | 'AUTOMAP_OPEN';
}

export interface AgentRevokedPayload {
  readonly agentId: string;
  readonly accountId: string;
}

export interface CharactersRecordedPayload {
  readonly accountId: string;
}

/** Why a ticket left the queue without a match (QUE-13, QUE-14); a match is `matched`. */
export type QueueLeaveReason =
  'left-by-player' | 'matched' | 'agent-offline' | 'agent-revoked' | 'site-closed';

/** The options a ticket was joined with (QUE-01, QUE-02), as the site shows them. */
export type QueueOptionsSnapshot =
  | {
      readonly mode: 'pvp';
      readonly characterId: string;
      readonly difficulty: 'normal' | 'nightmare' | 'hell';
      readonly region: 'americas' | 'europe' | 'asia';
      readonly format: 'duel' | '2v2' | 'arena';
      readonly rules: 'gm' | 'bm';
    }
  | {
      readonly mode: 'leveling';
      readonly characterId: string;
      readonly difficulty: 'normal' | 'nightmare' | 'hell';
      readonly region: 'americas' | 'europe' | 'asia';
      readonly activity: 'baal' | 'chaos' | 'cows' | 'tz' | 'heralds';
      readonly role: 'teleporter' | 'bo' | 'killer' | 'leech';
      readonly minLevel: number;
    };

/** A waiting ticket as the site shows it (contract `QueueTicketView`). */
export interface QueueTicketSnapshot {
  readonly id: string;
  readonly status: 'waiting';
  readonly mode: 'pvp' | 'leveling';
  readonly options: QueueOptionsSnapshot;
  readonly joinedAt: string;
  readonly band: { readonly low: number; readonly high: number } | null;
  readonly poolSize: number;
}

export interface QueueUpdatedPayload {
  readonly accountId: string;
  readonly update: QueueTicketSnapshot | { readonly status: 'left'; readonly reason: QueueLeaveReason };
}

/** One member of an open ready check, as the transient events carry it (RDY-01, RDY-02): the marks, never a name. */
export interface ReadyCheckMemberSnapshot {
  readonly accountId: string;
  /** The member's place in the join order, from 1 (RDY-02: by position, not name). */
  readonly position: number;
  readonly characterClass: CharacterClassName;
  readonly level: number;
  readonly accepted: boolean;
}

/** The character classes of D2R (the contract's `CharacterClass`). */
export type CharacterClassName =
  'amazon' | 'assassin' | 'barbarian' | 'druid' | 'necromancer' | 'paladin' | 'sorceress' | 'warlock';

/** The state of an open ready check, sent to each member's streams with the member's own `you` flag (RDY-01, RDY-02). */
export interface ReadyCheckChangedPayload {
  readonly readyCheckId: string;
  readonly mode: 'pvp' | 'leveling';
  readonly difficulty: 'normal' | 'nightmare' | 'hell';
  readonly deadline: string;
  /** The server's clock when the state was read or changed: the site counts down from it, not from its own clock (RDY-11). */
  readonly serverNow: string;
  readonly members: readonly ReadyCheckMemberSnapshot[];
}

/** How a ready check ended, and the accounts it was for (RDY-03 … RDY-05). */
export interface ReadyCheckResolvedPayload {
  readonly readyCheckId: string;
  readonly outcome: 'accepted' | 'declined' | 'timed-out';
  readonly accountIds: readonly string[];
}

/** One room of the list as an event carries it: facts and counts only (room-list RLS-10). */
export interface ListedRoomPayload {
  readonly id: string;
  readonly origin: 'platform';
  readonly gameName: string;
  readonly activity: 'baal' | 'chaos' | 'cows' | 'tz' | 'heralds' | 'duel1v1' | 'duel2v2' | 'arena6';
  readonly difficulty: 'normal' | 'nightmare' | 'hell';
  readonly ladder: 'ladder' | 'non-ladder';
  readonly core: 'softcore' | 'hardcore';
  readonly era: 'lod' | 'rotw' | 'classic';
  readonly stage: RoomStage;
  readonly members: number;
  readonly capacity: number;
  /** The host's predefined tags; empty for a match's room (open-rooms OPR-02). */
  readonly tags: readonly (
    'teleporter' | 'leechers-welcome' | 'no-leechers' | 'beginners-welcome' | 'fast-runs' | 'chill'
  )[];
}

/**
 * What changed on one region's room list in one window (room-list RLS-12, RLS-13): rooms that entered the list or whose facts
 * changed (whole rows), rooms whose count or stage changed, and rooms that left it. `seq` rises by one per event of the region.
 */
export interface RoomListingChangedPayload {
  readonly region: 'americas' | 'europe' | 'asia';
  readonly seq: number;
  readonly added: readonly ListedRoomPayload[];
  readonly changed: readonly { readonly id: string; readonly members: number; readonly stage: RoomStage }[];
  readonly removed: readonly { readonly id: string; readonly reason: 'full' | 'closed' | 'expired' }[];
}

/** Durable events, written to the outbox in the same transaction as the state change (ADR 008). */
export type MatchFormedEvent = DomainEvent<'MatchFormed', MatchFormedPayload>;
export type RoomAssignmentChangedEvent = DomainEvent<'RoomAssignmentChanged', RoomAssignmentChangedPayload>;
export type RoomStageChangedEvent = DomainEvent<'RoomStageChanged', RoomStageChangedPayload>;
export type RoomRunOpenedEvent = DomainEvent<'RoomRunOpened', RoomRunOpenedPayload>;
export type RoomMemberChangedEvent = DomainEvent<'RoomMemberChanged', RoomMemberChangedPayload>;
export type CharactersRecordedEvent = DomainEvent<'CharactersRecorded', CharactersRecordedPayload>;

/** Transient events, published on the bus only and never stored. */
export type AgentPresenceChangedEvent = DomainEvent<'AgentPresenceChanged', AgentPresenceChangedPayload>;
export type AgentRevokedEvent = DomainEvent<'AgentRevoked', AgentRevokedPayload>;
export type QueueUpdatedEvent = DomainEvent<'QueueUpdated', QueueUpdatedPayload>;
export type ReadyCheckStartedEvent = DomainEvent<'ReadyCheckStarted', ReadyCheckChangedPayload>;
export type ReadyCheckUpdatedEvent = DomainEvent<'ReadyCheckUpdated', ReadyCheckChangedPayload>;
export type ReadyCheckResolvedEvent = DomainEvent<'ReadyCheckResolved', ReadyCheckResolvedPayload>;
export type RoomListingChangedEvent = DomainEvent<'RoomListingChanged', RoomListingChangedPayload>;

/** Every event type of the feature. */
export type AnyDomainEvent =
  | MatchFormedEvent
  | RoomAssignmentChangedEvent
  | RoomStageChangedEvent
  | RoomRunOpenedEvent
  | RoomMemberChangedEvent
  | CharactersRecordedEvent
  | AgentPresenceChangedEvent
  | AgentRevokedEvent
  | QueueUpdatedEvent
  | ReadyCheckStartedEvent
  | ReadyCheckUpdatedEvent
  | ReadyCheckResolvedEvent
  | RoomListingChangedEvent;

/** What the bus carries: durable events keep their outbox id, transient events have none. */
export type BusEvent =
  | { readonly kind: 'durable'; readonly id: bigint; readonly event: AnyDomainEvent }
  | { readonly kind: 'transient'; readonly event: AnyDomainEvent };

declare const transactionBrand: unique symbol;

/** An open unit of work. Opaque: only the platform's unit of work creates one. */
export type Transaction = { readonly [transactionBrand]: 'Transaction' };

/** Appends durable events to the outbox inside the given transaction. */
export interface Outbox {
  append(tx: Transaction, events: readonly AnyDomainEvent[]): Promise<void>;
}

/** Runs work in one transaction: commit on success, rollback when the work throws. */
export interface UnitOfWork {
  run<T>(work: (tx: Transaction) => Promise<T>): Promise<T>;
}

/** Delivers events to subscribers in subscription order. */
export interface EventBus {
  publish(event: BusEvent): Promise<void>;
  subscribe(type: AnyDomainEvent['type'], handler: (event: BusEvent) => Promise<void> | void): void;
}
