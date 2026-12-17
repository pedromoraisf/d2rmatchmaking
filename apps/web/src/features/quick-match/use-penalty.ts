// The five minutes a player waits after not answering a ready check (FR-13, RDY-05, QMT-07). The API enforces them (the join is
// refused with `ready-check-penalty` and the time left); the site counts them from the moment it learns the check timed out, so the
// button can say so before a request. A small difference between this clock and the API's is harmless: the API answers last.
import { useEffect, useState } from 'react';
import type { ReadyCheckOutcome } from '@d2rmm/contracts';

export const PENALTY_SECONDS = 300;

/** When the wait of a check's outcome ends, or null when the outcome gives none: only a player who did not answer waits. */
export function penaltyEndsAt(
  outcome: { readonly outcome: ReadyCheckOutcome; readonly acceptedByYou: boolean } | null,
  now: number,
): number | null {
  if (outcome === null || outcome.outcome !== 'timed-out' || outcome.acceptedByYou) {
    return null;
  }
  return now + PENALTY_SECONDS * 1000;
}

/** The whole seconds left before `endsAt`, or null once it has passed (or when there is none). */
export function secondsLeft(endsAt: number | null, now: number): number | null {
  if (endsAt === null) {
    return null;
  }
  const left = Math.ceil((endsAt - now) / 1000);
  return left > 0 ? left : null;
}

/** The seconds the player still waits after the check `outcome` that is shown, ticking each second; null when none. */
export function usePenalty(
  outcome: {
    readonly id: string;
    readonly outcome: ReadyCheckOutcome;
    readonly acceptedByYou: boolean;
  } | null,
): number | null {
  const [held, setHeld] = useState<{ id: string; endsAt: number | null } | null>(null);
  const [now, setNow] = useState(() => Date.now());

  // A new outcome starts its own wait once; the same outcome shown again does not restart it.
  useEffect(() => {
    if (outcome !== null && held?.id !== outcome.id) {
      const at = Date.now();
      setHeld({ id: outcome.id, endsAt: penaltyEndsAt(outcome, at) });
      setNow(at);
    }
  }, [outcome, held]);

  const endsAt = held?.endsAt ?? null;
  useEffect(() => {
    if (endsAt === null) {
      return undefined;
    }
    const timer = setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => {
      clearInterval(timer);
    };
  }, [endsAt]);

  return secondsLeft(endsAt, now);
}
