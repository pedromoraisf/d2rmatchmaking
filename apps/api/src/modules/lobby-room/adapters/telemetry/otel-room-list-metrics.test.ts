import {
  AggregationTemporality,
  InMemoryMetricExporter,
  MeterProvider,
  PeriodicExportingMetricReader,
  type DataPoint,
} from '@opentelemetry/sdk-metrics';
import { describe, expect, it } from 'vitest';
import { OtelRoomListMetrics } from './otel-room-list-metrics.ts';

async function collect(run: (metrics: OtelRoomListMetrics) => void) {
  const exporter = new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE);
  const reader = new PeriodicExportingMetricReader({ exporter, exportIntervalMillis: 3_600_000 });
  const provider = new MeterProvider({ readers: [reader] });
  run(new OtelRoomListMetrics(provider.getMeter('test')));
  await provider.forceFlush();
  // Read before shutdown: shutdown runs one more export, which would repeat the scope in the in-memory exporter.
  const points = exporter
    .getMetrics()
    .flatMap((resource) => resource.scopeMetrics.flatMap((scope) => scope.metrics))
    .filter((metric) => metric.descriptor.name === 'd2r.room_list.changes')
    .flatMap((metric) => metric.dataPoints as DataPoint<number>[]);
  const read = points.map((point) => ({ attributes: point.attributes, value: point.value }));
  await provider.shutdown();
  return read;
}

describe('OtelRoomListMetrics (RLS-16)', () => {
  it('counts the rooms of each kind, with the kind as the only attribute', async () => {
    const points = await collect((metrics) => {
      metrics.changes('added', 2);
      metrics.changes('added', 1);
      metrics.changes('changed', 4);
      metrics.changes('removed', 1);
    });

    expect(points).toEqual(
      expect.arrayContaining([
        { attributes: { 'd2r.room_list.change': 'added' }, value: 3 },
        { attributes: { 'd2r.room_list.change': 'changed' }, value: 4 },
        { attributes: { 'd2r.room_list.change': 'removed' }, value: 1 },
      ]),
    );
    expect(points).toHaveLength(3);
  });

  it('counts nothing for a kind with no room', async () => {
    expect(await collect((metrics) => metrics.changes('removed', 0))).toEqual([]);
  });
});
