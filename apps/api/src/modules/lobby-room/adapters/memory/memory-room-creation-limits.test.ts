import { describe, expect, it } from 'vitest';
import { MemoryRoomCreationLimits } from './memory-room-creation-limits.ts';

const T0 = new Date('2026-11-29T10:00:00.000Z');
const after = (ms: number) => new Date(T0.getTime() + ms);

describe('MemoryRoomCreationLimits (OPR-04)', () => {
  it('keeps what an account created, per account', async () => {
    const limits = new MemoryRoomCreationLimits();
    await limits.record('ana', T0);
    await limits.record('bruno', after(1000));
    expect(await limits.timestamps('ana')).toEqual([T0]);
    expect(await limits.timestamps('bruno')).toEqual([after(1000)]);
    expect(await limits.timestamps('carla')).toEqual([]);
  });

  it('drops a creation once it is 10 minutes old, and keeps one 9:59.999 old', async () => {
    const limits = new MemoryRoomCreationLimits();
    await limits.record('ana', T0);
    await limits.record('ana', after(600_000 - 1));
    expect(await limits.timestamps('ana')).toHaveLength(2);
    await limits.record('ana', after(600_000));
    expect(await limits.timestamps('ana')).toEqual([after(600_000 - 1), after(600_000)]);
  });

  it('hands out a copy, so a caller cannot change what is kept', async () => {
    const limits = new MemoryRoomCreationLimits();
    await limits.record('ana', T0);
    const read = (await limits.timestamps('ana')) as Date[];
    read.length = 0;
    expect(await limits.timestamps('ana')).toHaveLength(1);
  });

  it('forgets everything on clear', async () => {
    const limits = new MemoryRoomCreationLimits();
    await limits.record('ana', T0);
    limits.clear();
    expect(await limits.timestamps('ana')).toEqual([]);
  });
});
