import { describe, expect, it } from 'vitest';
import { RoomsChangedEvent, RoomsSnapshotEvent, SiteStreamEvent } from '../events/stream.ts';
import {
  CreateRoomRequest,
  JoinRoomRequest,
  RoomFit,
  RoomListQuery,
  RoomListResponse,
  RoomListRow,
  RoomRefusal,
  RoomRow,
  RoomTag,
  ROOM_ACTIVITIES,
  ROOM_REFUSALS,
  ROOM_TAGS,
} from './rooms.ts';

const row = {
  id: 'room-1',
  origin: 'platform',
  gameName: 'mmbaalh-12',
  activity: 'baal',
  difficulty: 'hell',
  ladder: 'ladder',
  core: 'softcore',
  era: 'lod',
  stage: 'created',
  members: 3,
  capacity: 8,
  tags: ['teleporter', 'chill'],
} as const;

describe('RoomRow (RLS-02, RLS-09, RLS-10)', () => {
  it('requires the origin on every row', () => {
    const withoutOrigin: Record<string, unknown> = { ...row };
    delete withoutOrigin['origin'];
    expect(RoomRow.safeParse(withoutOrigin).success).toBe(false);
    expect(RoomRow.parse(row)).toStrictEqual(row);
  });

  it('accepts a spotted origin, which F3 never sends', () => {
    expect(RoomRow.safeParse({ ...row, origin: 'spotted' }).success).toBe(true);
    expect(RoomRow.safeParse({ ...row, origin: 'elsewhere' }).success).toBe(false);
  });

  it('strips what is not a fact or a count: no account, name or member list', () => {
    const parsed = RoomRow.parse({
      ...row,
      accountId: 'account-1',
      battletag: 'Ana#1234',
      characterName: 'Sorc',
      members: 3,
    });
    expect(Object.keys(parsed).sort()).toEqual(Object.keys(row).sort());
    expect(RoomRow.safeParse({ ...row, members: [{ accountId: 'a' }] }).success).toBe(false);
  });

  it('names only the glossary activities', () => {
    expect([...ROOM_ACTIVITIES]).toEqual([
      'baal',
      'chaos',
      'cows',
      'tz',
      'heralds',
      'duel1v1',
      'duel2v2',
      'arena6',
    ]);
    expect(RoomRow.safeParse({ ...row, activity: 'rush' }).success).toBe(false);
    expect(RoomRow.safeParse({ ...row, activity: 'duel4v4' }).success).toBe(false);
  });
});

describe('RoomListRow and RoomListResponse', () => {
  it('adds whether a join is accepted and, optionally, the fit', () => {
    expect(RoomListRow.parse({ ...row, acceptsJoin: true }).fit).toBeUndefined();
    expect(
      RoomListRow.parse({ ...row, acceptsJoin: false, fit: { ok: false, reasons: ['below-floor'] } }).fit,
    ).toEqual({ ok: false, reasons: ['below-floor'] });
    expect(RoomListRow.safeParse(row).success).toBe(false);
  });

  it('refuses a fit that is not ok and gives no reason', () => {
    expect(RoomFit.safeParse({ ok: false, reasons: [] }).success).toBe(false);
    expect(RoomFit.safeParse({ ok: false, reasons: ['moon'] }).success).toBe(false);
  });

  it('names the region it lists', () => {
    expect(RoomListResponse.safeParse({ region: 'europe', rooms: [] }).success).toBe(true);
    expect(RoomListResponse.safeParse({ rooms: [] }).success).toBe(false);
  });
});

describe('RoomListQuery (RLS-04, RLS-05, RLS-06, RLS-08)', () => {
  it('accepts no filter at all', () => {
    expect(RoomListQuery.parse({})).toEqual({});
  });

  it('accepts every filter', () => {
    const query = {
      origin: 'platform',
      activity: 'heralds',
      difficulty: 'nightmare',
      ladder: 'non-ladder',
      core: 'hardcore',
      freeSlot: 'true',
      joinable: 'true',
      characterId: 'character-1',
    };
    expect(RoomListQuery.parse(query)).toEqual(query);
  });

  it('refuses a region, there is no region filter', () => {
    expect(RoomListQuery.safeParse({ region: 'europe' }).success).toBe(false);
  });

  it('refuses an activity outside the glossary and any parameter it does not know', () => {
    expect(RoomListQuery.safeParse({ activity: 'rush' }).success).toBe(false);
    expect(RoomListQuery.safeParse({ page: '2' }).success).toBe(false);
  });

  it('reads freeSlot and joinable only as "true"', () => {
    expect(RoomListQuery.safeParse({ freeSlot: 'false' }).success).toBe(false);
    expect(RoomListQuery.safeParse({ joinable: '1' }).success).toBe(false);
  });
});

describe('the list stream events (RLS-11, RLS-13)', () => {
  it('a snapshot has a region, a seq and rows', () => {
    const event = { type: 'rooms.snapshot', data: { region: 'americas', seq: 0, rooms: [row] } };
    expect(RoomsSnapshotEvent.parse(event)).toStrictEqual(event);
    expect(SiteStreamEvent.parse(event)).toStrictEqual(event);
  });

  it('a change carries whole rows added, id/members/stage changed and id/reason removed', () => {
    const event = {
      type: 'rooms.changed',
      data: {
        seq: 4,
        added: [row],
        changed: [{ id: 'room-2', members: 4, stage: 'active' }],
        removed: [{ id: 'room-3', reason: 'full' }],
      },
    };
    expect(RoomsChangedEvent.parse(event)).toStrictEqual(event);
    expect(SiteStreamEvent.parse(event)).toStrictEqual(event);
  });

  it('strips from a change anything but the id, the count and the stage', () => {
    const parsed = RoomsChangedEvent.parse({
      type: 'rooms.changed',
      data: {
        seq: 1,
        added: [],
        changed: [{ id: 'room-2', members: 4, stage: 'active', gameName: 'mmbaalh-1', accountId: 'a' }],
        removed: [{ id: 'room-3', reason: 'closed', stage: 'closed' }],
      },
    });
    expect(parsed.data.changed[0]).toStrictEqual({ id: 'room-2', members: 4, stage: 'active' });
    expect(parsed.data.removed[0]).toStrictEqual({ id: 'room-3', reason: 'closed' });
  });

  it('refuses a reason outside full, closed and expired, and a seq of zero in a change', () => {
    const base = { type: 'rooms.changed', data: { seq: 1, added: [], changed: [], removed: [] } };
    expect(
      RoomsChangedEvent.safeParse({
        ...base,
        data: { ...base.data, removed: [{ id: 'r', reason: 'not-found' }] },
      }).success,
    ).toBe(false);
    expect(RoomsChangedEvent.safeParse({ ...base, data: { ...base.data, seq: 0 } }).success).toBe(false);
  });
});

describe('RoomTag and the row\u2019s tags (OPR-02)', () => {
  it('names exactly the six predefined tags', () => {
    expect([...ROOM_TAGS]).toEqual([
      'teleporter',
      'leechers-welcome',
      'no-leechers',
      'beginners-welcome',
      'fast-runs',
      'chill',
    ]);
    expect(RoomTag.safeParse('meet me at the waypoint').success).toBe(false);
  });

  it('requires the tags on every row, empty when none, and at most three', () => {
    const withoutTags: Record<string, unknown> = { ...row };
    delete withoutTags['tags'];
    expect(RoomRow.safeParse(withoutTags).success).toBe(false);
    expect(RoomRow.safeParse({ ...row, tags: [] }).success).toBe(true);
    expect(
      RoomRow.safeParse({ ...row, tags: ['teleporter', 'chill', 'fast-runs', 'no-leechers'] }).success,
    ).toBe(false);
    expect(RoomRow.safeParse({ ...row, tags: ['free text'] }).success).toBe(false);
  });
});

describe('CreateRoomRequest (OPR-01 \u2026 OPR-03)', () => {
  const request = { activity: 'baal', difficulty: 'hell', tags: ['teleporter'], characterId: 'char-1' };

  it('accepts an activity, a difficulty, tags and a character', () => {
    expect(CreateRoomRequest.parse(request)).toStrictEqual(request);
    expect(CreateRoomRequest.safeParse({ ...request, tags: [] }).success).toBe(true);
  });

  it.each([
    ['a region', { ...request, region: 'europe' }],
    ['a ladder', { ...request, ladder: 'ladder' }],
    ['a free text note', { ...request, note: 'come' }],
    ['an activity outside the glossary', { ...request, activity: 'rush' }],
    ['a free tag', { ...request, tags: ['meet me'] }],
    ['four tags', { ...request, tags: ['teleporter', 'chill', 'fast-runs', 'no-leechers'] }],
    ['a repeated tag', { ...request, tags: ['chill', 'chill'] }],
    ['no character', { activity: 'baal', difficulty: 'hell', tags: [] }],
  ])('refuses %s', (_name, body) => {
    expect(CreateRoomRequest.safeParse(body).success).toBe(false);
  });
});

describe('JoinRoomRequest and RoomRefusal (OPR-06 \u2026 OPR-08)', () => {
  it('takes a character and nothing else', () => {
    expect(JoinRoomRequest.parse({ characterId: 'char-1' })).toStrictEqual({ characterId: 'char-1' });
    expect(JoinRoomRequest.safeParse({}).success).toBe(false);
    expect(JoinRoomRequest.safeParse({ characterId: 'char-1', region: 'europe' }).success).toBe(false);
  });

  it('names every refusal, and carries the fit reasons with not-fit', () => {
    for (const error of ROOM_REFUSALS) {
      expect(RoomRefusal.safeParse({ error }).success).toBe(true);
    }
    expect(
      RoomRefusal.parse({ error: 'not-fit', reasons: ['ladder-mismatch', 'era-mismatch'] }),
    ).toStrictEqual({
      error: 'not-fit',
      reasons: ['ladder-mismatch', 'era-mismatch'],
    });
    expect(RoomRefusal.safeParse({ error: 'not-fit', reasons: [] }).success).toBe(false);
    expect(RoomRefusal.safeParse({ error: 'unknown-reason' }).success).toBe(false);
  });
});
