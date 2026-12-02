// Preview sign-in (PSI-01, PSI-03 to PSI-06; design.md). A feature preview cannot be a Battle.net callback, so the sign-in
// goes through the staging callback and comes back to the preview with a one-use code. Nothing here is a cookie: the
// routes carry the binder, the use cases check it. No code, state, verifier or binder is ever an attribute or an error.
import { createHash } from 'node:crypto';
import { DEFAULT_REGION, type AccountRegion } from '../domain/account.ts';
import { Session } from '../domain/session.ts';
import {
  annotateActiveSpan,
  err,
  journeyIds,
  ok,
  withSpan,
  type Clock,
  type IdGenerator,
  type RandomSource,
  type Result,
  type SpanDetail,
} from '../../../shared-kernel/index.ts';
import { startOAuthAttempt } from './oauth-state.ts';
import type {
  AccountRepository,
  BattleNetOAuth,
  PreviewSignInStore,
  SecretHasher,
  SessionRepository,
} from './ports.ts';
import { newSessionToken } from './session-token.ts';
import { accountForSignIn } from './sign-in-with-battle-net.ts';

/** The attempt lives as long as a normal sign-in's state: ten minutes (PSI-01). */
export const PREVIEW_ATTEMPT_LIFETIME_MS = 10 * 60 * 1000;

/** A code and a binder are 32 random bytes in base64url: 43 characters. Anything else is refused before any lookup. */
const SECRET_SHAPE = /^[A-Za-z0-9_-]{43}$/;

export interface PreviewSignInDeps {
  readonly store: PreviewSignInStore;
  readonly accounts: AccountRepository;
  readonly sessions: SessionRepository;
  readonly hasher: SecretHasher;
  readonly clock: Clock;
  readonly random: RandomSource;
  readonly ids: IdGenerator;
  readonly battleNet: BattleNetOAuth;
  /** `PREVIEW_SIGN_IN_CODE_TTL_SECONDS` (PSI-06), read in `main/`. */
  readonly codeTtlSeconds: number;
  readonly spanDetail?: SpanDetail;
}

function secret(random: RandomSource): string {
  return Buffer.from(random.bytes(32)).toString('base64url');
}

export interface PreviewStart {
  /** The `state` to send to Battle.net. */
  readonly state: string;
  readonly codeChallenge: string;
  /** The value of the binder cookie the route sets on the preview's address. */
  readonly binder: string;
}

export type PreviewCallbackOutcome =
  | { readonly kind: 'not-preview' }
  | { readonly kind: 'failed'; readonly returnOrigin: string }
  | { readonly kind: 'code'; readonly returnOrigin: string; readonly code: string };

export type PreviewExchangeFailure =
  'bad-request' | 'unknown-code' | 'expired' | 'wrong-origin' | 'wrong-binder';

export interface PreviewSession {
  readonly accountId: string;
  readonly displayName: string;
  readonly sessionToken: string;
  readonly region: AccountRegion;
}

/** Hashes two equal-length hex strings in constant time of their content; unequal lengths are unequal. */
function sameHash(a: string, b: string): boolean {
  const left = createHash('sha256').update(a).digest();
  const right = createHash('sha256').update(b).digest();
  return left.equals(right);
}

/**
 * Starts an attempt for an already validated return address: a state, a PKCE pair and a binder, the attempt stored for
 * ten minutes. Sweeps expired rows first, so rows never pile up (PSI-06).
 */
export function createStartPreviewSignIn(deps: PreviewSignInDeps) {
  return (input: { readonly returnOrigin: string }): Promise<PreviewStart> =>
    withSpan('identity.preview-start', {}, async () => {
      const now = deps.clock.now();
      await deps.store.sweep(now);
      const attempt = startOAuthAttempt(deps.random, now);
      const binder = secret(deps.random);
      await deps.store.insertAttempt({
        stateHash: deps.hasher.hash('preview-state', attempt.state),
        verifier: attempt.verifier,
        returnOrigin: input.returnOrigin,
        binderHash: deps.hasher.hash('preview-binder', binder),
        expiresAt: new Date(now.getTime() + PREVIEW_ATTEMPT_LIFETIME_MS),
      });
      return { state: attempt.state, codeChallenge: attempt.codeChallenge, binder };
    });
}

/**
 * The callback of a preview's sign-in. The state names a stored attempt, used once: it is deleted before anything else
 * happens. A state that names none is `not-preview` and the route checks the browser's cookie as before (PSI-08). A
 * failed or late sign-in returns to the preview with no code (PSI-05); a good one gets a code that lives
 * `codeTtlSeconds` and is bound to the attempt's return address and binder (PSI-03).
 */
export function createCompletePreviewCallback(deps: PreviewSignInDeps) {
  return (input: {
    readonly state: string | undefined;
    readonly code: string | undefined;
    readonly error: string | undefined;
    readonly redirectUri: string;
  }): Promise<PreviewCallbackOutcome> =>
    withSpan('identity.preview-callback', {}, async (): Promise<PreviewCallbackOutcome> => {
      if (input.state === undefined || input.state === '') {
        return { kind: 'not-preview' };
      }
      const stateHash = deps.hasher.hash('preview-state', input.state);
      const attempt = await deps.store.takeAttempt(stateHash);
      if (attempt === null) {
        return { kind: 'not-preview' };
      }
      const now = deps.clock.now();
      const failed: PreviewCallbackOutcome = { kind: 'failed', returnOrigin: attempt.returnOrigin };
      if (
        now.getTime() >= attempt.expiresAt.getTime() ||
        input.error !== undefined ||
        input.code === undefined ||
        input.code === ''
      ) {
        return failed;
      }
      const exchanged = await deps.battleNet.exchange({
        code: input.code,
        verifier: attempt.verifier,
        redirectUri: input.redirectUri,
      });
      if (!exchanged.ok) {
        return failed;
      }
      const account = await accountForSignIn(deps, exchanged.value.sub, exchanged.value.battletag);
      annotateActiveSpan(journeyIds({ accountId: account.id }));
      const code = secret(deps.random);
      await deps.store.insertCode({
        stateHash,
        codeHash: deps.hasher.hash('preview-code', code),
        accountId: account.id,
        returnOrigin: attempt.returnOrigin,
        binderHash: attempt.binderHash,
        expiresAt: new Date(now.getTime() + deps.codeTtlSeconds * 1000),
      });
      return { kind: 'code', returnOrigin: attempt.returnOrigin, code };
    });
}

/**
 * Exchanges a code for a session (PSI-04). The code is deleted the moment it is presented, whoever presents it (PSI-05);
 * only then are its expiry, the request's `Origin` and the binder checked. Every refusal is the same to the caller; the
 * span says which in a bounded `outcome`. The session token is always new.
 */
export function createExchangePreviewCode(deps: PreviewSignInDeps) {
  return (input: {
    readonly code: string;
    readonly origin: string | undefined;
    readonly binder: string | undefined;
  }): Promise<Result<PreviewSession, PreviewExchangeFailure>> =>
    withSpan('identity.preview-exchange-code', {}, async () => {
      const refuse = (reason: PreviewExchangeFailure): Result<PreviewSession, PreviewExchangeFailure> => {
        annotateActiveSpan({ outcome: reason });
        return err(reason);
      };
      if (!SECRET_SHAPE.test(input.code)) {
        return refuse('bad-request');
      }
      const grant = await deps.store.takeCode(deps.hasher.hash('preview-code', input.code));
      if (grant === null) {
        return refuse('unknown-code');
      }
      const now = deps.clock.now();
      if (now.getTime() >= grant.expiresAt.getTime()) {
        return refuse('expired');
      }
      // Stryker disable next-line ConditionalExpression: equivalent — a missing Origin is unequal to the stored string, so the `=== undefined` operand changes nothing
      if (input.origin === undefined || input.origin !== grant.returnOrigin) {
        return refuse('wrong-origin');
      }
      if (
        input.binder === undefined ||
        !SECRET_SHAPE.test(input.binder) ||
        !sameHash(deps.hasher.hash('preview-binder', input.binder), grant.binderHash)
      ) {
        return refuse('wrong-binder');
      }
      const account = await deps.accounts.findById(grant.accountId);
      if (account === null) {
        return refuse('unknown-code');
      }
      const session = Session.open(account.id, now);
      const sessionToken = newSessionToken(deps.random);
      await deps.sessions.insert({
        tokenHash: deps.hasher.hash('session', sessionToken),
        accountId: account.id,
        expiresAt: session.expiresAt,
      });
      annotateActiveSpan({ outcome: 'ok', ...journeyIds({ accountId: account.id }) });
      return ok({
        accountId: account.id,
        displayName: account.displayName,
        sessionToken,
        region: account.region ?? DEFAULT_REGION,
      });
    });
}
