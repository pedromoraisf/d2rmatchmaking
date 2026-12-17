// Rooms opened from the room list (open-rooms OPR-01, OPR-02, D-08). Additive: the tags of a room (a closed set, at most
// three, no repeat) and how the room came to be. A room that already exists is a room a match formed with no tag.
import { type Kysely, sql } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql
    .raw(
      `alter table lobby.rooms
         add column tags text[] not null default '{}'
           check (
             tags <@ array['teleporter', 'leechers-welcome', 'no-leechers', 'beginners-welcome', 'fast-runs', 'chill']
             and cardinality(tags) <= 3
           ),
         add column source text not null default 'match' check (source in ('match', 'list'))`,
    )
    .execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql.raw('alter table lobby.rooms drop column tags, drop column source').execute(db);
}
