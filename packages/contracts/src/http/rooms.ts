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

// The predefined labels a host puts on an open room (open-rooms OPR-02, D-01): never free text. The API's domain keeps the same
// list (it imports nothing from here); a test there compares the two.
export const ROOM_TAGS = [
  'teleporter',
  'leechers-welcome',
  'no-leechers',
  'beginners-welcome',
  'fast-runs',
  'chill',
] as const;
export const RoomTag = z.enum(ROOM_TAGS);
export type RoomTag = z.infer<typeof RoomTag>;
export const MAX_ROOM_TAGS = 3;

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
  // The host's predefined tags (OPR-02); empty for a room a match formed.
  tags: z.array(RoomTag).max(MAX_ROOM_TAGS),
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

// `POST /v1/rooms` (OPR-01…OPR-04): a host opens a room from the list. The room's region, ladder, core and era come from the
// account and the character, never from the client, so the schema is strict.
export const CreateRoomRequest = z.strictObject({
  activity: RoomActivity,
  difficulty: Difficulty,
  tags: z
    .array(RoomTag)
    .max(MAX_ROOM_TAGS)
    .refine((tags) => new Set(tags).size === tags.length, 'a tag is given once'),
  characterId: Id,
});
export type CreateRoomRequest = z.infer<typeof CreateRoomRequest>;

// `POST /v1/rooms/{id}/join` (OPR-06): the character the player joins with.
export const JoinRoomRequest = z.strictObject({ characterId: Id });
export type JoinRoomRequest = z.infer<typeof JoinRoomRequest>;

// Why a create or a join is refused (OPR-03, OPR-04, OPR-07, OPR-08). `reasons` is present for `not-fit` only: every reason of
// RLS-07 that applies.
export const ROOM_REFUSALS = [
  'invalid-tags',
  'unsupported-difficulty',
  'too-many-rooms',
  'not-linked',
  'agent-offline',
  'site-not-open',
  'not-your-character',
  'undeclared-character',
  'difficulty-locked',
  'below-floor',
  'already-in-room',
  'in-ready-check',
  'room-not-found',
  'room-full',
  'room-not-joinable',
  'room-closed',
  'not-fit',
] as const;
export const RoomRefusal = z.object({
  error: z.enum(ROOM_REFUSALS),
  reasons: z.array(RoomFitReason).min(1).optional(),
});
export type RoomRefusal = z.infer<typeof RoomRefusal>;
