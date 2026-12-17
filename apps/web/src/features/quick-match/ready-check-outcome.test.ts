import { describe, expect, it } from 'vitest';
import { readyCheckNotice, readyCheckNoticeKey } from './ready-check-outcome.ts';

describe('readyCheckNotice', () => {
  it('shows no notice when everyone accepted: the room is the answer', () => {
    expect(readyCheckNotice({ outcome: 'accepted', acceptedByYou: true, declinedHere: false })).toBeNull();
  });

  it('tells a player who pressed Decline here that it costs nothing', () => {
    expect(readyCheckNotice({ outcome: 'declined', acceptedByYou: false, declinedHere: true })).toBe(
      'declined-by-you',
    );
  });

  it.each([true, false])('tells the others a member declined (accepted: %s)', (acceptedByYou) => {
    expect(readyCheckNotice({ outcome: 'declined', acceptedByYou, declinedHere: false })).toBe(
      'declined-by-other',
    );
  });

  it('tells a player who accepted that someone did not answer and the queue took them back', () => {
    expect(readyCheckNotice({ outcome: 'timed-out', acceptedByYou: true, declinedHere: false })).toBe(
      'timed-out-accepted',
    );
  });

  it('tells a player who did not answer about the five-minute wait', () => {
    expect(readyCheckNotice({ outcome: 'timed-out', acceptedByYou: false, declinedHere: false })).toBe(
      'timed-out-you',
    );
  });

  it('maps a notice to its translation key', () => {
    expect(readyCheckNoticeKey('timed-out-you')).toBe('quickMatch.outcome.timed-out-you');
  });
});
