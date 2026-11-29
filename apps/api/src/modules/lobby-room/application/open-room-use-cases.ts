import {
  D2R_DIFFICULTY,
  D2R_QUEUE_MODE,
  D2R_ROOM_ACTIVITY,
  D2R_ROOM_MEMBERS,
  D2R_ROOM_OUTCOME,
} from '@d2rmm/telemetry';
import {
  annotateActiveSpan,
  err,
  ok,
  activeTraceparent,
  withSpan,
  type Clock,
  type IdGenerator,
  type Outbox,
  type Result,
  type UnitOfWork,
} from '../../../shared-kernel/index.ts';
import { LobbyRoom, type JoinRefusal } from '../domain/lobby-room.ts';
import { fitOf, type FitReason, type LevelFloors } from '../domain/room-fit.ts';
import { fitRoomOf, modeOfActivity, type ListedActivity } from '../domain/room-listing.ts';
import { parseTags } from '../domain/room-tags.ts';
import type { GameDifficulty } from '../domain/game-name.ts';
import type { KeyedLock } from './keyed-lock.ts';
import type {
  AccountRefusal,
  AccountRegions,
  CharacterEligibility,
  GameNameSequence,
  LobbyRoomRepository,
  QueueExit,
  RoomCreationLimits,
  RoomMetrics,
  RoomEntryChecks,
  RoomTraceContexts,
} from './ports.ts';
import { isRoomCreationLimited } from './room-creation-limit.ts';

export interface OpenRoomDeps {
  readonly rooms: LobbyRoomRepository;
  readonly sequence: GameNameSequence;
  readonly ids: IdGenerator;
  readonly uow: UnitOfWork;
  readonly outbox: Outbox;
  readonly clock: Clock;
  readonly traceContexts: RoomTraceContexts;
  readonly regions: AccountRegions;
  readonly characters: CharacterEligibility;
  readonly floors: LevelFloors;
  readonly entry: RoomEntryChecks;
  readonly queue: QueueExit;
  readonly limits: RoomCreationLimits;
  /** Counts the rooms opened from the list and the joins refused (OPR-14). */
  readonly roomMetrics: RoomMetrics;
  /** The lock the other room use cases hold, so a join and an observation of one room never interleave. */
  readonly lock: KeyedLock;
}

export interface CreateRoomRequest {
  readonly accountId: string;
  readonly characterId: string;
  readonly activity: ListedActivity;
  readonly difficulty: GameDifficulty;
  readonly tags: readonly string[];
}

export interface JoinRoomRequest {
  readonly accountId: string;
  readonly roomId: string;
  readonly characterId: string;
}

/** Why a creation is refused (OPR-02, OPR-03, OPR-04). The route maps each to its status. */
export type CreateRoomError =
  | 'unauthenticated'
  | 'invalid-tags'
  | 'too-many-rooms'
  | AccountRefusal
  | 'not-your-character'
  | 'undeclared-character'
  | 'difficulty-locked'
  | 'below-floor'
  | 'already-in-room'
  | 'in-ready-check'
  | 'unsupported-difficulty';

/** Why a join is refused (OPR-03, OPR-04, OPR-07, OPR-08): a plain reason, or the fit reasons that apply. */
export type JoinRoomError =
  | 'unauthenticated'
  | AccountRefusal
  | 'not-your-character'
  | 'already-in-room'
  | 'in-ready-check'
  | 'room-not-found'
  | Exclude<JoinRefusal, 'already-member'>
  | { readonly error: 'not-fit'; readonly reasons: readonly FitReason[] };

/** The bounded name a refusal goes by in a span and a counter: the reason, never an id. */
function refusalName(error: CreateRoomError | JoinRoomError): string {
  return typeof error === 'string' ? error : error.error;
}

export interface OpenRoomUseCases {
  /** Opens a room from the list with the player as its host (OPR-01). The room is the one `getCurrentRoom` then returns. */
  createRoom(request: CreateRoomRequest): Promise<Result<{ readonly roomId: string }, CreateRoomError>>;
  /** Puts the player in an open room, with no queue and no ready check (OPR-06). */
  joinRoom(request: JoinRoomRequest): Promise<Result<{ readonly roomId: string }, JoinRoomError>>;
}

/**
 * Creating a room and joining one (FR-37, FR-26). The checks run in the order the queue's join makes them: the account
 * (INV-03), the character, one room or ready check at a time (INV-04), then the room's own rules; the quick-match ticket
 * is removed only after every refusal is behind us, so a refused attempt never costs it (design.md § Application).
 */
export function createOpenRoomUseCases(deps: OpenRoomDeps): OpenRoomUseCases {
  const { locked } = deps.lock;

  /** The account is a member of a room that has not ended (INV-04). */
  async function inOpenRoom(accountId: string): Promise<boolean> {
    const room = await deps.rooms.findNewestByAccount(accountId);
    return (
      room !== null &&
      room.stage !== 'closed' &&
      room.stage !== 'expired' &&
      room.members.some((member) => member.accountId === accountId)
    );
  }

  /** `already-in-room` or `in-ready-check` when the account is in either, else null. */
  async function occupied(accountId: string): Promise<'already-in-room' | 'in-ready-check' | null> {
    if (await inOpenRoom(accountId)) {
      return 'already-in-room';
    }
    return (await deps.entry.inReadyCheck(accountId)) ? 'in-ready-check' : null;
  }

  function attemptCreate(
    request: CreateRoomRequest,
  ): Promise<Result<{ readonly roomId: string }, CreateRoomError>> {
    return locked(`account:${request.accountId}`, async () => {
      const tags = parseTags(request.tags);
      if (!tags.ok) {
        return err('invalid-tags');
      }
      const now = deps.clock.now();
      const region = await deps.regions.regionOf(request.accountId);
      if (region === null) {
        return err('unauthenticated');
      }
      if (isRoomCreationLimited(await deps.limits.timestamps(request.accountId), now)) {
        return err('too-many-rooms');
      }
      const refusal = await deps.entry.accountRefusal(request.accountId);
      if (refusal !== null) {
        return err(refusal);
      }
      const character = await deps.characters.characterOf(request.accountId, request.characterId);
      if (character === null) {
        return err('not-your-character');
      }
      if (character.ladder === null || character.era === null) {
        return err('undeclared-character');
      }
      // The room takes its ladder, core and era from this character, so only the entry rule can refuse it.
      const fit = fitOf(
        {
          mode: modeOfActivity(request.activity),
          difficulty: request.difficulty,
          ladder: character.ladder,
          core: character.hardcore ? 'hardcore' : 'softcore',
          era: character.era,
        },
        character,
        deps.floors,
      );
      if (!fit.ok) {
        return err(fit.reasons.includes('difficulty-locked') ? 'difficulty-locked' : 'below-floor');
      }
      const busy = await occupied(request.accountId);
      if (busy !== null) {
        return err(busy);
      }
      const n = await deps.sequence.next();
      // The run after this one is named now so the site shows it before the host starts it (room-screens RSC-13).
      const reservedN = await deps.sequence.next();
      const opened = LobbyRoom.open(
        {
          hostAccountId: request.accountId,
          hostCharacterId: request.characterId,
          activity: request.activity,
          difficulty: request.difficulty,
          tags: tags.value,
          region,
          ladder: `${character.hardcore ? 'hc' : 'sc'}-${character.ladder === 'ladder' ? 'ladder' : 'nonladder'}`,
          era: character.era,
        },
        n,
        deps.ids,
        now,
        reservedN,
      );
      if (!opened.ok) {
        return err(opened.error);
      }
      const { room, events } = opened.value;
      const traceparent = activeTraceparent();
      // Under Matchmaking's lock, so no queue join and no ready check of this account lands between the checks and the room
      // (INV-04). The ticket goes and the creation is counted only once the room is stored: a failed insert changes neither.
      return deps.queue.exclusive(
        async (queue): Promise<Result<{ readonly roomId: string }, CreateRoomError>> => {
          if (await queue.inReadyCheck(request.accountId)) {
            return err('in-ready-check');
          }
          await deps.uow.run(async (tx) => {
            await deps.rooms.insert(tx, room);
            await deps.outbox.append(tx, events);
            if (traceparent !== null) {
              await deps.traceContexts.record(tx, room.id, traceparent);
            }
          });
          await queue.leaveQueueOf(request.accountId);
          await deps.limits.record(request.accountId, now);
          return ok({ roomId: room.id });
        },
      );
    });
  }

  function createRoom(request: CreateRoomRequest) {
    return withSpan(
      'lobby.create-room',
      {
        [D2R_ROOM_ACTIVITY]: request.activity,
        [D2R_DIFFICULTY]: request.difficulty,
        [D2R_QUEUE_MODE]: modeOfActivity(request.activity),
      },
      async () => {
        const answer = await attemptCreate(request);
        annotateActiveSpan({
          [D2R_ROOM_OUTCOME]: answer.ok ? 'created' : refusalName(answer.error),
          ...(answer.ok ? { [D2R_ROOM_MEMBERS]: 1 } : {}),
        });
        if (answer.ok) {
          deps.roomMetrics.opened('list');
        }
        return answer;
      },
    );
  }

  function attemptJoin(
    request: JoinRoomRequest,
  ): Promise<Result<{ readonly roomId: string }, JoinRoomError>> {
    return locked(`account:${request.accountId}`, async () => {
      const region = await deps.regions.regionOf(request.accountId);
      if (region === null) {
        return err('unauthenticated');
      }
      const refusal = await deps.entry.accountRefusal(request.accountId);
      if (refusal !== null) {
        return err(refusal);
      }
      const character = await deps.characters.characterOf(request.accountId, request.characterId);
      if (character === null) {
        return err('not-your-character');
      }
      const busy = await occupied(request.accountId);
      if (busy !== null) {
        return err(busy);
      }
      return locked(request.roomId, async (): Promise<Result<{ readonly roomId: string }, JoinRoomError>> => {
        const room = await deps.rooms.findById(request.roomId);
        // A room of another region is as unknown as any id (D-07), and so is one that was never listed.
        if (room === null || room.listing === null || room.listing.region !== region) {
          return err('room-not-found');
        }
        annotateActiveSpan({
          [D2R_ROOM_ACTIVITY]: room.activity,
          [D2R_DIFFICULTY]: room.difficulty,
          [D2R_QUEUE_MODE]: room.mode,
        });
        const joined = room.join(request.accountId, request.characterId);
        if (!joined.ok) {
          return err(joined.error === 'already-member' ? 'already-in-room' : joined.error);
        }
        const fit = fitOf(
          fitRoomOf({ mode: room.mode, difficulty: room.difficulty, listing: room.listing }),
          character,
          deps.floors,
        );
        if (!fit.ok) {
          return err({ error: 'not-fit', reasons: fit.reasons });
        }
        // As in `createRoom`: under Matchmaking's lock, the ticket removed only after the member is stored (INV-04).
        return deps.queue.exclusive(
          async (queue): Promise<Result<{ readonly roomId: string }, JoinRoomError>> => {
            if (await queue.inReadyCheck(request.accountId)) {
              return err('in-ready-check');
            }
            await deps.uow.run(async (tx) => {
              await deps.rooms.save(tx, joined.value.room);
              await deps.outbox.append(tx, joined.value.events);
            });
            await queue.leaveQueueOf(request.accountId);
            annotateActiveSpan({ [D2R_ROOM_MEMBERS]: joined.value.room.members.length });
            return ok({ roomId: room.id });
          },
        );
      });
    });
  }

  function joinRoom(request: JoinRoomRequest) {
    return withSpan('lobby.join-room', {}, async () => {
      const answer = await attemptJoin(request);
      annotateActiveSpan({ [D2R_ROOM_OUTCOME]: answer.ok ? 'joined' : refusalName(answer.error) });
      if (!answer.ok) {
        deps.roomMetrics.joinRefused(refusalName(answer.error));
      }
      return answer;
    });
  }

  return { createRoom, joinRoom };
}
