import { type Kysely, sql } from 'kysely';
import type { LobbyDatabase } from './schema.ts';

/**
 * The id of the newest room an account is a current member of (ERL-05). It reads the account's memberships through
 * `lobby_members_account_idx` (members who have not left), orders by the number at the end of the current run's game
 * name (D3, as before this feature) and fetches one row.
 */
export function newestRoomIdQuery(db: Kysely<LobbyDatabase>, accountId: string) {
  return db
    .selectFrom('lobby.rooms as r')
    .innerJoin('lobby.members as m', 'm.room_id', 'r.id')
    .innerJoin('lobby.runs as u', (join) =>
      join.onRef('u.room_id', '=', 'r.id').onRef('u.number', '=', 'r.current_run'),
    )
    .select(['r.id'])
    .where('m.account_id', '=', accountId)
    .where('m.left_at', 'is', null)
    .orderBy(sql`cast(substring(u.game_name from '[0-9]+$') as int)`, 'desc')
    .limit(1);
}
