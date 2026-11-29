import { describe, expect, it } from 'vitest';
import { isRoomCreationLimited, ROOM_CREATION_LIMIT } from './room-creation-limit.ts';

const NOW = new Date('2026-11-29T10:00:00.000Z');
const ago = (ms: number) => new Date(NOW.getTime() - ms);

describe('isRoomCreationLimited (OPR-04)', () => {
  it('allows 5 rooms in 10 minutes and limits the sixth', () => {
    expect(ROOM_CREATION_LIMIT).toEqual({ max: 5, windowMs: 600_000 });
    expect(
      isRoomCreationLimited(
        Array.from({ length: 4 }, () => ago(1000)),
        NOW,
      ),
    ).toBe(false);
    expect(
      isRoomCreationLimited(
        Array.from({ length: 5 }, () => ago(1000)),
        NOW,
      ),
    ).toBe(true);
  });

  it('counts a creation 9:59.999 old and not one exactly 10 minutes old', () => {
    const four = Array.from({ length: 4 }, () => ago(1000));
    expect(isRoomCreationLimited([...four, ago(600_000 - 1)], NOW)).toBe(true);
    expect(isRoomCreationLimited([...four, ago(600_000)], NOW)).toBe(false);
  });

  it('counts nothing for an account that created none', () => {
    expect(isRoomCreationLimited([], NOW)).toBe(false);
  });
});
