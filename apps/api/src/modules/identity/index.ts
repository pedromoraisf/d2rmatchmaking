import type { Result } from '../../shared-kernel/index.ts';

export { createIdentityUseCases } from './application/identity-use-cases.ts';
export type { IdentityDeps, IdentityUseCases } from './application/identity-use-cases.ts';
export type { AccountRepository, SecretHasher, SessionRepository } from './application/ports.ts';
export { createCharacterUseCases } from './application/character-use-cases.ts';
export type { CharacterUseCases, CharacterUseCasesDeps } from './application/character-use-cases.ts';
export { createChangeEra } from './application/change-era.ts';
export type { ChangeEra, ChangeEraDeps, ChangeEraError } from './application/change-era.ts';
export type { CharacterRepository, CharacterUse, StoredCharacter } from './application/character-ports.ts';
export { createRegionOf } from './application/account-region.ts';
export type { AccountRegion } from './domain/account.ts';
export type { CharacterFacts } from './application/character-of.ts';
export { parseReturnOrigin } from './domain/preview-origin.ts';

/** The Identity module's public port, used by the platform guards and other modules (design.md § Identity module). */
export interface IdentityPort {
  authenticateSession(
    token: string,
  ): Promise<Result<{ accountId: string; expiresAt: Date }, 'unauthenticated'>>;
}
