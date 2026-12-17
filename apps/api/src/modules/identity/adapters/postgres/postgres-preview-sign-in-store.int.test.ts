import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createMigratedTestDatabase,
  type MigratedTestDatabase,
} from '../../../../../test/support/migrated-database.ts';
import { FakeClock, SeededRandomSource } from '../../../../shared-kernel/index.ts';
import { createIdentityUseCases } from '../../application/identity-use-cases.ts';
import { FakeBattleNetOAuth } from '../../application/testing/fake-battle-net-oauth.ts';
import { PostgresAccountRepository } from './postgres-account-repository.ts';
import { PostgresPreviewSignInStore } from './postgres-preview-sign-in-store.ts';
import { PostgresSessionRepository } from './postgres-session-repository.ts';
import type { IdentityDatabase } from './schema.ts';
import { Sha256SecretHasher } from './sha256-secret-hasher.ts';

const NOW = new Date('2026-11-29T12:00:00.000Z');
const PREVIEW = 'https://feat-f3-demo.d2rmatchmaking.pages.dev';
const REDIRECT = 'https://staging.d2rmatchmaking.pages.dev/api/v1/auth/bnet/callback';

let database: MigratedTestDatabase<IdentityDatabase>;
let store: PostgresPreviewSignInStore;

beforeAll(async () => {
  database = await createMigratedTestDatabase<IdentityDatabase>();
});

afterAll(async () => {
  await database.close();
});

beforeEach(async () => {
  await database.pool.query('delete from identity.preview_sign_ins');
  await database.pool.query('delete from identity.sessions');
  await database.pool.query('delete from identity.characters');
  await database.pool.query('delete from identity.accounts');
  store = new PostgresPreviewSignInStore(database.db);
});

function attempt(stateHash: string, expiresAt = new Date(NOW.getTime() + 600_000)) {
  return {
    stateHash,
    verifier: 'verifier-value',
    returnOrigin: PREVIEW,
    binderHash: 'binder-hash',
    expiresAt,
  };
}

async function accountId(): Promise<string> {
  const id = randomUUID();
  await database.pool.query(
    "insert into identity.accounts (id, battletag, display_name, bnet_sub, created_at) values ($1, 'A#1', 'A', $2, now())",
    [id, `sub-${id}`],
  );
  return id;
}

function rows(): Promise<Array<{ state_hash: string; verifier: string | null; code_hash: string | null }>> {
  return database.pool
    .query('select state_hash, verifier, code_hash from identity.preview_sign_ins order by state_hash')
    .then((result) => result.rows);
}

describe('PostgresPreviewSignInStore', () => {
  it('takes an attempt once and returns what was stored', async () => {
    await store.insertAttempt(attempt('s1'));
    expect(await store.takeAttempt('s1')).toEqual(attempt('s1'));
    expect(await store.takeAttempt('s1')).toBeNull();
    expect(await rows()).toEqual([]);
  });

  it('lets one of two concurrent callbacks take the attempt', async () => {
    await store.insertAttempt(attempt('s1'));
    const taken = await Promise.all([
      store.takeAttempt('s1'),
      store.takeAttempt('s1'),
      store.takeAttempt('s1'),
    ]);
    expect(taken.filter((value) => value !== null)).toHaveLength(1);
  });

  it('takes a code once and lets one of two concurrent exchanges win', async () => {
    const id = await accountId();
    await store.insertCode({
      stateHash: 's1',
      codeHash: 'c1',
      accountId: id,
      returnOrigin: PREVIEW,
      binderHash: 'binder-hash',
      expiresAt: new Date(NOW.getTime() + 30_000),
    });
    const taken = await Promise.all([store.takeCode('c1'), store.takeCode('c1')]);
    expect(taken.filter((value) => value !== null)).toHaveLength(1);
    expect(await store.takeCode('c1')).toBeNull();
  });

  it('does not take a code row as an attempt, nor an attempt as a code', async () => {
    const id = await accountId();
    await store.insertCode({
      stateHash: 's1',
      codeHash: 'c1',
      accountId: id,
      returnOrigin: PREVIEW,
      binderHash: 'b',
      expiresAt: new Date(NOW.getTime() + 30_000),
    });
    await store.insertAttempt(attempt('s2'));
    expect(await store.takeAttempt('s1')).toBeNull();
    expect(await store.takeCode('s2')).toBeNull();
    expect(await rows()).toHaveLength(2);
  });

  it('sweeps rows whose expiry is before now and keeps the others', async () => {
    await store.insertAttempt(attempt('old', new Date(NOW.getTime() - 1)));
    await store.insertAttempt(attempt('edge', NOW));
    await store.insertAttempt(attempt('new', new Date(NOW.getTime() + 1)));
    await store.sweep(NOW);
    expect((await rows()).map((row) => row.state_hash)).toEqual(['edge', 'new']);
  });

  it('refuses a row that is half an attempt and half a code', async () => {
    await expect(
      database.pool.query(
        "insert into identity.preview_sign_ins (state_hash, verifier, return_origin, binder_hash, code_hash, expires_at) values ('x', 'v', 'o', 'b', 'c', now())",
      ),
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('keeps the PKCE verifier only on the attempt: it is gone after the callback (ajuste 3)', async () => {
    const clock = new FakeClock(NOW);
    const battleNet = new FakeBattleNetOAuth();
    battleNet.willSignIn('sub-alice', 'Alice#1234');
    const useCases = createIdentityUseCases({
      accounts: new PostgresAccountRepository(database.db, clock),
      sessions: new PostgresSessionRepository(database.db),
      hasher: new Sha256SecretHasher(),
      clock,
      random: new SeededRandomSource(5),
      ids: { next: () => randomUUID() },
      battleNet,
      previewSignIn: { store, codeTtlSeconds: 30 },
    });
    const start = useCases.startPreviewSignIn;
    const callback = useCases.completePreviewCallback;
    const exchange = useCases.exchangePreviewCode;
    if (start === undefined || callback === undefined || exchange === undefined) throw new Error('mode off');

    const started = await start({ returnOrigin: PREVIEW });
    const before = await rows();
    expect(before).toHaveLength(1);
    expect(before[0]?.verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);

    const outcome = await callback({
      state: started.state,
      code: 'bnet-code',
      error: undefined,
      redirectUri: REDIRECT,
    });
    if (outcome.kind !== 'code') throw new Error('expected a code');
    const verifier = battleNet.exchanges[0]?.verifier ?? '';
    const afterCallback = await database.pool.query('select * from identity.preview_sign_ins');
    expect(afterCallback.rowCount).toBe(1);
    expect(JSON.stringify(afterCallback.rows)).not.toContain(verifier);
    expect(JSON.stringify(afterCallback.rows)).not.toContain(outcome.code);
    expect(JSON.stringify(afterCallback.rows)).not.toContain(started.state);
    expect(JSON.stringify(afterCallback.rows)).not.toContain(started.binder);

    const done = await exchange({ code: outcome.code, origin: PREVIEW, binder: started.binder });
    expect(done.ok).toBe(true);
    expect(await rows()).toEqual([]);
    const sessions = await database.pool.query('select count(*)::int as n from identity.sessions');
    expect(sessions.rows[0]?.n).toBe(1);
  });

  it('opens one session when two exchanges of the same code race', async () => {
    const clock = new FakeClock(NOW);
    const battleNet = new FakeBattleNetOAuth();
    battleNet.willSignIn('sub-alice', 'Alice#1234');
    const useCases = createIdentityUseCases({
      accounts: new PostgresAccountRepository(database.db, clock),
      sessions: new PostgresSessionRepository(database.db),
      hasher: new Sha256SecretHasher(),
      clock,
      random: new SeededRandomSource(9),
      ids: { next: () => randomUUID() },
      battleNet,
      previewSignIn: { store, codeTtlSeconds: 30 },
    });
    const start = useCases.startPreviewSignIn;
    const callback = useCases.completePreviewCallback;
    const exchange = useCases.exchangePreviewCode;
    if (start === undefined || callback === undefined || exchange === undefined) throw new Error('mode off');
    const started = await start({ returnOrigin: PREVIEW });
    const outcome = await callback({
      state: started.state,
      code: 'c',
      error: undefined,
      redirectUri: REDIRECT,
    });
    if (outcome.kind !== 'code') throw new Error('expected a code');
    const results = await Promise.all([
      exchange({ code: outcome.code, origin: PREVIEW, binder: started.binder }),
      exchange({ code: outcome.code, origin: PREVIEW, binder: started.binder }),
    ]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    const sessions = await database.pool.query('select count(*)::int as n from identity.sessions');
    expect(sessions.rows[0]?.n).toBe(1);
  });
});
