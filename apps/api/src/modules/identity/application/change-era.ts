import { changeEra } from '../domain/character/character.ts';
import { annotateActiveSpan, err, ok, withSpan, type Result } from '../../../shared-kernel/index.ts';
import type { CharacterRepository, CharacterUse } from './character-ports.ts';

export interface ChangeEraDeps {
  readonly characters: CharacterRepository;
  readonly characterUse: CharacterUse;
}

/** The refusals of an era change (ERC-02 … ERC-06). */
export type ChangeEraError = 'invalid-era' | 'not-found' | 'not-declared' | 'character-in-use';

/** The change-era use case, as the route takes it. */
export type ChangeEra = ReturnType<typeof createChangeEra>;

/**
 * Changes the era of a declared character of the account, the ladder kept (ERC-01). It holds no ratings port: ratings stay
 * with the character (ERC-08). The span carries the outcome and, once valid, the era asked; never a name or an id (ERC-10).
 */
export function createChangeEra(deps: ChangeEraDeps) {
  return (input: {
    readonly accountId: string;
    readonly characterId: string;
    readonly era: string;
  }): Promise<Result<void, ChangeEraError>> =>
    withSpan('identity.change-era', {}, async (): Promise<Result<void, ChangeEraError>> => {
      const result = await run(deps, input);
      annotateActiveSpan({ outcome: result.ok ? 'ok' : result.error });
      return result;
    });
}

async function run(
  deps: ChangeEraDeps,
  input: { readonly accountId: string; readonly characterId: string; readonly era: string },
): Promise<Result<void, ChangeEraError>> {
  const stored = await deps.characters.findOne(input.accountId, input.characterId);
  if (stored === null) {
    return err('not-found');
  }
  const next = changeEra({ ladder: stored.ladder, era: stored.era }, input.era);
  if (!next.ok) {
    return err(next.error);
  }
  annotateActiveSpan({ era: next.value.declaration.era });
  if (!next.value.changed) {
    return ok(undefined);
  }
  if (await deps.characterUse.inUse(input.accountId, input.characterId)) {
    return err('character-in-use');
  }
  const set = await deps.characters.setEra(input.accountId, input.characterId, next.value.declaration.era);
  return set ? ok(undefined) : err('not-found');
}
