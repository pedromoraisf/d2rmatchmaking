import { describe, expect, it } from 'vitest';
import type { RoomShown } from '../features/lobby-room/room-shown.ts';
import { isEndedRoom, roomListShown } from './site-state.ts';

const room = (stage: RoomShown['stage'], run = 1): RoomShown =>
  ({
    roomId: 'r-1',
    gameName: 'mmbaalhell-1',
    stage,
    run,
    members: [],
    runs: [],
    nextGameName: null,
    openedAt: '2026-11-01T10:00:00.000Z',
  }) as unknown as RoomShown;

describe('roomListShown (ERL-01)', () => {
  it('shows the list for a signed-in player with no room', () => {
    expect(roomListShown(true, true, null)).toBe(true);
  });

  it.each(['formed', 'awaiting_host', 'created', 'active'] as const)(
    'hides it while the room is %s',
    (stage) => {
      expect(roomListShown(true, true, room(stage))).toBe(false);
    },
  );

  it('hides it for a later run of an open room', () => {
    expect(roomListShown(true, true, room('created', 2))).toBe(false);
  });

  it.each(['closed', 'expired'] as const)('shows it when the newest room is %s', (stage) => {
    expect(roomListShown(true, true, room(stage))).toBe(true);
    expect(isEndedRoom(room(stage))).toBe(true);
  });

  it('never shows it signed out or before the site is ready', () => {
    expect(roomListShown(false, true, null)).toBe(false);
    expect(roomListShown(true, false, null)).toBe(false);
    expect(roomListShown(false, true, room('closed'))).toBe(false);
  });

  it('knows no room is not an ended room', () => {
    expect(isEndedRoom(null)).toBe(false);
  });
});
