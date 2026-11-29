import { ROOM_TAGS as CONTRACT_TAGS } from '@d2rmm/contracts';
import { describe, expect, it } from 'vitest';
import { ROOM_TAGS } from '../../domain/room-tags.ts';

describe('the predefined room tags (OPR-02)', () => {
  it('are the same in the domain and in the contract, in the same order', () => {
    expect([...ROOM_TAGS]).toEqual([...CONTRACT_TAGS]);
  });
});
