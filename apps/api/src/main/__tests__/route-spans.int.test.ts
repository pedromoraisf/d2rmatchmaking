// Every route of the API names its server span by its template (trace-roots TRR-02, TRR-04): the table of routes the
// OpenAPI document lists, each requested with no credential, so the answer is a guard's or a validation's, never a handler's.
import { context, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import {
  BasicTracerProvider,
  InMemorySpanExporter,
  SimpleSpanProcessor,
} from '@opentelemetry/sdk-trace-base';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createMigratedTestDatabase,
  type MigratedTestDatabase,
} from '../../../test/support/migrated-database.ts';
import { FakeClock, FakeScheduler } from '../../shared-kernel/index.ts';
import { buildApp, type AppDatabase, type BuiltApp } from '../app.ts';
import { NodeRandomSource, RandomUuidGenerator } from '../runtime.ts';
import { ROUTE_REACH, urlOf } from './agent-route-table.ts';

const exporter = new InMemorySpanExporter();
let database: MigratedTestDatabase<AppDatabase>;
let built: BuiltApp;

beforeAll(async () => {
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  trace.setGlobalTracerProvider(
    new BasicTracerProvider({ spanProcessors: [new SimpleSpanProcessor(exporter)] }),
  );
  database = await createMigratedTestDatabase<AppDatabase>();
  const clock = new FakeClock(new Date('2026-12-01T12:00:00.000Z'));
  built = await buildApp({
    db: database.db,
    config: {
      stagingEndpoints: true,
      minAgentVersion: '0.0.1',
      siteOrigin: 'https://site.example',
      trustProxyHops: 1,
    },
    clock,
    scheduler: new FakeScheduler(clock),
    random: new NodeRandomSource(),
    ids: new RandomUuidGenerator(),
  });
});

afterAll(async () => {
  await built.app.close();
  await database.close();
});

/** The span the test started in place of the HTTP server span; the handlers' own spans are its children. */
function serverSpan() {
  return exporter.getFinishedSpans().find((span) => span.instrumentationScope.name === 'test');
}

describe('the server span of every route of the table', () => {
  it.each(ROUTE_REACH.map((route) => [`${route.method} ${route.path}`, route] as const))(
    'is named by the template of %s',
    async (_label, route) => {
      exporter.reset();
      const template = route.path.replaceAll('{id}', ':id');

      await trace.getTracer('test').startActiveSpan(route.method, async (span) => {
        try {
          await built.app.inject({ method: route.method, url: urlOf(route), payload: {} });
        } finally {
          span.end();
        }
      });

      const span = serverSpan();
      expect(span?.name).toBe(`${route.method} ${template}`);
      expect(span?.attributes['http.route']).toBe(template);
      expect(span?.name).not.toContain('0000-4000');
    },
  );

  it('keeps the method alone for a path that matches no route', async () => {
    exporter.reset();

    await trace.getTracer('test').startActiveSpan('GET', async (span) => {
      try {
        await built.app.inject({ method: 'GET', url: '/v1/nothing-here?code=secret' });
      } finally {
        span.end();
      }
    });

    const span = serverSpan();
    expect(span?.name).toBe('GET');
    expect(span?.attributes['http.route']).toBeUndefined();
  });
});
