// Creating a room from the list and joining one (open-rooms OPR-01 … OPR-08): `POST /v1/rooms` and `POST /v1/rooms/{id}/join`.
// Both change state, so both take the session and same-origin guards. A room's region, ladder, core and era never come from
// the client: the body schemas are strict (D-02).
import {
  CreateRoomRequest,
  ErrorResponse,
  Id,
  JoinRoomRequest,
  RoomRefusal,
  RoomView,
} from '@d2rmm/contracts';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { RoomSnapshot } from '../../application/lobby-room-use-cases.ts';
import type {
  CreateRoomError,
  JoinRoomError,
  OpenRoomUseCases,
} from '../../application/open-room-use-cases.ts';

type Guard = (request: FastifyRequest, reply: FastifyReply) => Promise<FastifyReply | undefined>;

export interface OpenRoomRouteDeps {
  readonly useCases: OpenRoomUseCases & {
    getCurrentRoom(input: { readonly accountId: string }): Promise<RoomSnapshot | null>;
  };
  readonly guards: { readonly requireSession: Guard; readonly requireSameOrigin: Guard };
}

type CreateRefusal = Exclude<CreateRoomError, 'unauthenticated'>;
type JoinRefusal = Exclude<JoinRoomError, 'unauthenticated'>;
type Refusal = CreateRefusal | JoinRefusal;

/** The status each refusal answers (design.md § Contract). An account with no session is 401 before this runs. */
export function statusOfRoomRefusal(error: JoinRefusal): 404 | 409 | 422;
export function statusOfRoomRefusal(error: CreateRefusal): 400 | 404 | 409 | 422 | 429;
export function statusOfRoomRefusal(error: Refusal): 400 | 404 | 409 | 422 | 429 {
  switch (typeof error === 'string' ? error : error.error) {
    case 'invalid-tags':
    case 'unsupported-difficulty':
      return 400;
    case 'too-many-rooms':
      return 429;
    case 'not-your-character':
    case 'room-not-found':
      return 404;
    case 'already-in-room':
    case 'in-ready-check':
    case 'room-full':
    case 'room-not-joinable':
    case 'room-closed':
      return 409;
    case 'not-linked':
    case 'agent-offline':
    case 'site-not-open':
    case 'undeclared-character':
    case 'difficulty-locked':
    case 'below-floor':
    case 'not-fit':
      return 422;
  }
}

function bodyOfRefusal(error: Refusal): RoomRefusal {
  return typeof error === 'string' ? { error } : { error: error.error, reasons: [...error.reasons] };
}

const REFUSED = {
  400: ErrorResponse,
  401: ErrorResponse,
  403: ErrorResponse,
  404: RoomRefusal,
  409: RoomRefusal,
  422: RoomRefusal,
} as const;

export function openRoomRoutes(app: FastifyInstance, deps: OpenRoomRouteDeps): void {
  const typed = app.withTypeProvider<ZodTypeProvider>();
  const { useCases, guards } = deps;

  typed.post(
    '/v1/rooms',
    {
      preHandler: [guards.requireSameOrigin, guards.requireSession],
      schema: {
        body: CreateRoomRequest,
        response: { 201: RoomView, ...REFUSED, 429: RoomRefusal },
      },
    },
    async (request, reply) => {
      const accountId = request.accountId;
      if (accountId === undefined) {
        return reply.code(401).send({ error: 'unauthenticated' });
      }
      const created = await useCases.createRoom({ accountId, ...request.body });
      if (!created.ok) {
        return created.error === 'unauthenticated'
          ? reply.code(401).send({ error: 'unauthenticated' })
          : reply.code(statusOfRoomRefusal(created.error)).send(bodyOfRefusal(created.error));
      }
      const room = await useCases.getCurrentRoom({ accountId });
      if (room === null) {
        return reply.code(404).send({ error: 'room-not-found' });
      }
      return reply.code(201).send({ ...room, members: [...room.members], runs: [...room.runs] });
    },
  );

  typed.post(
    '/v1/rooms/:id/join',
    {
      preHandler: [guards.requireSameOrigin, guards.requireSession],
      schema: {
        params: z.object({ id: Id }),
        body: JoinRoomRequest,
        response: { 200: RoomView, ...REFUSED },
      },
    },
    async (request, reply) => {
      const accountId = request.accountId;
      if (accountId === undefined) {
        return reply.code(401).send({ error: 'unauthenticated' });
      }
      const joined = await useCases.joinRoom({
        accountId,
        roomId: request.params.id,
        characterId: request.body.characterId,
      });
      if (!joined.ok) {
        return joined.error === 'unauthenticated'
          ? reply.code(401).send({ error: 'unauthenticated' })
          : reply.code(statusOfRoomRefusal(joined.error)).send(bodyOfRefusal(joined.error));
      }
      const room = await useCases.getCurrentRoom({ accountId });
      if (room === null) {
        return reply.code(404).send({ error: 'room-not-found' });
      }
      return reply.code(200).send({ ...room, members: [...room.members], runs: [...room.runs] });
    },
  );
}
