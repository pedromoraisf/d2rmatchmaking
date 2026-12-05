import { context, trace } from '@opentelemetry/api';
import type * as OtlpTraceModule from '@opentelemetry/exporter-trace-otlp-http';
import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
  StackContextManager,
  WebTracerProvider,
} from '@opentelemetry/sdk-trace-web';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RedactingSpanExporter } from './sdk/redacting-exporters.ts';
import {
  JourneyProcessor,
  navigationSpan,
  setWebJourney,
  startWebTelemetry,
  tracingFetcher,
  type Fetcher,
  type WebTelemetryHandle,
} from './web-sdk.ts';

// The OTLP exporter the site creates is recorded, so a test can see whether one was created and where it posts.
const created = vi.hoisted(() => [] as { url: string | undefined }[]);
/** The batches the recording exporter was asked to send (the Node build of the exporter does not use `fetch`). */
const exported = vi.hoisted(() => [] as number[]);
const failExports = vi.hoisted(() => ({ on: false }));

vi.mock('@opentelemetry/exporter-trace-otlp-http', async (importOriginal) => {
  const actual = await importOriginal<typeof OtlpTraceModule>();
  class RecordingOtlpTraceExporter extends actual.OTLPTraceExporter {
    constructor(config?: ConstructorParameters<typeof actual.OTLPTraceExporter>[0]) {
      super(config);
      created.push({ url: config?.url });
    }

    override export(
      spans: Parameters<InstanceType<typeof actual.OTLPTraceExporter>['export']>[0],
      resultCallback: Parameters<InstanceType<typeof actual.OTLPTraceExporter>['export']>[1],
    ): void {
      exported.push(spans.length);
      // 0 is a success and 1 a failure (ExportResultCode), written as numbers: the SDK's enum is not imported here.
      resultCallback({ code: failExports.on ? 1 : 0 });
    }
  }
  return { ...actual, OTLPTraceExporter: RecordingOtlpTraceExporter };
});

const RELAY_PATH = '/api/v1/telemetry/traces';
const TRACEPARENT = /^00-[0-9a-f]{32}-[0-9a-f]{16}-0[01]$/u;

let handle: WebTelemetryHandle | undefined;

beforeEach(() => {
  created.length = 0;
});

afterEach(async () => {
  await handle?.shutdown();
  handle = undefined;
  trace.disable();
  context.disable();
});

const ENABLED = {
  enabled: true,
  ratio: '1',
  relayPath: RELAY_PATH,
  serviceVersion: '0.0.0-test',
  environment: 'test',
  tier: 'production',
} as const;

describe('web telemetry', () => {
  it('no exporter is created unless enabled', async () => {
    handle = startWebTelemetry({ ...ENABLED, enabled: false });
    await handle.shutdown();
    expect(created).toHaveLength(0);

    handle = startWebTelemetry(ENABLED);
    expect(created).toHaveLength(1);
  });

  it('exporter targets the relay path', () => {
    handle = startWebTelemetry(ENABLED);

    expect(created).toHaveLength(1);
    expect(new URL(created[0]?.url ?? '').pathname).toBe(RELAY_PATH);
  });

  it('tracing fetcher sends traceparent and records the path without the query', async () => {
    // A provider of its own, so the test can read the spans it ends.
    trace.disable();
    const spans = new InMemorySpanExporter();
    const provider = new WebTracerProvider({ spanProcessors: [new SimpleSpanProcessor(spans)] });
    provider.register({ contextManager: new StackContextManager() });

    const sent: { url: string; headers: Headers }[] = [];
    const base: Fetcher = async (url, init) => {
      sent.push({ url, headers: new Headers(init.headers) });
      return new Response('{}', { status: 200 });
    };
    const fetcher = tracingFetcher(base);

    const response = await fetcher('/api/v1/me?probe=secret', { method: 'GET' });

    expect(response.status).toBe(200);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.url).toBe('/api/v1/me?probe=secret');
    expect(sent[0]?.headers.get('traceparent')).toMatch(TRACEPARENT);
    const [finished] = spans.getFinishedSpans();
    expect(finished?.name).toBe('HTTP GET /api/v1/me');
    expect(finished?.attributes['url.path']).toBe('/api/v1/me');
    expect(finished?.attributes['http.response.status_code']).toBe(200);
    expect(JSON.stringify(finished?.attributes)).not.toContain('probe');
    expect(finished?.spanContext().traceId).toBe(sent[0]?.headers.get('traceparent')?.split('-')[1]);
    await provider.shutdown();
  });
});

/** A window that records its listeners and lets a test fire `pagehide`. */
function fakeWindow() {
  const listeners = new Set<() => void>();
  return {
    window: {
      addEventListener(_type: 'pagehide', listener: () => void) {
        listeners.add(listener);
      },
      removeEventListener(_type: 'pagehide', listener: () => void) {
        listeners.delete(listener);
      },
    },
    listenerCount: () => listeners.size,
    leave() {
      listeners.forEach((listener) => listener());
    },
  };
}

describe('the flush when the page is left (trace-roots TRR-01)', () => {
  beforeEach(() => {
    exported.length = 0;
    failExports.on = false;
  });

  async function settle() {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }

  it('sends the queued span at once when the page is left, long before the 5 second batch', async () => {
    const fake = fakeWindow();
    handle = startWebTelemetry({ ...ENABLED, page: fake.window });
    navigationSpan('/profile');
    await settle();
    expect(exported).toEqual([]);

    fake.leave();
    await settle();

    expect(exported).toEqual([1]);
  });

  it('does not send the same span twice when the page is left twice', async () => {
    const fake = fakeWindow();
    handle = startWebTelemetry({ ...ENABLED, page: fake.window });
    navigationSpan('/profile');

    fake.leave();
    fake.leave();
    await settle();

    expect(exported).toEqual([1]);
  });

  it('registers no listener when telemetry is off, and removes it on shutdown', async () => {
    const off = fakeWindow();
    handle = startWebTelemetry({ ...ENABLED, enabled: false, page: off.window });
    expect(off.listenerCount()).toBe(0);

    const on = fakeWindow();
    handle = startWebTelemetry({ ...ENABLED, page: on.window });
    expect(on.listenerCount()).toBe(1);
    await handle.shutdown();
    handle = undefined;
    expect(on.listenerCount()).toBe(0);
  });

  it('is silent when the export fails', async () => {
    failExports.on = true;
    const fake = fakeWindow();
    handle = startWebTelemetry({ ...ENABLED, page: fake.window });
    navigationSpan('/profile');

    expect(() => fake.leave()).not.toThrow();
    await settle();
  });
});

describe('the journey of the site (OBT-07)', () => {
  afterEach(() => {
    setWebJourney({
      'd2r.account.id': undefined,
      'd2r.room.id': undefined,
      'd2r.account.battletag': undefined,
    });
  });

  async function exported(tier: 'full' | 'production') {
    const memory = new InMemorySpanExporter();
    const provider = new WebTracerProvider({
      spanProcessors: [
        new JourneyProcessor(),
        new SimpleSpanProcessor(new RedactingSpanExporter(memory, tier)),
      ],
    });
    provider.getTracer('test').startSpan('web.action.x').end();
    const attributes = memory.getFinishedSpans()[0]?.attributes;
    await provider.shutdown();
    return attributes;
  }

  it('puts the ids on every span started after they are set, in both tiers', async () => {
    setWebJourney({ 'd2r.account.id': 'a-1', 'd2r.room.id': 'r-1' });
    for (const tier of ['full', 'production'] as const) {
      expect(await exported(tier)).toStrictEqual({ 'd2r.account.id': 'a-1', 'd2r.room.id': 'r-1' });
    }
  });

  it('the BattleTag leaves the full tier only', async () => {
    setWebJourney({ 'd2r.account.id': 'a-1', 'd2r.account.battletag': 'Foo#1234' });
    expect(await exported('full')).toStrictEqual({
      'd2r.account.id': 'a-1',
      'd2r.account.battletag': 'Foo#1234',
    });
    expect(await exported('production')).toStrictEqual({ 'd2r.account.id': 'a-1' });
  });

  it('removes a key set to undefined', async () => {
    setWebJourney({ 'd2r.room.id': 'r-1' });
    setWebJourney({ 'd2r.room.id': undefined });
    expect(await exported('full')).toStrictEqual({});
  });
});
