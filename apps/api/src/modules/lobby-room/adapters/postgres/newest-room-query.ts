import type { Kysely } from 'kysely';
import type { LobbyDatabase } from './schema.ts';

/**
 * The id of the newest room an account is a current member of (ERL-05). It reads the account's memberships through
 * `lobby_members_account_idx` (members who have not left), orders by the room's creation instant (the game numbers come
 * from one global sequence, so creation order is game-number order, D3) with the id as a tie-breaker, and fetches one row.
 */
export function newestRoomIdQuery(db: Kysely<LobbyDatabase>, accountId: string) {
  return db
    .selectFrom('lobby.rooms as r')
    .innerJoin('lobby.members as m', 'm.room_id', 'r.id')
    .select(['r.id'])
    .where('m.account_id', '=', accountId)
    .where('m.left_at', 'is', null)
    .orderBy('r.created_at', 'desc')
    .orderBy('r.id', 'desc')
    .limit(1);
}
