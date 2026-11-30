// The number of the game name reserved for a room's next run (room-screens RSC-13, RSC-27): drawn from the sequence when a
// run opens, so the site can show the name before the host starts the run. Nullable with no default: a room opened before
// this column holds no reservation, and the host's next run then draws a number as it always did. A reserved number the room
// never uses leaves a gap in the sequence, which ADR 017 allows ("a sequence number").
import { type Kysely, sql } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql.raw('alter table lobby.rooms add column next_game_number int null').execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql.raw('alter table lobby.rooms drop column next_game_number').execute(db);
}
