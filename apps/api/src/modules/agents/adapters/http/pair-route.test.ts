// `POST /v1/agents/pair` over fakes (PCF-01, PCF-05): the route hands the use case the six digits whatever separators the
// player typed, and a text that leaves no six digits still reaches the use case so the account's limit counts it.
import Fastify, { type FastifyInstance } from 'fastify';
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';
import { afterEach, describe, expect, it } from 'vitest';
import { agentsRoutes, type AgentsRouteDeps } from './routes.ts';

let app: FastifyInstance | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

type PairResult = { ok: true } | { ok: false; error: 'invalid-code' | 'rate-limited' };

async function setup(stored: string, outcome?: PairResult) {
  const submitted: string[] = [];
  const useCases = {
    pairAgent: (input: { accountId: string; code: string }): Promise<PairResult> => {
      submitted.push(input.code);
      return Promise.resolve(
        outcome ?? (input.code === stored ? { ok: true } : { ok: false, error: 'invalid-code' }),
      );
    },
    getMyAgent: () => Promise.resolve({ status: 'none' as const }),
  } as unknown as AgentsRouteDeps['useCases'];
  const pass = (request: { accountId?: string }) => {
    request.accountId = 'acc-1';
    return Promise.resolve(undefined);
  };
  const open = () => Promise.resolve(undefined);
  app = Fastify();
  app.decorateRequest('accountId', undefined);
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  agentsRoutes(app, {
    useCases,
    guards: {
      requireAgentVersion: open,
      requireAgent: open,
      requireSession: pass as never,
      requireSameOrigin: open,
      limitAgentStatus: open,
    },
  });
  return { app, submitted };
}

async function pair(server: FastifyInstance, code: string) {
  return server.inject({ method: 'POST', url: '/v1/agents/pair', payload: { code } });
}

describe('POST /v1/agents/pair', () => {
  it('pairs a code typed as the window shows it, with a space', async () => {
    const { app: server, submitted } = await setup('123456');
    const response = await pair(server, '123 456');
    expect(response.statusCode).toBe(200);
    expect(submitted).toEqual(['123456']);
  });

  it('pairs a code typed with a hyphen and spaces around it', async () => {
    const { app: server, submitted } = await setup('123456');
    const response = await pair(server, ' 123-456 ');
    expect(response.statusCode).toBe(200);
    expect(submitted).toEqual(['123456']);
  });

  it('refuses five digits as invalid-code, still handing the text to the use case so it counts', async () => {
    const { app: server, submitted } = await setup('123456');
    const response = await pair(server, '12345');
    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: 'invalid-code' });
    expect(submitted).toEqual(['12345']);
  });

  it('refuses letters as invalid-code, handing the raw text to the use case', async () => {
    const { app: server, submitted } = await setup('123456');
    const response = await pair(server, 'abc def');
    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: 'invalid-code' });
    expect(submitted).toEqual(['abc def']);
  });

  it('answers 429 when the account is limited, also for a code with a separator', async () => {
    const { app: server } = await setup('123456', { ok: false, error: 'rate-limited' });
    const response = await pair(server, '123 456');
    expect(response.statusCode).toBe(429);
    expect(response.headers['retry-after']).toBeDefined();
  });
});
