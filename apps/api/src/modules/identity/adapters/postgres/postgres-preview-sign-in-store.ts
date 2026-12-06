import type { Kysely } from 'kysely';
import type { PreviewAttempt, PreviewCodeGrant, PreviewSignInStore } from '../../application/ports.ts';
import type { IdentityDatabase } from './schema.ts';

/**
 * Kysely PreviewSignInStore over `identity.preview_sign_ins`. Each `take` is one `DELETE … RETURNING`, so two requests
 * that present the same state or code race to one winner and the loser sees nothing (PSI-03, PSI-05).
 */
export class PostgresPreviewSignInStore implements PreviewSignInStore {
  readonly #db: Kysely<IdentityDatabase>;

  constructor(db: Kysely<IdentityDatabase>) {
    this.#db = db;
  }

  async insertAttempt(attempt: PreviewAttempt): Promise<void> {
    await this.#db
      .insertInto('identity.preview_sign_ins')
      .values({
        state_hash: attempt.stateHash,
        verifier: attempt.verifier,
        return_origin: attempt.returnOrigin,
        binder_hash: attempt.binderHash,
        code_hash: null,
        account_id: null,
        expires_at: attempt.expiresAt,
      })
      .execute();
  }

  async takeAttempt(stateHash: string): Promise<PreviewAttempt | null> {
    const row = await this.#db
      .deleteFrom('identity.preview_sign_ins')
      .where('state_hash', '=', stateHash)
      .where('code_hash', 'is', null)
      .returning(['verifier', 'return_origin', 'binder_hash', 'expires_at'])
      .executeTakeFirst();
    if (row === undefined || row.verifier === null) {
      return null;
    }
    return {
      stateHash,
      verifier: row.verifier,
      returnOrigin: row.return_origin,
      binderHash: row.binder_hash,
      expiresAt: row.expires_at,
    };
  }

  async insertCode(grant: PreviewCodeGrant): Promise<void> {
    await this.#db
      .insertInto('identity.preview_sign_ins')
      .values({
        state_hash: grant.stateHash,
        verifier: null,
        return_origin: grant.returnOrigin,
        binder_hash: grant.binderHash,
        code_hash: grant.codeHash,
        account_id: grant.accountId,
        expires_at: grant.expiresAt,
      })
      .execute();
  }

  async takeCode(codeHash: string): Promise<PreviewCodeGrant | null> {
    const row = await this.#db
      .deleteFrom('identity.preview_sign_ins')
      .where('code_hash', '=', codeHash)
      .returning(['state_hash', 'account_id', 'return_origin', 'binder_hash', 'expires_at'])
      .executeTakeFirst();
    if (row === undefined || row.account_id === null) {
      return null;
    }
    return {
      stateHash: row.state_hash,
      codeHash,
      accountId: row.account_id,
      returnOrigin: row.return_origin,
      binderHash: row.binder_hash,
      expiresAt: row.expires_at,
    };
  }

  async sweep(now: Date): Promise<void> {
    await this.#db.deleteFrom('identity.preview_sign_ins').where('expires_at', '<', now).execute();
  }
}
