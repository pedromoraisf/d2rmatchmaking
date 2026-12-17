import type { CreateRoomRequest } from '@d2rmm/contracts';
import { describe, expect, it } from 'vitest';
import { jsonResponse, routeFetch } from '../test/fake-api.ts';
import { createApiClient } from './api-client.ts';

const ROOM = {
  roomId: 'r-1',
  mode: 'leveling',
  activity: 'baal',
  difficulty: 'hell',
  stage: 'awaiting_host',
  run: 1,
  expectedGameName: 'mmbaalh-1',
  password: '',
  you: 'acc-1',
  runs: [{ run: 1, gameName: 'mmbaalh-1', openedAt: '2026-11-01T10:00:00.000Z' }],
  nextGameName: 'mmbaalh-2',
  openedAt: '2026-11-01T10:00:00.000Z',
  expiresAt: null,
  serverNow: '2026-11-01T10:00:00.000Z',
  members: [{ accountId: 'acc-1', characterId: 'c-1', joinOrder: 1, role: 'host', class: null, level: null }],
};

const CREATE: CreateRoomRequest = {
  activity: 'baal',
  difficulty: 'hell',
  tags: ['teleporter'],
  characterId: 'c-1',
};

describe('createRoom', () => {
  it('posts the room to /v1/rooms and returns the room view', async () => {
    const { fetch, calls } = routeFetch({ 'POST /api/v1/rooms': () => jsonResponse(201, ROOM) });
    const result = await createApiClient(fetch).createRoom(CREATE);
    expect(result).toMatchObject({ ok: true, value: { roomId: 'r-1' } });
    expect(JSON.parse(String(calls[0]?.init.body))).toStrictEqual(CREATE);
  });

  it.each([
    [400, { error: 'invalid-tags' }],
    [409, { error: 'already-in-room' }],
    [422, { error: 'agent-offline' }],
    [429, { error: 'too-many-rooms' }],
    [422, { error: 'not-fit', reasons: ['ladder-mismatch'] }],
  ])('keeps the reason of a %s refusal', async (status, body) => {
    const { fetch } = routeFetch({ 'POST /api/v1/rooms': () => jsonResponse(status, body) });
    expect(await createApiClient(fetch).createRoom(CREATE)).toStrictEqual({
      ok: false,
      failure: 'refused',
      roomRefusal: body,
    });
  });

  it('reads a 400 that is not a refusal as invalid', async () => {
    const { fetch } = routeFetch({ 'POST /api/v1/rooms': () => jsonResponse(400, { error: 'bad' }) });
    expect(await createApiClient(fetch).createRoom(CREATE)).toStrictEqual({ ok: false, failure: 'invalid' });
  });

  it('reads a 401 as unauthenticated and a broken success body as failed', async () => {
    expect(
      await createApiClient(routeFetch({ 'POST /api/v1/rooms': () => jsonResponse(401) }).fetch).createRoom(
        CREATE,
      ),
    ).toStrictEqual({ ok: false, failure: 'unauthenticated' });
    expect(
      await createApiClient(
        routeFetch({ 'POST /api/v1/rooms': () => jsonResponse(201, { nope: true }) }).fetch,
      ).createRoom(CREATE),
    ).toStrictEqual({ ok: false, failure: 'failed' });
  });

  it('reports a request that never arrived as failed', async () => {
    const client = createApiClient(() => Promise.reject(new Error('offline')));
    expect(await client.createRoom(CREATE)).toStrictEqual({ ok: false, failure: 'failed' });
  });
});

describe('joinRoom', () => {
  it('posts the character to the room join route', async () => {
    const { fetch, calls } = routeFetch({ 'POST /api/v1/rooms/r%2F1/join': () => jsonResponse(200, ROOM) });
    const result = await createApiClient(fetch).joinRoom('r/1', { characterId: 'c-1' });
    expect(result.ok).toBe(true);
    expect(JSON.parse(String(calls[0]?.init.body))).toStrictEqual({ characterId: 'c-1' });
  });

  it.each([
    [404, { error: 'room-not-found' }],
    [409, { error: 'room-full' }],
    [409, { error: 'room-not-joinable' }],
  ])('keeps the reason of a %s refusal', async (status, body) => {
    const { fetch } = routeFetch({
      'POST /api/v1/rooms/r-1/join': () => jsonResponse(status, body),
    });
    expect(await createApiClient(fetch).joinRoom('r-1', { characterId: 'c-1' })).toStrictEqual({
      ok: false,
      failure: 'refused',
      roomRefusal: body,
    });
  });

  it('reads a 404 without a refusal body as not found', async () => {
    const { fetch } = routeFetch({ 'POST /api/v1/rooms/r-1/join': () => jsonResponse(404) });
    expect(await createApiClient(fetch).joinRoom('r-1', { characterId: 'c-1' })).toStrictEqual({
      ok: false,
      failure: 'not-found',
    });
  });
});
