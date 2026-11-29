import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import type { RoomListReader } from '../../application/ports.ts';
import { listingOfRecord, type RoomListing } from '../../domain/room-listing.ts';
import { knownTags } from '../../domain/room-tags.ts';
import type { LobbyDatabase } from './schema.ts';

/**
 * Kysely RoomListReader: one statement over `lobby.rooms` with the members still in each room counted, served by
 * `lobby_rooms_listed_idx`. The domain decides which of those rows are listed (a full room, a room with no facts, an
 * activity the list does not name), so the SQL and the rule cannot disagree.
 */
export class PostgresRoomListReader implements RoomListReader {
  readonly #db: Kysely<LobbyDatabase>;

  constructor(db: Kysely<LobbyDatabase>) {
    this.#db = db;
  }

  async listLive(region: 'americas' | 'europe' | 'asia'): Promise<RoomListing[]> {
    const rows = await this.#db
      .selectFrom('lobby.rooms as r')
      .innerJoin('lobby.runs as u', (join) =>
        join.onRef('u.room_id', '=', 'r.id').onRef('u.number', '=', 'r.current_run'),
      )
      .select([
        'r.id',
        'r.mode',
        'r.activity',
        'r.difficulty',
        'r.stage',
        'r.ladder',
        'r.era',
        'r.capacity',
        'r.tags',
        'u.game_name',
      ])
      .select((eb) =>
        eb
          .selectFrom('lobby.members as m')
          .select(sql<number>`count(*)::int`.as('n'))
          .whereRef('m.room_id', '=', 'r.id')
          .where('m.left_at', 'is', null)
          .as('members'),
      )
      .where('r.region', '=', region)
      .where('r.capacity', 'is not', null)
      .where('r.stage', 'not in', ['closed', 'expired'])
      .orderBy('r.created_at')
      .orderBy('r.id')
      .execute();
    return rows.flatMap((row) => {
      const listed = listingOfRecord({
        id: row.id,
        mode: row.mode,
        activity: row.activity,
        difficulty: row.difficulty,
        stage: row.stage,
        gameName: row.game_name,
        members: row.members ?? 0,
        tags: knownTags(row.tags),
        facts:
          row.ladder !== null && row.era !== null && row.capacity !== null
            ? { region, ladder: row.ladder, era: row.era, capacity: row.capacity }
            : null,
      });
      return listed === null ? [] : [listed];
    });
  }
}
