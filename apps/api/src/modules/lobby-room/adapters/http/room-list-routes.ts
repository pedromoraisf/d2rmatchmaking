// `GET /v1/rooms`: the open rooms of the signed-in player's region (room-list RLS-02 … RLS-10). The player's region comes from
// their account, never from the request: the schema is strict, so a `region` parameter is a 400 (RLS-04).
import { ErrorResponse, RoomListQuery, RoomListResponse } from '@d2rmm/contracts';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type { ListRoomsError, RoomListUseCases } from '../../application/room-list-use-cases.ts';

type Guard = (request: FastifyRequest, reply: FastifyReply) => Promise<FastifyReply | undefined>;

export interface RoomListRouteDeps {
  readonly useCases: Pick<RoomListUseCases, 'listRooms'>;
  readonly guards: { readonly requireSession: Guard; readonly limitRoomList: Guard };
}

/** The status each refusal answers: no account 401, a character that is not the player's 404, `joinable` with none 400. */
export function statusOfRoomListError(error: ListRoomsError): 400 | 401 | 404 {
  switch (error) {
    case 'unauthenticated':
      return 401;
    case 'character-not-found':
      return 404;
    case 'character-required':
      return 400;
  }
}

export function roomListRoutes(app: FastifyInstance, deps: RoomListRouteDeps): void {
  const typed = app.withTypeProvider<ZodTypeProvider>();
  typed.get(
    '/v1/rooms',
    {
      preHandler: [deps.guards.requireSession, deps.guards.limitRoomList],
      schema: {
        querystring: RoomListQuery,
        response: { 200: RoomListResponse, 400: ErrorResponse, 401: ErrorResponse, 404: ErrorResponse },
      },
    },
    async (request, reply) => {
      const accountId = request.accountId;
      if (accountId === undefined) {
        return reply.code(401).send({ error: 'unauthenticated' });
      }
      const query = request.query;
      const answer = await deps.useCases.listRooms({
        accountId,
        filters: {
          ...(query.origin === undefined ? {} : { origin: query.origin }),
          ...(query.activity === undefined ? {} : { activity: query.activity }),
          ...(query.difficulty === undefined ? {} : { difficulty: query.difficulty }),
          ...(query.ladder === undefined ? {} : { ladder: query.ladder }),
          ...(query.core === undefined ? {} : { core: query.core }),
          ...(query.freeSlot === undefined ? {} : { freeSlot: true as const }),
          ...(query.joinable === undefined ? {} : { joinable: true as const }),
        },
        ...(query.characterId === undefined ? {} : { characterId: query.characterId }),
      });
      if (!answer.ok) {
        const status = statusOfRoomListError(answer.error);
        const error =
          status === 400 ? 'character-required' : status === 404 ? 'character-not-found' : 'unauthenticated';
        return reply.code(status).send({ error });
      }
      return reply
        .code(200)
        .header('cache-control', 'no-store')
        .send({
          region: answer.value.region,
          rooms: answer.value.rooms.map(({ fit, ...row }) => ({
            ...row,
            ...(fit === undefined
              ? {}
              : { fit: fit.ok ? { ok: true as const } : { ok: false as const, reasons: [...fit.reasons] } }),
          })),
        });
    },
  );
}
