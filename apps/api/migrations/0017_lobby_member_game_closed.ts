// The run for which a member's agent reported the game not running (game-closed-mirror GCM-01). Null while the member's game is
// open or the member was read in the room's game since. The room's stage never depends on it. A stopped game sets it, a later
// GAME_NAME_SEEN of the room's game clears it.
import { type Kysely, sql } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql.raw('alter table lobby.members add column game_closed_run int null').execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql.raw('alter table lobby.members drop column game_closed_run').execute(db);
}
