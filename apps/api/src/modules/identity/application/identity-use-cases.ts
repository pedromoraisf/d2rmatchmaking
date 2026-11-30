import type { Clock, IdGenerator, RandomSource, SpanDetail } from '../../../shared-kernel/index.ts';
import { createIsLinked } from './account-links.ts';
import { createAuthenticateSession } from './authenticate-session.ts';
import { createGetMe } from './get-me.ts';
import {
  createCompletePreviewCallback,
  createExchangePreviewCode,
  createStartPreviewSignIn,
} from './preview-sign-in.ts';
import type {
  AccountRepository,
  BattleNetOAuth,
  PreviewSignInStore,
  SecretHasher,
  SessionRepository,
} from './ports.ts';
import { createSetRegion } from './set-region.ts';
import { createSignInTestAccount } from './sign-in-test-account.ts';
import { createSignInWithBattleNet } from './sign-in-with-battle-net.ts';
import { createSignOut } from './sign-out.ts';

export interface IdentityDeps {
  readonly accounts: AccountRepository;
  readonly sessions: SessionRepository;
  readonly hasher: SecretHasher;
  readonly clock: Clock;
  readonly random: RandomSource;
  readonly ids: IdGenerator;
  /** The Battle.net OAuth edge: the real adapter when the credentials are configured, otherwise a refusing stand-in. */
  readonly battleNet: BattleNetOAuth;
  /** Full-tier span fields (OBT-04); nothing is recorded when unset. */
  readonly spanDetail?: SpanDetail;
  /** Preview sign-in (PSI-07): the store and the code lifetime. Absent: the mode is off and no use case exists. */
  readonly previewSignIn?:
    { readonly store: PreviewSignInStore; readonly codeTtlSeconds: number } | undefined;
  /** Whether test accounts count as linked (staging endpoints). Off by default. */
  readonly stagingEndpoints?: boolean;
}

/** Builds the Identity use cases over their ports. */
export function createIdentityUseCases(deps: IdentityDeps) {
  const preview = deps.previewSignIn;
  const previewDeps =
    preview === undefined
      ? undefined
      : { ...deps, store: preview.store, codeTtlSeconds: preview.codeTtlSeconds };
  return {
    startPreviewSignIn: previewDeps === undefined ? undefined : createStartPreviewSignIn(previewDeps),
    completePreviewCallback:
      previewDeps === undefined ? undefined : createCompletePreviewCallback(previewDeps),
    exchangePreviewCode: previewDeps === undefined ? undefined : createExchangePreviewCode(previewDeps),
    signInTestAccount: createSignInTestAccount(deps),
    signInWithBattleNet: createSignInWithBattleNet(deps),
    authenticateSession: createAuthenticateSession(deps),
    getMe: createGetMe(deps),
    signOut: createSignOut(deps),
    setRegion: createSetRegion(deps),
    isLinked: createIsLinked({ accounts: deps.accounts, stagingEndpoints: deps.stagingEndpoints ?? false }),
  };
}

export type IdentityUseCases = ReturnType<typeof createIdentityUseCases>;
