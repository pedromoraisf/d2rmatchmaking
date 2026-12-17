import { err, ok, type Result } from '../../../shared-kernel/result.ts';

/**
 * The predefined labels a host may put on an open room (OPR-02, D-01). Never free text: a room's tags come from this list only.
 * `packages/contracts` mirrors it (the domain imports nothing from there, rule 1); a test compares the two.
 */
export const ROOM_TAGS = [
  'teleporter',
  'leechers-welcome',
  'no-leechers',
  'beginners-welcome',
  'fast-runs',
  'chill',
] as const;
export type RoomTag = (typeof ROOM_TAGS)[number];

/** The most tags one room carries. */
export const MAX_ROOM_TAGS = 3;

/** Why a list of tags is refused. */
export type TagsRefusal = 'invalid-tags';

/** Zero to three tags, each in the predefined set, with no repeat (OPR-02). The order the host gave is kept. */
export function parseTags(value: readonly string[]): Result<RoomTag[], TagsRefusal> {
  if (value.length > MAX_ROOM_TAGS || new Set(value).size !== value.length) {
    return err('invalid-tags');
  }
  const tags: RoomTag[] = [];
  for (const candidate of value) {
    const found = ROOM_TAGS.find((tag) => tag === candidate);
    if (found === undefined) {
      return err('invalid-tags');
    }
    tags.push(found);
  }
  return ok(tags);
}

/** The tags of a stored row that are still in the set: one that left it since the row was written is dropped on read (D-01). */
export function knownTags(stored: readonly string[]): RoomTag[] {
  return stored.filter((tag): tag is RoomTag => ROOM_TAGS.some((known) => known === tag));
}
