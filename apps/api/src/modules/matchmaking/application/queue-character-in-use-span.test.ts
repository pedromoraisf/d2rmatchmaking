// The in-use query of the queue opens its own span (era-change ERC-04, AGENTS rule 10), with no attribute that names a player.
import { context, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import {
  BasicTracerProvider,
  InMemorySpanExporter,
  SimpleSpanProcessor,
} from '@opentelemetry/sdk-trace-base';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { queueSetup } from './testing/queue-setup.ts';

const exporter = new InMemorySpanExporter();

beforeAll(() => {
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  trace.setGlobalTracerProvider(
    new BasicTracerProvider({ spanProcessors: [new SimpleSpanProcessor(exporter)] }),
  );
});

afterAll(() => {
  context.disable();
  trace.disable();
});

beforeEach(() => {
  exporter.reset();
});

describe('isCharacterInUse span', () => {
  it('is named matchmaking.is-character-in-use and carries no account or character', async () => {
    const t = queueSetup();

    expect(await t.queue.isCharacterInUse({ accountId: 'alice-secret', characterId: 'sorc-secret' })).toBe(
      false,
    );

    const span = exporter
      .getFinishedSpans()
      .find((finished) => finished.name === 'matchmaking.is-character-in-use');
    expect(span).toBeDefined();
    expect(JSON.stringify(span?.attributes ?? {})).not.toMatch(/secret/u);
  });
});
