import { beforeEach, describe, expect, it } from 'vitest';
import { dismissRoom, isRoomDismissed } from './dismissed-rooms.ts';

beforeEach(() => {
  window.localStorage.clear();
});

describe('dismissed rooms (RSC-20, ARL-05)', () => {
  it('remembers a room put away', () => {
    expect(isRoomDismissed('r1')).toBe(false);
    dismissRoom('r1');
    expect(isRoomDismissed('r1')).toBe(true);
    expect(isRoomDismissed('r2')).toBe(false);
  });

  it('keeps only the latest twenty rooms', () => {
    for (let i = 0; i < 25; i += 1) dismissRoom(`r${i}`);
    expect(isRoomDismissed('r0')).toBe(false);
    expect(isRoomDismissed('r4')).toBe(false);
    expect(isRoomDismissed('r5')).toBe(true);
    expect(isRoomDismissed('r24')).toBe(true);
  });

  it('does not list a room twice', () => {
    dismissRoom('r1');
    dismissRoom('r1');
    expect(JSON.parse(window.localStorage.getItem('d2rmm.dismissed-rooms') ?? '[]')).toEqual(['r1']);
  });

  it('survives storage that refuses to answer', () => {
    const real = Storage.prototype.getItem;
    Storage.prototype.getItem = () => {
      throw new Error('blocked');
    };
    try {
      expect(isRoomDismissed('r1')).toBe(false);
    } finally {
      Storage.prototype.getItem = real;
    }
  });
});
