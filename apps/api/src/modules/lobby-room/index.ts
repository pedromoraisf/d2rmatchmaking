import type { LobbyRoomUseCases } from './application/lobby-room-use-cases.ts';

export { createLobbyRoomUseCases } from './application/lobby-room-use-cases.ts';
export type {
  AssignmentSnapshot,
  LobbyRoomDeps,
  LobbyRoomUseCases,
  ObservationBody,
  RecordObservationError,
  RoomSnapshot,
} from './application/lobby-room-use-cases.ts';
export { createListingProjector, LISTING_WINDOW_MS } from './application/listing-projector.ts';
export type {
  ListingProjector,
  ListingProjectorDeps,
  ListSnapshot,
} from './application/listing-projector.ts';
export { createKeyedLock } from './application/keyed-lock.ts';
export type { KeyedLock } from './application/keyed-lock.ts';
export { createOpenRoomUseCases } from './application/open-room-use-cases.ts';
export type {
  CreateRoomError,
  CreateRoomRequest,
  JoinRoomError,
  JoinRoomRequest,
  OpenRoomDeps,
  OpenRoomUseCases,
} from './application/open-room-use-cases.ts';
export { createRoomListUseCases } from './application/room-list-use-cases.ts';
export type {
  ListedRoomRow,
  ListRoomsAnswer,
  ListRoomsError,
  ListRoomsRequest,
  RoomListDeps,
  RoomListUseCases,
} from './application/room-list-use-cases.ts';
export type {
  AccountRefusal,
  AccountRegions,
  CharacterEligibility,
  QueueExit,
  RoomCreationLimits,
  RoomEntryChecks,
  RoomListReader,
} from './application/ports.ts';
export { LISTED_ACTIVITIES, rowOf } from './domain/room-listing.ts';
export type { ListedActivity, RoomListing, RoomRowFacts, UnlistedReason } from './domain/room-listing.ts';
export type { Fit, FitCharacter, FitReason, LevelFloors } from './domain/room-fit.ts';
export type { GameNameSequence, LobbyRoomRepository, ObservationRepository } from './application/ports.ts';

/** The Lobby Room public port: the use cases the platform's subscribers and route plugins call (design.md § Lobby Room). */
export type LobbyRoomPort = LobbyRoomUseCases;
