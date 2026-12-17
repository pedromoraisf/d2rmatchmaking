import { D2R_REGION, D2R_ROOM_LIST_FILTERED, D2R_ROOM_LIST_ROWS } from '@d2rmm/telemetry';
import { annotateActiveSpan, err, ok, withSpan, type Result } from '../../../shared-kernel/index.ts';
import { fitOf, type Fit, type LevelFloors } from '../domain/room-fit.ts';
import {
  listingAcceptsJoin,
  matchesFilters,
  modeOfActivity,
  rowOf,
  type RoomFilters,
  type RoomListing,
  type RoomRowFacts,
} from '../domain/room-listing.ts';
import type { AccountRegions, CharacterEligibility, RoomListReader } from './ports.ts';

export interface RoomListDeps {
  readonly reader: RoomListReader;
  readonly regions: AccountRegions;
  readonly characters: CharacterEligibility;
  /** The level floors of leveling, from Matchmaking's entry rule: the fit rule never holds its own copy (design.md § Fit). */
  readonly floors: LevelFloors;
}

/** The request of `GET /v1/rooms`, parsed (RLS-05 … RLS-08). */
export interface ListRoomsRequest {
  readonly accountId: string;
  readonly filters: RoomFilters & { readonly freeSlot?: true; readonly joinable?: true };
  readonly characterId?: string;
}

/** One row of the answer: the facts, whether a join is accepted now and, with a character, its fit. */
export interface ListedRoomRow extends RoomRowFacts {
  readonly acceptsJoin: boolean;
  readonly fit?: Fit;
}

export interface ListRoomsAnswer {
  readonly region: 'americas' | 'europe' | 'asia';
  readonly rooms: readonly ListedRoomRow[];
}

/** Why a list request is refused: no such account, a character that is not the player's, or `joinable` with none. */
export type ListRoomsError = 'unauthenticated' | 'character-not-found' | 'character-required';

export interface RoomListUseCases {
  /** The open rooms of the player's region, filtered, oldest first (RLS-02 … RLS-09). */
  listRooms(request: ListRoomsRequest): Promise<Result<ListRoomsAnswer, ListRoomsError>>;
  /** The rows a stream snapshot carries for a region: the whole list, no filter (RLS-11). */
  snapshot(region: 'americas' | 'europe' | 'asia'): Promise<RoomListing[]>;
}

export function createRoomListUseCases(deps: RoomListDeps): RoomListUseCases {
  return {
    listRooms: (request) =>
      withSpan(
        'lobby.room-list.query',
        {
          [D2R_ROOM_LIST_FILTERED]:
            Object.values(request.filters).some((value) => value !== undefined) ||
            request.characterId !== undefined,
        },
        async (): Promise<Result<ListRoomsAnswer, ListRoomsError>> => {
          const { filters } = request;
          if (filters.joinable === true && request.characterId === undefined) {
            return err('character-required');
          }
          const region = await deps.regions.regionOf(request.accountId);
          if (region === null) {
            return err('unauthenticated');
          }
          const character =
            request.characterId === undefined
              ? undefined
              : await deps.characters.characterOf(request.accountId, request.characterId);
          if (character === null) {
            return err('character-not-found');
          }
          const listed = await deps.reader.listLive(region);
          const rooms = listed
            .filter((listing) => matchesFilters(listing, filters))
            .map((listing): ListedRoomRow => {
              const acceptsJoin = listingAcceptsJoin(listing);
              if (character === undefined) {
                return { ...rowOf(listing), acceptsJoin };
              }
              return {
                ...rowOf(listing),
                acceptsJoin,
                fit: fitOf(
                  {
                    mode: modeOfActivity(listing.activity),
                    difficulty: listing.difficulty,
                    ladder: listing.ladder,
                    core: listing.core,
                    era: listing.era,
                  },
                  character,
                  deps.floors,
                ),
              };
            })
            .filter((row) => filters.freeSlot !== true || row.acceptsJoin)
            .filter((row) => filters.joinable !== true || row.fit?.ok === true);
          annotateActiveSpan({ [D2R_REGION]: region, [D2R_ROOM_LIST_ROWS]: rooms.length });
          return ok({ region, rooms });
        },
      ),
    snapshot: (region) =>
      withSpan('lobby.room-list.snapshot', { [D2R_REGION]: region }, async () => {
        const rows = await deps.reader.listLive(region);
        annotateActiveSpan({ [D2R_ROOM_LIST_ROWS]: rows.length });
        return rows;
      }),
  };
}
