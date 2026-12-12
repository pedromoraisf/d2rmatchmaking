// The account's current memberships, read by index (ended-room-list ERL-05). `lobby.members` is keyed by
// `(room_id, account_id)`, so a read by account scanned the table; the partial index holds only members who have not left.
import { type Kysely, sql } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql
    .raw(
      `create index lobby_members_account_idx on lobby.members (account_id)
         where left_at is null`,
    )
    .execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql.raw('drop index lobby.lobby_members_account_idx').execute(db);
}
