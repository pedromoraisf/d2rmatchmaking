import type { CharacterView, RoomRow } from '@d2rmm/contracts';
import { describe, expect, it } from 'vitest';
import { joinBlockKeys } from './join-block.ts';
import { entriesOf } from './room-list-state.ts';

const SORC: CharacterView = {
  id: 'c-sorc',
  name: 'Sorc',
  class: 'sorceress',
  level: 80,
  hardcore: false,
  ladder: 'ladder',
  era: 'lod',
  unlockedDifficulties: ['normal', 'nightmare', 'hell'],
  readAt: '2026-11-10T12:00:00.000Z',
};

const ROW: RoomRow = {
  id: 'r-1',
  origin: 'platform',
  gameName: 'mmbaalh-1',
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

type Account = { character: CharacterView | null; agentOnline: boolean; inRoom: boolean };
const ACCOUNT: Account = { character: SORC, agentOnline: true, inRoom: false };

function keysOf(over: Partial<RoomRow>, account: Account = ACCOUNT): string[] {
  const [entry] = entriesOf([{ ...ROW, ...over }], account.character);
  if (entry === undefined) {
    throw new Error('no entry');
  }
  return joinBlockKeys(entry, account);
}

describe('joinBlockKeys', () => {
  it('has no reason for a row the character fits', () => {
    expect(keysOf({})).toStrictEqual([]);
  });

  it('says a full room is full', () => {
    expect(keysOf({ members: 8 })).toStrictEqual(['roomEntry.join.reasons.full']);
  });

  it('says a PvP room that started has started, and a leveling room that closed is not joinable', () => {
    expect(keysOf({ activity: 'duel1v1', stage: 'active', members: 1, capacity: 2 })).toStrictEqual([
      'roomEntry.join.reasons.started',
    ]);
    expect(keysOf({ stage: 'closed' })).toStrictEqual(['roomEntry.join.reasons.notJoinable']);
  });

  it('lets a leveling room that is active be joined', () => {
    expect(keysOf({ stage: 'active' })).toStrictEqual([]);
  });

  it('says every fit reason that applies', () => {
    expect(keysOf({ ladder: 'non-ladder', era: 'rotw' })).toStrictEqual([
      'roomEntry.join.reasons.ladder-mismatch',
      'roomEntry.join.reasons.era-mismatch',
    ]);
  });

  it('says there is no character, the player is in a room, or the agent is offline', () => {
    expect(keysOf({}, { ...ACCOUNT, character: null })).toStrictEqual(['roomEntry.join.reasons.noCharacter']);
    expect(keysOf({}, { ...ACCOUNT, inRoom: true })).toStrictEqual(['roomEntry.join.reasons.inRoom']);
    expect(keysOf({}, { ...ACCOUNT, agentOnline: false })).toStrictEqual([
      'roomEntry.join.reasons.agentOffline',
    ]);
  });

  it('puts the row before the account and the account before the fit', () => {
    expect(keysOf({ members: 8, ladder: 'non-ladder' }, { ...ACCOUNT, inRoom: true })).toStrictEqual([
      'roomEntry.join.reasons.full',
    ]);
    expect(keysOf({ ladder: 'non-ladder' }, { ...ACCOUNT, inRoom: true })).toStrictEqual([
      'roomEntry.join.reasons.inRoom',
    ]);
    expect(keysOf({ ladder: 'non-ladder' }, { ...ACCOUNT, agentOnline: false })).toStrictEqual([
      'roomEntry.join.reasons.agentOffline',
    ]);
  });
});
