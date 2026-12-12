import { describe, expect, it } from 'vitest';
import { FakeClock } from '../../../shared-kernel/clock.ts';
import { SeededRandomSource } from '../../../shared-kernel/random-source.ts';
import { SequentialIdGenerator } from '../../../shared-kernel/id-generator.ts';
import { createIdentityUseCases } from './identity-use-cases.ts';
import { FakeBattleNetOAuth } from './testing/fake-battle-net-oauth.ts';
import { FakeSecretHasher } from './testing/fake-secret-hasher.ts';
import { InMemoryAccountRepository } from './testing/in-memory-account-repository.ts';
import { InMemoryPreviewSignInStore } from './testing/in-memory-preview-sign-in-store.ts';
import { InMemorySessionRepository } from './testing/in-memory-session-repository.ts';

const START = new Date('2026-11-29T12:00:00.000Z');
const PREVIEW = 'https://feat-f3-demo.d2rmatchmaking.pages.dev';
const REDIRECT = 'https://staging.d2rmatchmaking.pages.dev/api/v1/auth/bnet/callback';

function present<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('the preview use case is missing');
  return value;
}

function setup(codeTtlSeconds = 30) {
  const clock = new FakeClock(START);
  const store = new InMemoryPreviewSignInStore();
  const sessions = new InMemorySessionRepository();
  const battleNet = new FakeBattleNetOAuth();
  battleNet.willSignIn('sub-alice', 'Alice#1234');
  const useCases = createIdentityUseCases({
    accounts: new InMemoryAccountRepository(),
    sessions,
    hasher: new FakeSecretHasher(),
    clock,
    random: new SeededRandomSource(7),
    ids: new SequentialIdGenerator('account'),
    battleNet,
    previewSignIn: { store, codeTtlSeconds },
  });
  const start = present(useCases.startPreviewSignIn);
  const callback = present(useCases.completePreviewCallback);
  const exchange = present(useCases.exchangePreviewCode);
  return { clock, store, sessions, battleNet, start, callback, exchange };
}

async function toCode(s: ReturnType<typeof setup>, origin = PREVIEW) {
  const started = await s.start({ returnOrigin: origin });
  const outcome = await s.callback({
    state: started.state,
    code: 'bnet-code',
    error: undefined,
    redirectUri: REDIRECT,
  });
  if (outcome.kind !== 'code') throw new Error(`expected a code, got ${outcome.kind}`);
  return { started, code: outcome.code };
}

describe('the mode off', () => {
  it('has no preview use case when no store is given', () => {
    const useCases = createIdentityUseCases({
      accounts: new InMemoryAccountRepository(),
      sessions: new InMemorySessionRepository(),
      hasher: new FakeSecretHasher(),
      clock: new FakeClock(START),
      random: new SeededRandomSource(1),
      ids: new SequentialIdGenerator('account'),
      battleNet: new FakeBattleNetOAuth(),
    });
    expect(useCases.startPreviewSignIn).toBeUndefined();
    expect(useCases.completePreviewCallback).toBeUndefined();
    expect(useCases.exchangePreviewCode).toBeUndefined();
  });
});

describe('startPreviewSignIn (PSI-01)', () => {
  it('stores an attempt for ten minutes and returns a state, a challenge and a binder', async () => {
    const s = setup();
    const started = await s.start({ returnOrigin: PREVIEW });
    expect(started.state).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(started.codeChallenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(started.binder).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(s.store.attemptCount()).toBe(1);
  });

  it('keeps no state, binder or code in the clear', async () => {
    const s = setup();
    const started = await s.start({ returnOrigin: PREVIEW });
    expect(s.store.storedText()).not.toContain(started.state);
    expect(s.store.storedText()).not.toContain(started.binder);
  });

  it('sweeps expired rows on every new attempt (PSI-06)', async () => {
    const s = setup();
    await s.start({ returnOrigin: PREVIEW });
    s.clock.advance(10 * 60 * 1000 + 1);
    await s.start({ returnOrigin: PREVIEW });
    expect(s.store.attemptCount()).toBe(1);
  });
});

describe('completePreviewCallback (PSI-03, PSI-05, PSI-06)', () => {
  it('answers not-preview for a state that names no attempt, an empty state and a missing one', async () => {
    const s = setup();
    for (const state of ['unknown', '', undefined]) {
      expect(await s.callback({ state, code: 'c', error: undefined, redirectUri: REDIRECT })).toEqual({
        kind: 'not-preview',
      });
    }
    expect(s.battleNet.exchanges).toHaveLength(0);
  });

  it('exchanges with the attempt verifier and the given redirect URI, and returns a code for the return address', async () => {
    const s = setup();
    const started = await s.start({ returnOrigin: PREVIEW });
    const outcome = await s.callback({
      state: started.state,
      code: 'bnet-code',
      error: undefined,
      redirectUri: REDIRECT,
    });
    expect(outcome).toMatchObject({ kind: 'code', returnOrigin: PREVIEW });
    expect(s.battleNet.exchanges).toHaveLength(1);
    expect(s.battleNet.exchanges[0]).toMatchObject({ code: 'bnet-code', redirectUri: REDIRECT });
    expect(s.battleNet.exchanges[0]?.verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(s.store.attemptCount()).toBe(0);
    expect(s.store.codeCount()).toBe(1);
    expect(s.store.storedText()).not.toContain(s.battleNet.exchanges[0]?.verifier ?? 'x');
  });

  it('uses the state once: a second callback is not a preview and exchanges nothing', async () => {
    const s = setup();
    const started = await s.start({ returnOrigin: PREVIEW });
    const input = { state: started.state, code: 'bnet-code', error: undefined, redirectUri: REDIRECT };
    expect((await s.callback(input)).kind).toBe('code');
    expect(await s.callback(input)).toEqual({ kind: 'not-preview' });
    expect(s.battleNet.exchanges).toHaveLength(1);
    expect(s.store.codeCount()).toBe(1);
  });

  it.each([
    ['a provider error', { error: 'access_denied', code: undefined }],
    ['a missing code', { error: undefined, code: undefined }],
    ['an empty code', { error: undefined, code: '' }],
  ])('returns to the preview with no code on %s', async (_name, query) => {
    const s = setup();
    const started = await s.start({ returnOrigin: PREVIEW });
    const outcome = await s.callback({ state: started.state, redirectUri: REDIRECT, ...query });
    expect(outcome).toEqual({ kind: 'failed', returnOrigin: PREVIEW });
    expect(s.store.codeCount()).toBe(0);
    expect(s.battleNet.exchanges).toHaveLength(0);
  });

  it.each(['exchange-failed', 'userinfo-failed'] as const)(
    'returns to the preview with no code on %s',
    async (reason) => {
      const s = setup();
      s.battleNet.willFail(reason);
      const started = await s.start({ returnOrigin: PREVIEW });
      const outcome = await s.callback({
        state: started.state,
        code: 'c',
        error: undefined,
        redirectUri: REDIRECT,
      });
      expect(outcome).toEqual({ kind: 'failed', returnOrigin: PREVIEW });
      expect(s.store.codeCount()).toBe(0);
    },
  );

  it('refuses an attempt at or past its ten minutes, still returning to the preview', async () => {
    const s = setup();
    const started = await s.start({ returnOrigin: PREVIEW });
    s.clock.advance(10 * 60 * 1000);
    const outcome = await s.callback({
      state: started.state,
      code: 'c',
      error: undefined,
      redirectUri: REDIRECT,
    });
    expect(outcome).toEqual({ kind: 'failed', returnOrigin: PREVIEW });
    expect(s.battleNet.exchanges).toHaveLength(0);
  });

  it('accepts an attempt one millisecond before its ten minutes', async () => {
    const s = setup();
    const started = await s.start({ returnOrigin: PREVIEW });
    s.clock.advance(10 * 60 * 1000 - 1);
    const outcome = await s.callback({
      state: started.state,
      code: 'c',
      error: undefined,
      redirectUri: REDIRECT,
    });
    expect(outcome.kind).toBe('code');
  });
});

describe('exchangePreviewCode (PSI-04, PSI-05, PSI-06)', () => {
  it('opens a new session for the account of the sign-in', async () => {
    const s = setup();
    const { started, code } = await toCode(s);
    const result = await s.exchange({ code, origin: PREVIEW, binder: started.binder });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.displayName).toBe('Alice');
    expect(result.value.sessionToken).toMatch(/^d2rmm_s_[A-Za-z0-9_-]{43}$/);
    expect(result.value.region).toBe('americas');
    expect(s.sessions.storedHashes()).toHaveLength(1);
    expect(s.store.codeCount()).toBe(0);
  });

  it('opens a different session token on every exchange', async () => {
    const s = setup();
    const one = await toCode(s);
    const two = await toCode(s);
    const first = await s.exchange({ code: one.code, origin: PREVIEW, binder: one.started.binder });
    const second = await s.exchange({ code: two.code, origin: PREVIEW, binder: two.started.binder });
    expect(first.ok && second.ok && first.value.sessionToken !== second.value.sessionToken).toBe(true);
  });

  it('works once', async () => {
    const s = setup();
    const { started, code } = await toCode(s);
    expect((await s.exchange({ code, origin: PREVIEW, binder: started.binder })).ok).toBe(true);
    expect(await s.exchange({ code, origin: PREVIEW, binder: started.binder })).toEqual({
      ok: false,
      error: 'unknown-code',
    });
    expect(s.sessions.storedHashes()).toHaveLength(1);
  });

  it('is refused at its expiry and accepted one millisecond before it', async () => {
    const late = setup(30);
    const a = await toCode(late);
    late.clock.advance(30_000);
    expect(await late.exchange({ code: a.code, origin: PREVIEW, binder: a.started.binder })).toEqual({
      ok: false,
      error: 'expired',
    });
    const early = setup(30);
    const b = await toCode(early);
    early.clock.advance(29_999);
    expect((await early.exchange({ code: b.code, origin: PREVIEW, binder: b.started.binder })).ok).toBe(true);
  });

  it('uses the configured lifetime', async () => {
    const s = setup(5);
    const { started, code } = await toCode(s);
    s.clock.advance(5_000);
    expect((await s.exchange({ code, origin: PREVIEW, binder: started.binder })).ok).toBe(false);
  });

  it.each([
    ['another origin', 'https://other.d2rmatchmaking.pages.dev', 'wrong-origin'],
    ['no origin', undefined, 'wrong-origin'],
    ['the origin with a path', `${PREVIEW}/`, 'wrong-origin'],
  ])('refuses %s and spends the code', async (_name, origin, reason) => {
    const s = setup();
    const { started, code } = await toCode(s);
    expect(await s.exchange({ code, origin, binder: started.binder })).toEqual({ ok: false, error: reason });
    expect(await s.exchange({ code, origin: PREVIEW, binder: started.binder })).toEqual({
      ok: false,
      error: 'unknown-code',
    });
    expect(s.sessions.storedHashes()).toHaveLength(0);
  });

  it.each([
    ['no binder', undefined],
    ['another binder', 'B'.repeat(43)],
    ['a malformed binder', 'short'],
  ])('refuses %s and spends the code', async (_name, binder) => {
    const s = setup();
    const { code } = await toCode(s);
    expect(await s.exchange({ code, origin: PREVIEW, binder })).toEqual({ ok: false, error: 'wrong-binder' });
    expect(s.store.codeCount()).toBe(0);
    expect(s.sessions.storedHashes()).toHaveLength(0);
  });

  it.each(['', 'a b', 'x'.repeat(42), 'x'.repeat(44), `${'x'.repeat(42)}!`])(
    'refuses the malformed code %j before any lookup',
    async (code) => {
      const s = setup();
      const { started } = await toCode(s);
      expect(await s.exchange({ code, origin: PREVIEW, binder: started.binder })).toEqual({
        ok: false,
        error: 'bad-request',
      });
      expect(s.store.codeCount()).toBe(1);
    },
  );

  it('refuses a well formed code that was never issued', async () => {
    const s = setup();
    expect(await s.exchange({ code: 'z'.repeat(43), origin: PREVIEW, binder: 'z'.repeat(43) })).toEqual({
      ok: false,
      error: 'unknown-code',
    });
  });

  it('keeps no code in the clear', async () => {
    const s = setup();
    const { started, code } = await toCode(s);
    expect(s.store.storedText()).not.toContain(code);
    expect(s.store.storedText()).not.toContain(started.binder);
  });
});
