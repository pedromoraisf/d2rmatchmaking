import { act, renderHook } from '@testing-library/react';
import type { ReadyCheckOutcome } from '@d2rmm/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PENALTY_SECONDS, penaltyEndsAt, secondsLeft, usePenalty } from './use-penalty.ts';

const NOW = 1_000_000;

describe('penaltyEndsAt', () => {
  it('gives five minutes to a player who did not answer', () => {
    expect(penaltyEndsAt({ outcome: 'timed-out', acceptedByYou: false }, NOW)).toBe(NOW + 300_000);
    expect(PENALTY_SECONDS).toBe(300);
  });

  it.each([
    ['a player who had accepted', { outcome: 'timed-out', acceptedByYou: true }],
    ['a decline', { outcome: 'declined', acceptedByYou: false }],
    ['a match', { outcome: 'accepted', acceptedByYou: false }],
    ['no outcome', null],
  ] as const)('gives none for %s', (_name, outcome) => {
    expect(penaltyEndsAt(outcome, NOW)).toBeNull();
  });
});

describe('secondsLeft', () => {
  it('counts whole seconds up, and is null at the end, after it, and with no wait', () => {
    expect(secondsLeft(NOW + 1_001, NOW)).toBe(2);
    expect(secondsLeft(NOW + 1_000, NOW)).toBe(1);
    expect(secondsLeft(NOW + 1, NOW)).toBe(1);
    expect(secondsLeft(NOW, NOW)).toBeNull();
    expect(secondsLeft(NOW - 5, NOW)).toBeNull();
    expect(secondsLeft(null, NOW)).toBeNull();
  });
});

describe('usePenalty', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date', 'setInterval', 'clearInterval'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const timedOut = (id: string, acceptedByYou = false) => ({
    id,
    outcome: 'timed-out' as ReadyCheckOutcome,
    acceptedByYou,
  });

  it('counts down the five minutes after a check the player did not answer, then ends', () => {
    const { result } = renderHook(() => usePenalty(timedOut('rc-1')));
    expect(result.current).toBe(300);
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(result.current).toBe(240);
    act(() => {
      vi.advanceTimersByTime(240_000);
    });
    expect(result.current).toBeNull();
  });

  it('has no wait before a check ends, or after one the player answered', () => {
    expect(renderHook(() => usePenalty(null)).result.current).toBeNull();
    expect(renderHook(() => usePenalty(timedOut('rc-2', true))).result.current).toBeNull();
  });

  it('does not restart the wait when the same outcome is shown again', () => {
    const { result, rerender } = renderHook(({ outcome }) => usePenalty(outcome), {
      initialProps: { outcome: timedOut('rc-3') },
    });
    act(() => {
      vi.advanceTimersByTime(100_000);
    });
    rerender({ outcome: timedOut('rc-3') });
    expect(result.current).toBe(200);
  });

  it('starts a new wait for a new check', () => {
    const { result, rerender } = renderHook(({ outcome }) => usePenalty(outcome), {
      initialProps: { outcome: timedOut('rc-4') },
    });
    act(() => {
      vi.advanceTimersByTime(100_000);
    });
    rerender({ outcome: timedOut('rc-5') });
    expect(result.current).toBe(300);
  });
});
