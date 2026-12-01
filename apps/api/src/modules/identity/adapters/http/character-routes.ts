// The character HTTP routes (design.md § Identity module): the agent posts the cards it read, the signed-in player lists them
// and declares the ladder and era of each (CHR-15).
import {
  ChangeEraRequest,
  DeclareCharacterRequest,
  ErrorResponse,
  MyCharactersResponse,
  RecordCharactersRequest,
} from '@d2rmm/contracts';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { AgentsPort } from '../../../agents/index.ts';
import type { createChangeEra } from '../../application/change-era.ts';
import type { CharacterUseCases } from '../../application/character-use-cases.ts';

type Guard = (request: FastifyRequest, reply: FastifyReply) => Promise<FastifyReply | undefined>;

/** The guards this module needs, typed structurally: modules never import platform code (design.md § Platform). */
export interface CharacterRouteGuards {
  readonly requireAgentVersion: Guard;
  readonly requireAgent: Guard;
  readonly requireSession: Guard;
  readonly requireSameOrigin: Guard;
}

export interface CharacterRouteDeps {
  readonly useCases: CharacterUseCases;
  /** Changes the era of a declared character (ERC-01); built in `main/` over the in-use port. */
  readonly changeEra: ReturnType<typeof createChangeEra>;
  /** The agent's account comes from the Agents module's public port, never from its tables (CHR-09). */
  readonly agents: Pick<AgentsPort, 'accountOfAgent'>;
  readonly guards: CharacterRouteGuards;
}

/**
 * Registers `POST /v1/me/characters` (agent token), `GET /v1/me/characters` (session) and
 * `PATCH /v1/me/characters/:id` (session, same origin: the player declares ladder and era, CHR-15, CHR-16) and
 * `PUT /v1/me/characters/:id/era` (the same guards: the player changes the era of a declared character, ERC-01).
 */
export function characterRoutes(app: FastifyInstance, deps: CharacterRouteDeps): void {
  const typed = app.withTypeProvider<ZodTypeProvider>();
  const { useCases, changeEra, agents, guards } = deps;

  typed.post(
    '/v1/me/characters',
    {
      preHandler: [guards.requireAgentVersion, guards.requireAgent],
      schema: {
        body: RecordCharactersRequest,
        response: { 204: z.null(), 400: ErrorResponse, 401: ErrorResponse },
      },
    },
    async (request, reply) => {
      const agentId = request.agentId;
      const accountId = agentId === undefined ? null : await agents.accountOfAgent(agentId);
      if (accountId === null) {
        return reply.code(401).send({ error: 'unauthenticated' });
      }
      const recorded = await useCases.recordCharacters({ accountId, characters: request.body.characters });
      if (!recorded.ok) {
        return reply.code(400).send({ error: recorded.error });
      }
      return reply.code(204).send(null);
    },
  );

  typed.get(
    '/v1/me/characters',
    {
      preHandler: [guards.requireSession],
      schema: { response: { 200: MyCharactersResponse, 401: ErrorResponse } },
    },
    async (request, reply) => {
      if (request.accountId === undefined) {
        return reply.code(401).send({ error: 'unauthenticated' });
      }
      const stored = await useCases.listMyCharacters({ accountId: request.accountId });
      return reply.code(200).send({
        characters: stored.map((character) => ({
          id: character.id,
          name: character.name,
          class: character.class,
          level: character.level,
          hardcore: character.hardcore,
          ladder: character.ladder,
          era: character.era,
          unlockedDifficulties: [...character.unlockedDifficulties],
          readAt: character.readAt.toISOString(),
        })),
      });
    },
  );

  // A declaration of another player's character, or of none, answers 404 and changes nothing (CHR-16). The id is a UUID
  // (the character's key in identity.characters); any other text is refused before the use case runs.
  typed.patch(
    '/v1/me/characters/:id',
    {
      preHandler: [guards.requireSession, guards.requireSameOrigin],
      schema: {
        params: z.object({ id: z.uuid() }),
        body: DeclareCharacterRequest,
        response: {
          204: z.null(),
          400: ErrorResponse,
          401: ErrorResponse,
          403: ErrorResponse,
          404: ErrorResponse,
          409: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      if (request.accountId === undefined) {
        return reply.code(401).send({ error: 'unauthenticated' });
      }
      const declared = await useCases.declareCharacter({
        accountId: request.accountId,
        characterId: request.params.id,
        ladder: request.body.ladder,
        era: request.body.era,
      });
      if (!declared.ok) {
        if (declared.error === 'not-found') {
          return reply.code(404).send({ error: 'not-found' });
        }
        // The ladder is declared once: a declared character changes its era through the era route (ERC-02).
        return declared.error === 'already-declared'
          ? reply.code(409).send({ error: 'already-declared' })
          : reply.code(400).send({ error: declared.error });
      }
      return reply.code(204).send(null);
    },
  );

  // The era of a declared character (era-change ERC-01 … ERC-06). The ladder is not in the request. A character of another
  // player, or none, answers 404; one with no declaration answers 409 not-declared; one named by a ticket, a ready check or an
  // open room answers 409 character-in-use. Every refusal changes nothing.
  typed.put(
    '/v1/me/characters/:id/era',
    {
      preHandler: [guards.requireSession, guards.requireSameOrigin],
      schema: {
        params: z.object({ id: z.uuid() }),
        body: ChangeEraRequest,
        response: {
          204: z.null(),
          400: ErrorResponse,
          401: ErrorResponse,
          403: ErrorResponse,
          404: ErrorResponse,
          409: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      if (request.accountId === undefined) {
        return reply.code(401).send({ error: 'unauthenticated' });
      }
      const changed = await changeEra({
        accountId: request.accountId,
        characterId: request.params.id,
        era: request.body.era,
      });
      if (changed.ok) {
        return reply.code(204).send(null);
      }
      switch (changed.error) {
        case 'not-found':
          return reply.code(404).send({ error: 'not-found' });
        case 'invalid-era':
          return reply.code(400).send({ error: 'invalid-era' });
        case 'not-declared':
          return reply.code(409).send({ error: 'not-declared' });
        case 'character-in-use':
          return reply.code(409).send({ error: 'character-in-use' });
      }
    },
  );
}
