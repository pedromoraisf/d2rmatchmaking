import { withSpan } from '../../../shared-kernel/index.ts';
import { DEFAULT_REGION, type AccountRegion } from '../domain/account.ts';
import type { AccountRepository } from './ports.ts';

export interface AccountRegionDeps {
  readonly accounts: AccountRepository;
}

/**
 * The region of an account, which is the region of its room list (room-list RLS-04, D-02): `americas` until the profile
 * sets another. An account that does not exist has none (null).
 */
export function createRegionOf(deps: AccountRegionDeps) {
  return (accountId: string): Promise<AccountRegion | null> =>
    withSpan('identity.region-of', {}, async (): Promise<AccountRegion | null> => {
      const account = await deps.accounts.findById(accountId);
      return account === null ? null : (account.region ?? DEFAULT_REGION);
    });
}
