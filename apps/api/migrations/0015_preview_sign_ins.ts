// Preview sign-in (PSI-01, PSI-03 to PSI-06, design.md § Data). One row is a sign-in started on a feature preview: first
// the attempt (the state, the PKCE verifier, the return address, the browser binder, ten minutes), then the one-use code
// that replaces it (the callback deletes the attempt, so the PKCE verifier goes with it, and inserts the code's row under
// the same state hash). Every secret is stored as a hash except the PKCE verifier, which only an attempt row holds. The
// code's row is deleted when the code is presented, and expired rows are swept.
import { type Kysely, sql } from 'kysely';

const UP_STATEMENTS: readonly string[] = [
  `create table identity.preview_sign_ins (
    state_hash text primary key,
    verifier text,
    return_origin text not null,
    binder_hash text not null,
    code_hash text unique,
    account_id uuid references identity.accounts,
    expires_at timestamptz not null,
    check ((code_hash is null) = (account_id is null) and (code_hash is null) = (verifier is not null))
  )`,
  'create index preview_sign_ins_expires_at on identity.preview_sign_ins (expires_at)',
];

const DOWN_STATEMENTS: readonly string[] = ['drop table identity.preview_sign_ins'];

async function runAll(db: Kysely<unknown>, statements: readonly string[]): Promise<void> {
  for (const statement of statements) {
    await sql.raw(statement).execute(db);
  }
}

export async function up(db: Kysely<unknown>): Promise<void> {
  await runAll(db, UP_STATEMENTS);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await runAll(db, DOWN_STATEMENTS);
}
