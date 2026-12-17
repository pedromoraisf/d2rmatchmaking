import { describe, expect, it } from 'vitest';
import { createRegionOf } from './account-region.ts';
import { InMemoryAccountRepository } from './testing/in-memory-account-repository.ts';

describe('createRegionOf (RLS-04, D-02)', () => {
  it('answers the Americas for an account that never chose a region', async () => {
    const accounts = new InMemoryAccountRepository();
    await accounts.insertTestAccount({ id: 'a1', battletag: 'Ana#test', displayName: 'Ana', testKey: 'ana' });

    expect(await createRegionOf({ accounts })('a1')).toBe('americas');
  });

  it('answers the region the account holds', async () => {
    const accounts = new InMemoryAccountRepository();
    await accounts.insertTestAccount({
      id: 'a2',
      battletag: 'Eva#test',
      displayName: 'Eva',
      testKey: 'eva',
      region: 'europe',
    });

    expect(await createRegionOf({ accounts })('a2')).toBe('europe');
  });

  it('answers null for an account that does not exist', async () => {
    expect(await createRegionOf({ accounts: new InMemoryAccountRepository() })('nobody')).toBeNull();
  });
});
