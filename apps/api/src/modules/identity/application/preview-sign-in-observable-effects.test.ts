// Observable effects of the preview sign-in use cases that the flow tests do not pin: span names, the bounded `outcome`
// attribute, the journey id, and the guards on an empty state and a provider error (PSI-03 to PSI-06, PSI-11).
import { context, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import {
  BasicTracerProvider,
  InMemorySpanExporter,
  SimpleSpanProcessor,
} from '@opentelemetry/sdk-trace-base';
import { D2R_ACCOUNT_ID } from '@d2rmm/telemetry';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { FakeClock } from '../../../shared-kernel/clock.ts';
import { SequentialIdGenerator } from '../../../shared-kernel/id-generator.ts';
import { SeededRandomSource } from '../../../shared-kernel/random-source.ts';
import { PREVIEW_ATTEMPT_LIFETIME_MS } from './preview-sign-in.ts';
import { createIdentityUseCases } from './identity-use-cases.ts';
import { FakeBattleNetOAuth } from './testing/fake-battle-net-oauth.ts';
import { FakeSecretHasher } from './testing/fake-secret-hasher.ts';
import { InMemoryAccountRepository } from './testing/in-memory-account-repository.ts';
import { InMemoryPreviewSignInStore } from './testing/in-memory-preview-sign-in-store.ts';
import { InMemorySessionRepository } from './testing/in-memory-session-repository.ts';

const START = new Date('2026-11-29T12:00:00.000Z');
const PREVIEW = 'https://feat-f3-demo.d2rmatchmaking.pages.dev';
const REDIRECT = 'https://staging.d2rmatchmaking.pages.dev/api/v1/auth/bnet/callback';

const exporter = new InMemorySpanExporter();

beforeAll(() => {
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  trace.setGlobalTracerProvider(
    new BasicTracerProvider({ spanProcessors: [new SimpleSpanProcessor(exporter)] }),
  );
});

afterAll(() => {
  context.disable();
  trace.disable();
});

beforeEach(() => {
  exporter.reset();
});

function spanNamed(name: string) {
  const span = exporter.getFinishedSpans().find((candidate) => candidate.name === name);
  if (span === undefined) throw new Error(`no span named ${name}`);
  return span;
}

function setup() {
  const clock = new FakeClock(START);
  const store = new InMemoryPreviewSignInStore();
  const hasher = new FakeSecretHasher();
  const battleNet = new FakeBattleNetOAuth();
  battleNet.willSignIn('sub-alice', 'Alice#1234');
  const useCases = createIdentityUseCases({
    accounts: new InMemoryAccountRepository(),
    sessions: new InMemorySessionRepository(),
    hasher,
    clock,
    random: new SeededRandomSource(7),
    ids: new SequentialIdGenerator('account'),
    battleNet,
    previewSignIn: { store, codeTtlSeconds: 30 },
  });
  const need = <T>(value: T | undefined): T => {
    if (value === undefined) throw new Error('the preview use case is missing');
    return value;
  };
  return {
    clock,
    store,
    hasher,
    battleNet,
    start: need(useCases.startPreviewSignIn),
    callback: need(useCases.completePreviewCallback),
    exchange: need(useCases.exchangePreviewCode),
  };
}

async function toCode(s: ReturnType<typeof setup>) {
  const started = await s.start({ returnOrigin: PREVIEW });
  const outcome = await s.callback({
    state: started.state,
    code: 'bnet-code',
    error: undefined,
    redirectUri: REDIRECT,
  });
  if (outcome.kind !== 'code') throw new Error(`expected a code, got ${outcome.kind}`);
  return { started, code: outcome.code };
}

describe('startPreviewSignIn spans (PSI-11)', () => {
  it('opens a span named preview-start', async () => {
    await setup().start({ returnOrigin: PREVIEW });

    expect(spanNamed('identity.preview-start')).toBeDefined();
  });
});

describe('completePreviewCallback guards and spans (PSI-03, PSI-05, PSI-11)', () => {
  it('opens a span named preview-callback', async () => {
    const s = setup();
    await s.callback({ state: undefined, code: undefined, error: undefined, redirectUri: REDIRECT });

    expect(spanNamed('identity.preview-callback')).toBeDefined();
  });

  it('does not look an empty state up: an attempt stored under the empty state is not taken', async () => {
    const s = setup();
    await s.store.insertAttempt({
      stateHash: s.hasher.hash('preview-state', ''),
      verifier: 'v'.repeat(43),
      returnOrigin: PREVIEW,
      binderHash: s.hasher.hash('preview-binder', 'b'.repeat(43)),
      expiresAt: new Date(START.getTime() + PREVIEW_ATTEMPT_LIFETIME_MS),
    });

    const outcome = await s.callback({
      state: '',
      code: 'bnet-code',
      error: undefined,
      redirectUri: REDIRECT,
    });

    expect(outcome).toEqual({ kind: 'not-preview' });
    expect(s.store.attemptCount()).toBe(1);
    expect(s.battleNet.exchanges).toHaveLength(0);
  });

  it('fails a sign-in that carries both a provider error and a code, and exchanges nothing', async () => {
    const s = setup();
    const started = await s.start({ returnOrigin: PREVIEW });

    const outcome = await s.callback({
      state: started.state,
      code: 'bnet-code',
      error: 'access_denied',
      redirectUri: REDIRECT,
    });

    expect(outcome).toEqual({ kind: 'failed', returnOrigin: PREVIEW });
    expect(s.battleNet.exchanges).toHaveLength(0);
    expect(s.store.codeCount()).toBe(0);
  });

  it('puts the account id on the span of a good callback and no secret', async () => {
    const s = setup();
    const { started, code } = await toCode(s);

    const attributes = spanNamed('identity.preview-callback').attributes;

    expect(attributes[D2R_ACCOUNT_ID]).toEqual(expect.any(String));
    expect(JSON.stringify(attributes)).not.toContain(code);
    expect(JSON.stringify(attributes)).not.toContain(started.state);
  });
});

describe('exchangePreviewCode spans (PSI-04, PSI-05, PSI-11)', () => {
  it('opens a span named preview-exchange-code and records the outcome of a refusal', async () => {
    const s = setup();

    await s.exchange({ code: 'short', origin: PREVIEW, binder: undefined });

    expect(spanNamed('identity.preview-exchange-code').attributes).toEqual({ outcome: 'bad-request' });
  });

  it('records wrong-origin when the request has no Origin', async () => {
    const s = setup();
    const { started, code } = await toCode(s);

    const result = await s.exchange({ code, origin: undefined, binder: started.binder });

    expect(result).toEqual({ ok: false, error: 'wrong-origin' });
    expect(spanNamed('identity.preview-exchange-code').attributes).toEqual({ outcome: 'wrong-origin' });
  });

  it('records ok and the account id on a good exchange', async () => {
    const s = setup();
    const { started, code } = await toCode(s);
    exporter.reset();

    const result = await s.exchange({ code, origin: PREVIEW, binder: started.binder });

    if (!result.ok) throw new Error('expected a session');
    expect(spanNamed('identity.preview-exchange-code').attributes).toEqual({
      outcome: 'ok',
      [D2R_ACCOUNT_ID]: result.value.accountId,
    });
  });
});
