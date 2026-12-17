// The flush span of the room list carries the region and a count only (room-list RLS-16, RLS-10).
import { context, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import {
  BasicTracerProvider,
  InMemorySpanExporter,
  SimpleSpanProcessor,
} from '@opentelemetry/sdk-trace-base';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FakeClock, FakeScheduler } from '../../../shared-kernel/index.ts';
import { LobbyRoom } from '../domain/lobby-room.ts';
import { listingOf } from '../domain/room-listing.ts';
import { createListingProjector, LISTING_WINDOW_MS } from './listing-projector.ts';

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

describe('the flush span (RLS-16)', () => {
  it('carries the region and the number of rooms sent, and no id, name or account', async () => {
    const clock = new FakeClock(new Date('2026-11-28T12:00:00.000Z'));
    const opened = LobbyRoom.fromMatch(
      {
        matchId: 'match-secret',
        mode: 'leveling',
        activity: 'baal',
        difficulty: 'hell',
        region: 'asia',
        ladder: 'sc-ladder',
        era: 'lod',
        members: Array.from({ length: 8 }, (_, index) => ({
          accountId: `account-secret-${index + 1}`,
          characterId: null,
          joinOrder: index + 1,
          role: index === 0 ? ('host' as const) : ('member' as const),
        })),
      },
      12,
      { next: () => 'room-secret' },
      clock.now(),
    );
    if (!opened.ok) throw new Error('expected the room to open');
    const left = opened.value.room.leave('account-secret-8');
    if (!left.ok) throw new Error('expected the member to leave');
    const room = left.value.room;
    const projector = createListingProjector({
      rooms: { findById: () => Promise.resolve(room) },
      reader: { listLive: () => Promise.resolve([]) },
      publish: () => Promise.resolve(),
      clock,
      scheduler: new FakeScheduler(clock),
      metrics: { changes: () => undefined },
      onError: () => undefined,
    });
    await projector.settled();
    expect(listingOf(room)).not.toBeNull();

    projector.markDirty(room.id);
    clock.advance(LISTING_WINDOW_MS);
    await projector.settled();

    const flush = exporter.getFinishedSpans().find((span) => span.name === 'lobby.room-list.flush');
    expect(flush?.attributes).toEqual({ 'd2r.region': 'asia', 'd2r.room_list.rows': 1 });
    expect(JSON.stringify(flush?.attributes)).not.toMatch(/secret|mmbaal/);
  });
});
