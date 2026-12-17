import { describe, expect, it } from 'vitest';
import { createSetRegion } from './set-region.ts';
import { InMemoryAccountRepository } from './testing/in-memory-account-repository.ts';
import { parseRegion } from '../domain/account.ts';

async function setup() {
  const accounts = new InMemoryAccountRepository();
  await accounts.insertTestAccount({ id: 'a1', battletag: 'Ana#test', displayName: 'Ana', testKey: 'ana' });
  return { accounts, setRegion: createSetRegion({ accounts }) };
}

describe('parseRegion', () => {
  it.each(['americas', 'europe', 'asia'])('knows %s', (region) => {
    expect(parseRegion(region)).toBe(region);
  });

  it.each(['', 'Europe', 'mars', ' asia', null, undefined, 3, {}])('refuses %j', (value) => {
    expect(parseRegion(value)).toBeNull();
  });
});

describe('createSetRegion (PRF-11)', () => {
  it.each(['americas', 'europe', 'asia'])('stores %s on the account', async (region) => {
    const { accounts, setRegion } = await setup();

    expect(await setRegion({ accountId: 'a1', region })).toStrictEqual({ ok: true, value: undefined });
    expect((await accounts.findById('a1'))?.region).toBe(region);
  });

  it('refuses a region outside the three and changes nothing', async () => {
    const { accounts, setRegion } = await setup();
    await setRegion({ accountId: 'a1', region: 'europe' });

    expect(await setRegion({ accountId: 'a1', region: 'mars' })).toStrictEqual({
      ok: false,
      error: 'invalid-region',
    });
    expect((await accounts.findById('a1'))?.region).toBe('europe');
  });

  it('answers not-found for an account that does not exist', async () => {
    const { setRegion } = await setup();

    expect(await setRegion({ accountId: 'nobody', region: 'asia' })).toStrictEqual({
      ok: false,
      error: 'not-found',
    });
  });

  it('keeps the rest of the account as it was', async () => {
    const { accounts, setRegion } = await setup();
    await setRegion({ accountId: 'a1', region: 'asia' });

    expect(await accounts.findById('a1')).toStrictEqual({
      id: 'a1',
      battletag: 'Ana#test',
      displayName: 'Ana',
      testKey: 'ana',
      region: 'asia',
    });
  });
});
