import { err, ok, withSpan, type Result } from '../../../shared-kernel/index.ts';
import { parseRegion } from '../domain/account.ts';
import type { AccountRepository } from './ports.ts';

export interface SetRegionDeps {
  readonly accounts: AccountRepository;
}

/** The refusals of a region change: a value outside the glossary's three regions, or an account that is gone. */
export type SetRegionError = 'invalid-region' | 'not-found';

/**
 * Stores the region the player chose on the profile (PRF-11). It touches nothing else: a ticket or a room the player
 * already holds keeps its own region (profile D-04). The span carries the region and nothing of the player (PRF-15).
 */
export function createSetRegion(deps: SetRegionDeps) {
  return (input: {
    readonly accountId: string;
    readonly region: string;
  }): Promise<Result<void, SetRegionError>> => {
    const region = parseRegion(input.region);
    return withSpan(
      'identity.set-region',
      { region: region ?? 'invalid' },
      async (): Promise<Result<void, SetRegionError>> => {
        if (region === null) {
          return err('invalid-region');
        }
        const stored = await deps.accounts.updateRegion(input.accountId, region);
        return stored ? ok(undefined) : err('not-found');
      },
    );
  };
}
