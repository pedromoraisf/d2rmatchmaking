// A member whose agent reports the game not running is marked game closed, and the room's game name read again lifts the mark
// (game-closed-mirror GCM-01, GCM-03, GCM-04, GCM-08). Fakes for every port.
import { context, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import {
  BasicTracerProvider,
  InMemorySpanExporter,
  SimpleSpanProcessor,
  type ReadableSpan,
} from '@opentelemetry/sdk-trace-base';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { FakeClock, SequentialIdGenerator, type MatchFormedPayload } from '../../../shared-kernel/index.ts';
import { createLobbyRoomUseCases, type ObservationBody } from './lobby-room-use-cases.ts';
import { FakeAgentsPort } from './testing/fake-agents-port.ts';
import { FakeRoomCharacters } from './testing/fake-room-characters.ts';
import { FakeRoomMetrics } from './testing/fake-room-metrics.ts';
import { InMemoryGameNameSequence } from './testing/in-memory-game-name-sequence.ts';
import { InMemoryLobbyRoomRepository } from './testing/in-memory-lobby-room-repository.ts';
import { FakeMemberConnectivity } from './testing/in-memory-member-connectivity.ts';
import { InMemoryObservationRepository } from './testing/in-memory-observation-repository.ts';
import { InMemoryRoomTraceContexts } from './testing/in-memory-room-trace-contexts.ts';
import { InMemoryUnitOfWork } from './testing/in-memory-unit-of-work.ts';
import { RecordingOutbox } from './testing/recording-outbox.ts';

const T0 = new Date('2026-11-01T10:00:00.000Z');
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

function spanNamed(name: string): ReadableSpan {
  const span = exporter.getFinishedSpans().find((finished) => finished.name === name);
  if (span === undefined) {
    throw new Error(`no finished span named ${name}`);
  }
  return span;
}

const match: MatchFormedPayload = {
  matchId: 'match-1',
  mode: 'leveling',
  activity: 'baal',
  difficulty: 'hell',
  region: 'americas',
  ladder: 'sc-ladder',
  era: 'rotw',
  members: [1, 2].map((order) => ({
    accountId: `account-${order}`,
    characterId: `char-${order}`,
    joinOrder: order,
    role: order === 1 ? ('host' as const) : ('member' as const),
  })),
};

function seen(key: string): ObservationBody {
  return {
    idempotencyKey: key,
    type: 'GAME_NAME_SEEN',
    run: 1,
    value: 'mmbaalh-1',
    confidence: 0.9,
    capturedAt: T0,
  };
}

/** The in-memory store, counting how many times a room is read by id. */
class CountingRooms extends InMemoryLobbyRoomRepository {
  reads = 0;

  override async findById(roomId: string) {
    this.reads += 1;
    return super.findById(roomId);
  }
}

async function world() {
  const clock = new FakeClock(T0);
  const rooms = new CountingRooms(clock);
  const agents = new FakeAgentsPort();
  const outbox = new RecordingOutbox();
  const useCases = createLobbyRoomUseCases({
    rooms,
    observations: new InMemoryObservationRepository(),
    sequence: new InMemoryGameNameSequence(),
    agents,
    ids: new SequentialIdGenerator('room'),
    uow: new InMemoryUnitOfWork(),
    outbox,
    clock,
    roomMetrics: new FakeRoomMetrics(),
    traceContexts: new InMemoryRoomTraceContexts(),
    connectivity: new FakeMemberConnectivity(),
    characters: new FakeRoomCharacters(),
    dropToleranceMs: 60_000,
  });
  for (const order of [1, 2]) {
    agents.pair(`agent-${order}`, `account-${order}`);
  }
  await useCases.onMatchFormed(match);
  return { useCases, rooms, outbox, clock };
}

/** The host created the game; the guest is not confirmed yet. */
async function created() {
  const w = await world();
  await w.useCases.getAssignment({ agentId: 'agent-1' });
  await w.useCases.recordObservation({ agentId: 'agent-1', roomId: 'room-1', body: seen('k1') });
  w.outbox.appended.length = 0;
  exporter.reset();
  return w;
}

describe('onGameStopped (GCM-01)', () => {
  it('marks the confirmed member, publishes game_closed and keeps the stage', async () => {
    const w = await created();

    await w.useCases.onGameStopped({ accountId: 'account-1' });

    const room = await w.rooms.findById('room-1');
    expect(room?.members.map((member) => member.gameClosed === true)).toEqual([true, false]);
    expect(room?.stage).toBe('created');
    expect(w.outbox.appended.map((event) => event.type)).toEqual(['RoomMemberChanged']);
    expect(w.outbox.appended[0]?.payload).toMatchObject({ change: 'game_closed', accountId: 'account-1' });
  });

  it('shows the mark in the room snapshot, and clears it when the room game is read again (GCM-03)', async () => {
    const w = await created();
    await w.useCases.onGameStopped({ accountId: 'account-1' });
    expect(
      (await w.useCases.getCurrentRoom({ accountId: 'account-2' }))?.members.map(
        (member) => member.gameClosed,
      ),
    ).toEqual([true, false]);
    w.outbox.appended.length = 0;

    await w.useCases.recordObservation({ agentId: 'agent-1', roomId: 'room-1', body: seen('k2') });

    expect(w.outbox.appended.map((event) => event.type)).toEqual(['RoomMemberChanged']);
    expect(w.outbox.appended[0]?.payload).toMatchObject({ change: 'returned', accountId: 'account-1' });
    expect(
      (await w.useCases.getCurrentRoom({ accountId: 'account-2' }))?.members.map(
        (member) => member.gameClosed,
      ),
    ).toEqual([false, false]);
  });

  it('changes nothing for a member who is not confirmed, a repeat, a stranger or a room not yet created', async () => {
    const w = await created();
    await w.useCases.onGameStopped({ accountId: 'account-2' });
    await w.useCases.onGameStopped({ accountId: 'account-9' });
    expect(w.outbox.appended).toEqual([]);

    await w.useCases.onGameStopped({ accountId: 'account-1' });
    await w.useCases.onGameStopped({ accountId: 'account-1' });
    expect(w.outbox.appended).toHaveLength(1);

    const formed = await world();
    await formed.useCases.onGameStopped({ accountId: 'account-1' });
    expect(formed.outbox.appended.map((event) => event.type)).not.toContain('RoomMemberChanged');
  });

  it('records the change name on the span and no name or account id (GCM-08)', async () => {
    const w = await created();

    await w.useCases.onGameStopped({ accountId: 'account-1' });

    const span = spanNamed('lobby.on-game-stopped');
    expect(span.attributes['d2r.room.member_change']).toBe('game_closed');
    expect(JSON.stringify(span.attributes)).not.toContain('account-');
    expect(JSON.stringify(span.attributes)).not.toContain('char-');
  });

  it('records the change name of the lift on the observation span (GCM-08)', async () => {
    const w = await created();
    await w.useCases.onGameStopped({ accountId: 'account-1' });
    exporter.reset();

    await w.useCases.recordObservation({ agentId: 'agent-1', roomId: 'room-1', body: seen('k3') });

    expect(spanNamed('lobby.record-observation').attributes['d2r.room.member_change']).toBe('returned');
  });
});

describe('onGameStopped reads the room again only for a live room (GCM-01, GCM-04)', () => {
  async function readsFor(w: Awaited<ReturnType<typeof world>>): Promise<number> {
    w.rooms.reads = 0;
    w.outbox.appended.length = 0;
    await w.useCases.onGameStopped({ accountId: 'account-1' });
    return w.rooms.reads;
  }

  it('does not read a formed room again and changes nothing', async () => {
    const w = await world();
    expect(await readsFor(w)).toBe(0);
    expect(w.outbox.appended).toEqual([]);
  });

  it('does not read an awaiting_host room again and changes nothing', async () => {
    const w = await world();
    await w.useCases.getAssignment({ agentId: 'agent-1' });
    expect((await w.rooms.findById('room-1'))?.stage).toBe('awaiting_host');
    expect(await readsFor(w)).toBe(0);
    expect(w.outbox.appended).toEqual([]);
  });

  it('does not read a closed room again and changes nothing', async () => {
    const w = await created();
    const closed = await w.useCases.closeRoom({ accountId: 'account-1', roomId: 'room-1' });
    expect(closed.ok).toBe(true);
    expect((await w.rooms.findById('room-1'))?.stage).toBe('closed');
    expect(await readsFor(w)).toBe(0);
    expect(w.outbox.appended).toEqual([]);
  });

  it('does not read an expired room again and changes nothing', async () => {
    const w = await world();
    w.clock.advance(4 * 60_000);
    await w.useCases.expireRooms();
    expect((await w.rooms.findById('room-1'))?.stage).toBe('expired');
    expect(await readsFor(w)).toBe(0);
    expect(w.outbox.appended).toEqual([]);
  });

  it('reads a created room again and marks the member', async () => {
    const w = await created();
    expect(await readsFor(w)).toBe(1);
    expect(w.outbox.appended.map((event) => event.type)).toEqual(['RoomMemberChanged']);
  });

  it('reads an active room again and marks the member', async () => {
    const w = await created();
    await w.useCases.getAssignment({ agentId: 'agent-2' });
    await w.useCases.recordObservation({ agentId: 'agent-2', roomId: 'room-1', body: seen('k9') });
    expect((await w.rooms.findById('room-1'))?.stage).toBe('active');
    expect(await readsFor(w)).toBe(1);
    expect(w.outbox.appended.map((event) => event.type)).toEqual(['RoomMemberChanged']);
  });
});
