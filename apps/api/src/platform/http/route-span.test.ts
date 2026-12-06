import { context, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import {
  BasicTracerProvider,
  InMemorySpanExporter,
  SimpleSpanProcessor,
} from '@opentelemetry/sdk-trace-base';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { registerRouteSpans } from './route-span.ts';

const exporter = new InMemorySpanExporter();

beforeAll(() => {
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  trace.setGlobalTracerProvider(
    new BasicTracerProvider({ spanProcessors: [new SimpleSpanProcessor(exporter)] }),
  );
});

beforeEach(() => {
  exporter.reset();
});

const apps: FastifyInstance[] = [];

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

async function setup() {
  const app = Fastify();
  apps.push(app);
  registerRouteSpans(app);
  app.get('/v1/me', async () => ({ ok: true }));
  app.patch('/v1/me/characters/:id', async () => ({ ok: true }));
  // A guard that answers before the handler, as the real ones do.
  app.put(
    '/v1/me/region',
    { preHandler: async (_request, reply) => reply.code(401).send({ error: 'unauthenticated' }) },
    async () => ({
      ok: true,
    }),
  );
  await app.ready();
  return app;
}

/** The server span `instrumentation-http` would have started: named by the method alone, active while the request runs. */
async function serve(app: FastifyInstance, method: string, url: string) {
  return trace.getTracer('test').startActiveSpan(method, async (span) => {
    try {
      return await app.inject({ method: method as 'GET', url });
    } finally {
      span.end();
    }
  });
}

function finished() {
  const [span] = exporter.getFinishedSpans();
  return span;
}

describe('the route on the server span (TRR-02, TRR-04)', () => {
  it('names a handled request by its method and template and sets http.route', async () => {
    await serve(await setup(), 'GET', '/v1/me');

    expect(finished()?.name).toBe('GET /v1/me');
    expect(finished()?.attributes['http.route']).toBe('/v1/me');
  });

  it('uses the template of a route with a parameter, never the path of the request', async () => {
    await serve(await setup(), 'PATCH', '/v1/me/characters/5f0c2c1e-0000-4000-8000-000000000001');

    expect(finished()?.name).toBe('PATCH /v1/me/characters/:id');
    expect(finished()?.attributes['http.route']).toBe('/v1/me/characters/:id');
    expect(JSON.stringify([finished()?.name, finished()?.attributes])).not.toContain('5f0c2c1e');
  });

  it('names a request that a guard answers before the handler', async () => {
    const response = await serve(await setup(), 'PUT', '/v1/me/region');

    expect(response.statusCode).toBe(401);
    expect(finished()?.name).toBe('PUT /v1/me/region');
    expect(finished()?.attributes['http.route']).toBe('/v1/me/region');
  });

  it('keeps the query string out of the name and the attribute', async () => {
    await serve(await setup(), 'GET', '/v1/me?code=secret&state=other');

    expect(finished()?.name).toBe('GET /v1/me');
    expect(JSON.stringify([finished()?.name, finished()?.attributes])).not.toContain('secret');
  });

  it('leaves a request that matched no route with its method alone and no attribute', async () => {
    const response = await serve(await setup(), 'GET', '/v1/nothing-here');

    expect(response.statusCode).toBe(404);
    expect(finished()?.name).toBe('GET');
    expect(finished()?.attributes['http.route']).toBeUndefined();
  });

  it('does nothing outside a span', async () => {
    const app = await setup();
    expect((await app.inject({ method: 'GET', url: '/v1/me' })).statusCode).toBe(200);
    expect(exporter.getFinishedSpans()).toEqual([]);
  });
});
