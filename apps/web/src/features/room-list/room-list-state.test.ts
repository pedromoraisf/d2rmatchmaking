import { describe, expect, it } from 'vitest';
import type { CharacterView, RoomRow, SiteStreamEvent } from '@d2rmm/contracts';
import {
  applyRoomListEvent,
  EMPTY_ROOM_LIST,
  entriesOf,
  filterEntries,
  NO_FILTERS,
  resetRoomList,
  type RoomListState,
} from './room-list-state.ts';

const id = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const row = (n: number, over: Partial<RoomRow> = {}): RoomRow => ({
  id: id(n),
  origin: 'platform',
  gameName: `mmbaalhell-${String(n)}`,
  activity: 'baal',
  difficulty: 'hell',
  ladder: 'ladder',
  core: 'softcore',
  era: 'lod',
  stage: 'created',
  members: 3,
  capacity: 8,
  ...over,
});
const snapshot = (seq: number, rooms: RoomRow[]): SiteStreamEvent => ({
  type: 'rooms.snapshot',
  data: { region: 'americas', seq, rooms },
});
const changed = (
  seq: number,
  parts: Partial<Extract<SiteStreamEvent, { type: 'rooms.changed' }>['data']> = {},
): SiteStreamEvent => ({
  type: 'rooms.changed',
  data: { seq, added: [], changed: [], removed: [], ...parts },
});

const held: RoomListState = applyRoomListEvent(EMPTY_ROOM_LIST, snapshot(7, [row(1), row(2)]));

describe('applyRoomListEvent (RLU-06)', () => {
  it('replaces the list with a snapshot, whatever it held', () => {
    expect(held).toEqual({ seq: 7, rooms: [row(1), row(2)] });
    expect(applyRoomListEvent(held, snapshot(2, [row(3)]))).toEqual({ seq: 2, rooms: [row(3)] });
  });

  it('ignores a change before any snapshot', () => {
    expect(applyRoomListEvent(EMPTY_ROOM_LIST, changed(1, { added: [row(1)] }))).toBe(EMPTY_ROOM_LIST);
  });

  it('ignores a change whose seq is not higher than the snapshot’s', () => {
    expect(applyRoomListEvent(held, changed(7, { added: [row(3)] }))).toBe(held);
    expect(applyRoomListEvent(held, changed(6, { added: [row(3)] }))).toBe(held);
  });

  it('applies a change with a higher seq and keeps its seq', () => {
    const next = applyRoomListEvent(held, changed(8, { added: [row(3)] }));
    expect(next.seq).toBe(8);
    expect(next.rooms.map((r) => r.id)).toEqual([id(1), id(2), id(3)]);
    expect(applyRoomListEvent(next, changed(8, { added: [row(4)] }))).toBe(next);
  });

  it('updates members and stage of a held room and ignores an id it does not hold', () => {
    const next = applyRoomListEvent(
      held,
      changed(8, {
        changed: [
          { id: id(1), members: 4, stage: 'active' },
          { id: id(9), members: 1, stage: 'created' },
        ],
      }),
    );
    expect(next.rooms).toEqual([row(1, { members: 4, stage: 'active' }), row(2)]);
  });

  it('puts an added row in place of the one with its id', () => {
    const next = applyRoomListEvent(held, changed(8, { added: [row(1, { gameName: 'mmbaalhell-11' })] }));
    expect(next.rooms).toEqual([row(1, { gameName: 'mmbaalhell-11' }), row(2)]);
  });

  it('removes a room by id and ignores an id it does not hold', () => {
    const next = applyRoomListEvent(
      held,
      changed(8, {
        removed: [
          { id: id(1), reason: 'full' },
          { id: id(9), reason: 'closed' },
        ],
      }),
    );
    expect(next.rooms).toEqual([row(2)]);
  });

  it('ignores events that are not about the list', () => {
    const other: SiteStreamEvent = {
      type: 'agent.presence_changed',
      data: { agentId: id(1), online: true, gameRunning: false, screen: 'UNKNOWN' },
    };
    expect(applyRoomListEvent(held, other)).toBe(held);
  });

  it('starts empty again on a reset, so a reconnect takes a new snapshot', () => {
    expect(resetRoomList()).toEqual({ seq: null, rooms: [] });
  });
});

const ana: CharacterView = {
  id: id(50),
  name: 'Ana',
  class: 'sorceress',
  level: 80,
  hardcore: false,
  unlockedDifficulties: ['normal', 'nightmare', 'hell'],
  ladder: 'ladder',
  era: 'lod',
  readAt: '2026-11-29T10:00:00.000Z',
};

describe('filterEntries (RLU-03, RLU-04)', () => {
  const rooms = [
    row(1),
    row(2, { activity: 'chaos', difficulty: 'nightmare', members: 8 }),
    row(3, { activity: 'duel1v1', difficulty: 'hell', members: 1, capacity: 2, stage: 'active' }),
    row(4, { core: 'hardcore' }),
    row(5, { ladder: 'non-ladder' }),
    row(6, { origin: 'spotted' }),
  ];
  const entries = entriesOf(rooms, ana);
  const ids = (list: ReturnType<typeof filterEntries>): string[] => list.map((e) => e.row.id);

  it('shows everything with no filter', () => {
    expect(filterEntries(entries, NO_FILTERS)).toHaveLength(6);
  });

  it('matches all of origin, activity, difficulty, ladder and core', () => {
    expect(ids(filterEntries(entries, { ...NO_FILTERS, activity: 'baal', difficulty: 'hell' }))).toEqual([
      id(1),
      id(4),
      id(5),
      id(6),
    ]);
    expect(ids(filterEntries(entries, { ...NO_FILTERS, core: 'hardcore' }))).toEqual([id(4)]);
    expect(ids(filterEntries(entries, { ...NO_FILTERS, ladder: 'non-ladder' }))).toEqual([id(5)]);
    expect(ids(filterEntries(entries, { ...NO_FILTERS, origin: 'spotted' }))).toEqual([id(6)]);
    expect(ids(filterEntries(entries, { ...NO_FILTERS, activity: 'chaos', difficulty: 'hell' }))).toEqual([]);
  });

  it('keeps only rooms that accept a join with "free slot"', () => {
    expect(ids(filterEntries(entries, { ...NO_FILTERS, freeSlot: true }))).toEqual([
      id(1),
      id(4),
      id(5),
      id(6),
    ]);
  });

  it('keeps only rooms the character fits with "joinable"', () => {
    expect(ids(filterEntries(entries, { ...NO_FILTERS, joinable: true }))).toEqual([id(1), id(6)]);
  });

  it('keeps nothing with "joinable" when there is no character', () => {
    expect(filterEntries(entriesOf(rooms, null), { ...NO_FILTERS, joinable: true })).toEqual([]);
  });

  it('carries the fit and acceptsJoin of each row, also for rows that arrive from the stream', () => {
    const next = applyRoomListEvent(held, changed(8, { added: [row(4, { core: 'hardcore' })] }));
    const entry = entriesOf(next.rooms, ana).find((e) => e.row.id === id(4));
    expect(entry?.fit).toEqual({ ok: false, reasons: ['ladder-mismatch'] });
    expect(entry?.acceptsJoin).toBe(true);
  });
});
