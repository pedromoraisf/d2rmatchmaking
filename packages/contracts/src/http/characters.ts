// Characters the agent reads on the character selection screen (CHR-06) and the site lists (CHR-11).
import { z } from 'zod';
import { Difficulty, Id, IsoDateTime } from './common.ts';

type DifficultyValue = z.infer<typeof Difficulty>;

export const CharacterClass = z.enum([
  'amazon',
  'assassin',
  'barbarian',
  'druid',
  'necromancer',
  'paladin',
  'sorceress',
  'warlock',
]);
export type CharacterClass = z.infer<typeof CharacterClass>;

export const Era = z.enum(['classic', 'lod', 'rotw']);
export type Era = z.infer<typeof Era>;

// The mode (softcore or hardcore) and the ladder flag of a character, as the game shows them (glossary). The queues
// derive this combined value from `hardcore` and the declared ladder (Batch 4, CHR-15).
export const Ladder = z.enum(['sc-ladder', 'sc-nonladder', 'hc-ladder', 'hc-nonladder']);
export type Ladder = z.infer<typeof Ladder>;

// The ladder flag the player declares on the site: the selection screen does not show it (CHR-15).
export const DeclaredLadder = z.enum(['ladder', 'non-ladder']);
export type DeclaredLadder = z.infer<typeof DeclaredLadder>;

// D2R's character name rule: 2 to 15 letters, with at most one `-` or `_` that is neither first nor last.
export const CharacterName = z
  .string()
  .min(2)
  .max(15)
  .regex(/^[A-Za-z]+(?:[-_][A-Za-z]+)?$/);
export type CharacterName = z.infer<typeof CharacterName>;

export const Level = z.number().int().min(1).max(99);

// The unlocked difficulties are exactly one of these lists, in this order (CHR-07, INV-02).
const ALLOWED_DIFFICULTY_LISTS: readonly (readonly DifficultyValue[])[] = [
  ['normal'],
  ['normal', 'nightmare'],
  ['normal', 'nightmare', 'hell'],
];

/** Compares values only, so any list of strings can be checked; the schema below narrows it to difficulties. */
export function isAllowedDifficultyList(list: readonly string[]): boolean {
  return ALLOWED_DIFFICULTY_LISTS.some(
    (allowed) =>
      allowed.length === list.length && allowed.every((difficulty, index) => difficulty === list[index]),
  );
}

export const UnlockedDifficulties = z
  .array(Difficulty)
  .refine(
    isAllowedDifficultyList,
    'unlockedDifficulties must be [normal], [normal, nightmare] or [normal, nightmare, hell]',
  );
export type UnlockedDifficulties = z.infer<typeof UnlockedDifficulties>;

// What the agent reads on the selection screen (CHR-06). Ladder and era are not on that screen: the player declares them.
export const CharacterReading = z.object({
  name: CharacterName,
  class: CharacterClass,
  level: Level,
  hardcore: z.boolean(),
  unlockedDifficulties: UnlockedDifficulties,
});
export type CharacterReading = z.infer<typeof CharacterReading>;

// The agent's batch: 1 to 24 cards of one screen, each name once, ignoring case as D2R does (CHR-09, CHR-10).
export const RecordCharactersRequest = z
  .object({
    characters: z.array(CharacterReading).min(1).max(24),
  })
  .refine(
    (request) =>
      new Set(request.characters.map((character) => character.name.toLowerCase())).size ===
      request.characters.length,
    {
      message: 'character names must be unique within one request, ignoring case',
    },
  );
export type RecordCharactersRequest = z.infer<typeof RecordCharactersRequest>;

// What the site lists (CHR-11). Ladder and era are null until the player declares them (CHR-15).
export const CharacterView = CharacterReading.extend({
  id: Id,
  ladder: DeclaredLadder.nullable(),
  era: Era.nullable(),
  readAt: IsoDateTime,
});
export type CharacterView = z.infer<typeof CharacterView>;

// The player's declaration for one of their characters (`PATCH /v1/me/characters/{id}`, CHR-15).
export const DeclareCharacterRequest = z.object({
  ladder: DeclaredLadder,
  era: Era,
});
export type DeclareCharacterRequest = z.infer<typeof DeclareCharacterRequest>;

// The player's new era for a declared character (`PUT /v1/me/characters/{id}/era`, era-change ERC-01). The request carries no
// ladder: the ladder is declared once, so a body with any other key is refused (ERC-02).
export const ChangeEraRequest = z.strictObject({
  era: Era,
});
export type ChangeEraRequest = z.infer<typeof ChangeEraRequest>;

export const MyCharactersResponse = z.object({
  characters: z.array(CharacterView),
});
export type MyCharactersResponse = z.infer<typeof MyCharactersResponse>;
