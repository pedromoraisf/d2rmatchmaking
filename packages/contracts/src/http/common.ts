// Wire primitives shared by the HTTP and stream schemas (ADR 009: one Zod source for TypeScript, JSON Schema and Rust).
// Ids are opaque strings: the Design Doc examples use short ids such as "4821".
import { z } from 'zod';

export const Id = z.string().min(1).max(64);
export const IsoDateTime = z.iso.datetime();
export const SemVer = z.string().regex(/^\d+\.\d+\.\d+$/);
export const Screen = z.enum(['UNKNOWN', 'CHARACTER_SELECT', 'IN_GAME', 'AUTOMAP_OPEN']);
export const Mode = z.enum(['pvp', 'leveling']);
export const Difficulty = z.enum(['normal', 'nightmare', 'hell']);
export const RoomStage = z.enum(['formed', 'awaiting_host', 'created', 'active', 'closed', 'expired']);
export const Role = z.enum(['host', 'member']);
export const GameName = z
  .string()
  .regex(/^mm[a-z]+-\d+$/)
  .max(64);

// The 2v2 team of a member (QUE-12); absent in every other group. Lobby Room keeps it in its members view (F3 reads it).
export const Team = z.enum(['a', 'b']);

export const Member = z.object({
  accountId: Id,
  characterId: Id.nullable(),
  joinOrder: z.number().int().min(1),
  role: Role,
  team: Team.optional(),
  // Whether this member's agent confirmed the current run's game name (INV-06). Present in a room's members only.
  confirmed: z.boolean().optional(),
  // Whether this member's agent saw the member in another game for the current run (ARL-10). Present in a room's members only.
  elsewhere: z.boolean().optional(),
  // Whether this member's agent reported the game not running, and the member has not been read in the room's game since (GCM-01). Present in a room's members only.
  gameClosed: z.boolean().optional(),
});
export type Member = z.infer<typeof Member>;

/**
 * A member as the site's stream shows it: the room's member without the character and the team (stream-budget SBG-03). Nothing on
 * the site reads either, and a character id is a new id for each member of each match, which gzip cannot fold.
 */
export const SiteMember = Member.omit({ characterId: true, team: true });
export type SiteMember = z.infer<typeof SiteMember>;
