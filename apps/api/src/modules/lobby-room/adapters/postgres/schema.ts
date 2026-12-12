import type { Generated } from 'kysely';

/** The Lobby Room module's tables (design.md § Data Models). Account ids are referenced by value only (ADR 002). */
export interface LobbyDatabase {
  'lobby.rooms': {
    id: string;
    match_id: string;
    mode: 'pvp' | 'leveling';
    activity: string;
    difficulty: 'normal' | 'nightmare' | 'hell';
    host_account_id: string;
    stage: 'formed' | 'awaiting_host' | 'created' | 'active' | 'closed' | 'expired';
    current_run: number;
    created_at: Date;
    /** The W3C traceparent of the match that opened the room; null when none was active (RTL-01, RTL-02). */
    trace_context: string | null;
    /** When the room entered `awaiting_host` for its current run; the 3 minutes of INV-07 count from it. */
    awaiting_since: Date | null;
    /** When the room became `closed` or `expired`. */
    closed_at: Date | null;
    /** The listing facts (RLS-01); all null on a room opened before they were kept, which is never listed. */
    region: 'americas' | 'europe' | 'asia' | null;
    ladder: 'sc-ladder' | 'sc-nonladder' | 'hc-ladder' | 'hc-nonladder' | null;
    era: 'lod' | 'rotw' | 'classic' | null;
    capacity: number | null;
    /** The number of the game name reserved for the next run; null while none is (room-screens RSC-27). */
    next_game_number: number | null;
    /** The predefined tags the host put on the room (OPR-02); empty for a match's room. */
    tags: Generated<string[]>;
    /** Whether a match or the room list opened the room (D-08). */
    source: Generated<'match' | 'list'>;
  };
  'lobby.members': {
    room_id: string;
    account_id: string;
    character_id: string | null;
    role: 'host' | 'member';
    join_order: number;
    /** The run this member's agent confirmed (INV-06); null before any confirmation. */
    confirmed_run: number | null;
    /** The run for which this member's agent saw the member in another game (ARL-10); null otherwise. */
    elsewhere_run: number | null;
    /** The run for which this member's agent reported the game not running (GCM-01); null otherwise. */
    game_closed_run: Generated<number | null>;
    /** When the member left the room (FR-32); null while they are in it. */
    left_at: Date | null;
  };
  'lobby.runs': {
    room_id: string;
    number: number;
    game_name: string;
    opened_at: Date;
  };
  'lobby.observations': {
    agent_id: string;
    idempotency_key: string;
    room_id: string;
    type: string;
    run: number;
    value: string;
    confidence: number;
    captured_at: Date;
    received_at: Date;
  };
}
