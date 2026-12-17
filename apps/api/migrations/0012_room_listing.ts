// The facts the room list needs (room-list RLS-01) and the account's region (D-02). Additive: the room columns are
// nullable on purpose, so a room opened before them is never listed and no value is invented for it; the account's
// region defaults to the Americas until the profile sets it.
import { type Kysely, sql } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql
    .raw(
      `alter table lobby.rooms
         add column region text null check (region in ('americas', 'europe', 'asia')),
         add column ladder text null check (ladder in ('sc-ladder', 'sc-nonladder', 'hc-ladder', 'hc-nonladder')),
         add column era text null check (era in ('lod', 'rotw', 'classic')),
         add column capacity smallint null check (capacity between 1 and 8)`,
    )
    .execute(db);
  await sql
    .raw(
      `create index lobby_rooms_listed_idx on lobby.rooms (region, created_at)
         where stage not in ('closed', 'expired') and capacity is not null`,
    )
    .execute(db);
  await sql
    .raw(
      `alter table identity.accounts
         add column region text not null default 'americas' check (region in ('americas', 'europe', 'asia'))`,
    )
    .execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql.raw('alter table identity.accounts drop column region').execute(db);
  await sql.raw('drop index lobby.lobby_rooms_listed_idx').execute(db);
  await sql
    .raw(
      'alter table lobby.rooms drop column region, drop column ladder, drop column era, drop column capacity',
    )
    .execute(db);
}
