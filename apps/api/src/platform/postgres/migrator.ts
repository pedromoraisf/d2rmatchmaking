import type { Kysely } from 'kysely';
import { Migrator, type Migration, type MigrationProvider } from 'kysely/migration';
import * as skeleton from '../../../migrations/0001_skeleton.ts';
import * as outboxTraceContext from '../../../migrations/0002_outbox_trace_context.ts';
import * as roomTraceContext from '../../../migrations/0003_room_trace_context.ts';
import * as accountBnetSub from '../../../migrations/0004_account_bnet_sub.ts';
import * as battletagNotUnique from '../../../migrations/0005_battletag_not_unique.ts';
import * as identityCharacters from '../../../migrations/0006_identity_characters.ts';
import * as charactersNameCi from '../../../migrations/0007_characters_name_ci.ts';
import * as charactersDeclaredLadderEra from '../../../migrations/0008_characters_declared_ladder_era.ts';
import * as matchmakingPenalties from '../../../migrations/0009_matchmaking_penalties.ts';
import * as lobbyRoomStages from '../../../migrations/0010_lobby_room_stages.ts';
import * as lobbyMemberElsewhere from '../../../migrations/0011_lobby_member_elsewhere.ts';
import * as roomListing from '../../../migrations/0012_room_listing.ts';
import * as lobbyNextGameNumber from '../../../migrations/0013_lobby_next_game_number.ts';
import * as openRooms from '../../../migrations/0014_open_rooms.ts';
import * as previewSignIns from '../../../migrations/0015_preview_sign_ins.ts';
import * as lobbyMembersAccount from '../../../migrations/0016_lobby_members_account.ts';
import * as lobbyMemberGameClosed from '../../../migrations/0017_lobby_member_game_closed.ts';

/**
 * Every migration of the API, by name. Kysely applies them in name order. The list lives here, not in `main/`, so the
 * module integration tests can migrate their databases without importing the composition root (nobody-imports-main).
 */
const MIGRATIONS: Readonly<Record<string, Migration>> = {
  '0001_skeleton': skeleton,
  '0002_outbox_trace_context': outboxTraceContext,
  '0003_room_trace_context': roomTraceContext,
  '0004_account_bnet_sub': accountBnetSub,
  '0005_battletag_not_unique': battletagNotUnique,
  '0006_identity_characters': identityCharacters,
  '0007_characters_name_ci': charactersNameCi,
  '0008_characters_declared_ladder_era': charactersDeclaredLadderEra,
  '0009_matchmaking_penalties': matchmakingPenalties,
  '0010_lobby_room_stages': lobbyRoomStages,
  '0011_lobby_member_elsewhere': lobbyMemberElsewhere,
  '0012_room_listing': roomListing,
  '0013_lobby_next_game_number': lobbyNextGameNumber,
  '0014_open_rooms': openRooms,
  '0015_preview_sign_ins': previewSignIns,
  '0016_lobby_members_account': lobbyMembersAccount,
  '0017_lobby_member_game_closed': lobbyMemberGameClosed,
};

const provider: MigrationProvider = {
  getMigrations: () => Promise.resolve(MIGRATIONS),
};

/**
 * Moves the database to `migration`, up or down, and returns the names this call applied or reverted. Used by the
 * migration tests to step back; the application only ever migrates to the latest.
 */
export async function migrateTo<DB>(db: Kysely<DB>, migration: string): Promise<string[]> {
  const migrator = new Migrator({ db, provider });
  const { error, results } = await migrator.migrateTo(migration);
  if (error !== undefined) {
    throw error;
  }
  return (results ?? [])
    .filter((result) => result.status === 'Success')
    .map((result) => result.migrationName);
}

/**
 * Applies every pending migration and returns the names this call applied: an empty list when the database is up to
 * date. A failing migration rejects with its error; Kysely rolls back that migration.
 */
export async function migrateToLatest<DB>(db: Kysely<DB>): Promise<string[]> {
  const migrator = new Migrator({ db, provider });
  const { error, results } = await migrator.migrateToLatest();
  if (error !== undefined) {
    throw error;
  }
  return (results ?? [])
    .filter((result) => result.status === 'Success')
    .map((result) => result.migrationName);
}
