// Steps of agent-telemetry-fix (ATF-04). An agent posts one OTLP batch to the relay with a trace id that starts with zeros, and
// the local backend returns that trace by its 32-digit id. The trace is read by its id, never by search (lessons: Tempo's
// search drops leading zeros and lags the ingest). The relay forwards the bytes unchanged (`relay-forwarder.ts`).
// "the telemetry backend is running locally" and "the API runs as" are the steps of observability.steps.ts and
// observability-tiers.steps.ts; the stack is closed by the @NFR-09 cleanup of observability.steps.ts.
import { expect } from '@playwright/test';
import { When, Then } from '../fixtures.ts';
import { readTrace } from '../support/trace-reader.ts';
import { startedBackend } from './observability.steps.ts';

const PLAYER = 'PlayerOne';
const RELAY_PATH = '/v1/telemetry/traces';
const SPAN_ID = '00f067aa0ba902b7';

/** One OTLP/JSON batch of one span of the agent, with the given trace id. */
function batchOf(traceId: string): string {
  const end = BigInt(Date.now()) * 1_000_000n;
  return JSON.stringify({
    resourceSpans: [
      {
        resource: { attributes: [{ key: 'service.name', value: { stringValue: 'd2rmm-agent' } }] },
        scopeSpans: [
          {
            scope: { name: 'd2rmm-agent' },
            spans: [
              {
                traceId,
                spanId: SPAN_ID,
                name: 'agent.heartbeat',
                kind: 1,
                startTimeUnixNano: String(end - 1_000_000n),
                endTimeUnixNano: String(end),
              },
            ],
          },
        ],
      },
    ],
  });
}

When(
  /^an agent posts a trace batch whose trace id is "([0-9a-f]{32})" to the relay$/,
  async ({ world }, traceId: string) => {
    const agent = await world.pairAgent(PLAYER);
    expect(agent.token, 'the paired agent holds its token').toBeDefined();
    const response = await fetch(`${world.site.api}${RELAY_PATH}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${String(agent.token)}` },
      body: batchOf(traceId),
      signal: AbortSignal.timeout(30_000),
    });
    expect(response.status, 'the relay accepts the batch').toBe(202);
  },
);

Then(
  /^the backend returns the trace "([0-9a-f]{32})" within 30 seconds$/,
  async ({ world }, traceId: string) => {
    expect(world.site.api, 'the traced stack of this scenario is running').toBeDefined();
    const running = await startedBackend();
    expect(running, 'the telemetry backend of this worker').toBeDefined();
    const trace = await readTrace(running?.queryUrl ?? '', traceId);
    expect(trace.traceId).toHaveLength(32);
    expect(trace.spans.map((span) => span.name)).toContain('agent.heartbeat');
    expect(trace.spans.every((span) => span.traceId === traceId)).toBe(true);
  },
);
