// The room list (room-list RLS-02…RLS-14): the rows both the HTTP answer and the stream carry, the filters, and the fit of
// a character. A row says counts and facts only: no account, BattleTag, character name or member list (RLS-10).
import { z } from 'zod';
import { Difficulty, GameName, Id, RoomStage } from './common.ts';
import { Era } from './characters.ts';
import { Region } from './queues.ts';

export const RoomOrigin = z.enum(['platform', 'spotted']);
export type RoomOrigin = z.infer<typeof RoomOrigin>;

// The glossary's activities, leveling and PvP (RLS-05): no generic rush, no 4v4.
export const ROOM_ACTIVITIES = [
  'baal',
  'chaos',
  'cows',
  'tz',
  'heralds',
  'duel1v1',
  'duel2v2',
  'arena6',
] as const;
export const RoomActivity = z.enum(ROOM_ACTIVITIES);
export type RoomActivity = z.infer<typeof RoomActivity>;

export const RoomLadder = z.enum(['ladder', 'non-ladder']);
export const RoomCore = z.enum(['softcore', 'hardcore']);

// Why a character does not fit a room, in the order they are reported (RLS-07).
export const FIT_REASONS = [
  'undeclared-character',
  'difficulty-locked',
  'below-floor',
  'ladder-mismatch',
  'era-mismatch',
] as const;
export const RoomFitReason = z.enum(FIT_REASONS);
export type RoomFitReason = z.infer<typeof RoomFitReason>;

export const RoomFit = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true) }),
  z.object({ ok: z.literal(false), reasons: z.array(RoomFitReason).min(1) }),
]);
export type RoomFit = z.infer<typeof RoomFit>;

// One room of the list as the stream carries it: the facts of the room and its counts (RLS-02, D-07, D-08).
export const RoomRow = z.object({
  id: Id,
  origin: RoomOrigin,
  gameName: GameName,
  activity: RoomActivity,
  difficulty: Difficulty,
  ladder: RoomLadder,
  core: RoomCore,
  era: Era,
  stage: RoomStage,
  members: z.number().int().min(0).max(8),
  capacity: z.number().int().min(1).max(8),
});
export type RoomRow = z.infer<typeof RoomRow>;

// The row `GET /v1/rooms` answers: the same facts, whether the room takes a join now (RLS-06) and, with a `characterId`, the
// fit of that character (RLS-07).
export const RoomListRow = RoomRow.extend({
  acceptsJoin: z.boolean(),
  fit: RoomFit.optional(),
});
export type RoomListRow = z.infer<typeof RoomListRow>;

// The filters of `GET /v1/rooms` (RLS-05…RLS-08). There is no `region`: the list is the player's own (RLS-04), and the schema
// is strict so a `region` is refused. `freeSlot` and `joinable` mean "only" when `true`.
export const RoomListQuery = z.strictObject({
  origin: RoomOrigin.optional(),
  activity: RoomActivity.optional(),
  difficulty: Difficulty.optional(),
  ladder: RoomLadder.optional(),
  core: RoomCore.optional(),
  freeSlot: z.literal('true').optional(),
  joinable: z.literal('true').optional(),
  characterId: Id.optional(),
});
export type RoomListQuery = z.infer<typeof RoomListQuery>;

export const RoomListResponse = z.object({
  region: Region,
  rooms: z.array(RoomListRow),
});
export type RoomListResponse = z.infer<typeof RoomListResponse>;

// Why a room left the list (RLS-13).
export const RoomUnlistedReason = z.enum(['full', 'closed', 'expired']);
export type RoomUnlistedReason = z.infer<typeof RoomUnlistedReason>;

// A room already on the list changed: only the facts that change (RLS-13).
export const RoomChange = z.object({
  id: Id,
  members: z.number().int().min(0).max(8),
  stage: RoomStage,
});
export type RoomChange = z.infer<typeof RoomChange>;

export const RoomRemoval = z.object({ id: Id, reason: RoomUnlistedReason });
export type RoomRemoval = z.infer<typeof RoomRemoval>;
