import { describe, expect, it } from 'vitest';
import { endedNoticeKey } from './ended-notice.ts';

describe('endedNoticeKey', () => {
  it('says nothing for a match, whoever asked', () => {
    expect(endedNoticeKey('matched', false)).toBeNull();
    expect(endedNoticeKey('matched', true)).toBeNull();
  });

  it('says nothing when the player pressed "Leave queue" here', () => {
    expect(endedNoticeKey('left-by-player', true)).toBeNull();
  });

  it('says the search ended because a room was joined when the player did not ask to leave', () => {
    expect(endedNoticeKey('left-by-player', false)).toBe('quickMatch.ended.joined-room');
  });

  it.each(['agent-offline', 'agent-revoked', 'site-closed'] as const)(
    'gives the existing notice for %s, whoever asked',
    (reason) => {
      expect(endedNoticeKey(reason, false)).toBe(`queue.left.${reason}`);
      expect(endedNoticeKey(reason, true)).toBe(`queue.left.${reason}`);
    },
  );
});
