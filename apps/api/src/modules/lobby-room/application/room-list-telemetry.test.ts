// The spans of the room list carry bounded attributes only (room-list RLS-16, RLS-10): the region, counts and a filtered flag,
// never an account, a character, a game name or an id of a room.
import { context, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import {
  BasicTracerProvider,
  InMemorySpanExporter,
  SimpleSpanProcessor,
} from '@opentelemetry/sdk-trace-base';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { RoomListing } from '../domain/room-listing.ts';
import { createRoomListUseCases, type ListRoomsRequest } from './room-list-use-cases.ts';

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

const listing: RoomListing = {
  id: 'room-secret-id',
  origin: 'platform',
  region: 'europe',
  gameName: 'mmbaalh-12',
  activity: 'baal',
  difficulty: 'hell',
  ladder: 'ladder',
  core: 'softcore',
  era: 'lod',
  stage: 'created',
  members: 3,
  capacity: 8,
  tags: [],
};

const useCases = createRoomListUseCases({
  reader: { listLive: () => Promise.resolve([listing, { ...listing, id: 'room-2' }]) },
  regions: { regionOf: () => Promise.resolve('europe') },
  characters: { characterOf: () => Promise.resolve(null) },
  floors: { normal: 10, nightmare: 40, hell: 70 },
});

function span(name: string) {
  return exporter.getFinishedSpans().find((candidate) => candidate.name === name);
}

describe('the room list spans', () => {
  it('the query span carries the region, the rows and whether it was filtered', async () => {
    await useCases.listRooms({ accountId: 'account-secret', filters: { activity: 'baal' } });

    expect(span('lobby.room-list.query')?.attributes).toEqual({
      'd2r.room_list.filtered': true,
      'd2r.region': 'europe',
      'd2r.room_list.rows': 2,
    });
  });

  it('an unfiltered query says so', async () => {
    await useCases.listRooms({ accountId: 'account-secret', filters: {} });

    expect(span('lobby.room-list.query')?.attributes['d2r.room_list.filtered']).toBe(false);
  });

  it('a filter left undefined does not make the query filtered', async () => {
    await useCases.listRooms({
      accountId: 'account-secret',
      filters: { activity: undefined } as unknown as ListRoomsRequest['filters'],
    });

    expect(span('lobby.room-list.query')?.attributes['d2r.room_list.filtered']).toBe(false);
  });

  it('a character taken into account makes the query filtered, with no filter at all', async () => {
    await useCases.listRooms({ accountId: 'account-secret', filters: {}, characterId: 'character-secret' });

    expect(span('lobby.room-list.query')?.attributes['d2r.room_list.filtered']).toBe(true);
  });

  it('the snapshot span carries the region and the rows', async () => {
    await useCases.snapshot('europe');

    expect(span('lobby.room-list.snapshot')?.attributes).toEqual({
      'd2r.region': 'europe',
      'd2r.room_list.rows': 2,
    });
  });

  it('no span says an account, a room or a game name', async () => {
    await useCases.listRooms({ accountId: 'account-secret', filters: {} });
    await useCases.snapshot('europe');

    const text = JSON.stringify(exporter.getFinishedSpans().map((finished) => finished.attributes));
    expect(text).not.toContain('account-secret');
    expect(text).not.toContain('room-secret-id');
    expect(text).not.toContain('mmbaalh');
  });
});
