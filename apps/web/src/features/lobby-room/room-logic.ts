// The room screens' decisions as pure functions (RSC-02, RSC-07, RSC-09, RSC-10, RSC-15, RSC-18, RSC-19; AGENTS.md
// rule 12): which screen, how long is left, how long a run has gone, who the host is now, how a room ended for the
// viewer. No React, no clock of their own: the caller passes the server's times and the time elapsed since it read them.
import type { CharacterClass, RoomView } from '@d2rmm/contracts';

export type RoomStage = RoomView['stage'];

/** The stages of the stepper, in order (FR-15). `closed` and `expired` end the room and are not steps. */
export const STEPPER_STAGES: readonly RoomStage[] = ['formed', 'awaiting_host', 'created', 'active'];

export type StepState = 'reached' | 'current' | 'upcoming';

/** Where a stepper step stands for a room in `stage`: before it reached, it current, after it to come. */
export function stepStateOf(step: RoomStage, stage: RoomStage): StepState {
  const at = STEPPER_STAGES.indexOf(stage);
  const index = STEPPER_STAGES.indexOf(step);
  if (at < 0) return 'upcoming';
  if (index < at) return 'reached';
  return index === at ? 'current' : 'upcoming';
}

export type RoomScreenKind = 'room' | 'in-game' | 'expired' | 'closed';

/**
 * The screen a room shows. The in-game screen is the run in progress: `active`, and every run after the first while its
 * party rejoins (the canvas's "fresh run", RSC-09); the player is never shown both.
 */
export function screenOf(stage: RoomStage, run: number): RoomScreenKind {
  if (stage === 'expired' || stage === 'closed') return stage;
  if (stage === 'active') return 'in-game';
  return run >= 2 && (stage === 'awaiting_host' || stage === 'created') ? 'in-game' : 'room';
}

function secondsBetween(fromIso: string, toIso: string): number {
  return (Date.parse(toIso) - Date.parse(fromIso)) / 1000;
}

/**
 * Whole seconds before the room expires, from the server's two times and the time the page has held the view (RSC-07).
 * `null` when the room has no expiry. Never negative: the screen waits for the server's `expired` and draws no ending of
 * its own at zero.
 */
export function secondsLeft(expiresAt: string | null, serverNow: string, elapsedMs: number): number | null {
  if (expiresAt === null) return null;
  const left = secondsBetween(serverNow, expiresAt) - elapsedMs / 1000;
  return Math.max(0, Math.ceil(left));
}

/** Whole seconds a run has gone since it opened, on the server's clock (RSC-10). Never negative. */
export function runClock(openedAt: string, serverNow: string, elapsedMs: number): number {
  return Math.max(0, Math.floor(secondsBetween(openedAt, serverNow) + elapsedMs / 1000));
}

/** How long a finished run lasted: from its opening to the next run's; `null` when either time is missing (RSC-15). */
export function runDuration(openedAt: string | undefined, nextOpenedAt: string | undefined): number | null {
  if (openedAt === undefined || nextOpenedAt === undefined) return null;
  return Math.max(0, Math.floor(secondsBetween(openedAt, nextOpenedAt)));
}

/** `m:ss`, or `h:mm:ss` from one hour on (a clock never shows 75:00). */
export function formatClock(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/** The members of a room as the decisions below read them. */
export interface RoomMemberFact {
  accountId: string;
  role: 'host' | 'member';
  class: CharacterClass | null;
  level: number | null;
}

/**
 * The member who became host between two views of the same room, or `null` (RSC-19). A first view has nothing to
 * compare with, and a view without a host (nobody is left) changes nothing.
 */
export function hostChanged(
  previous: readonly RoomMemberFact[] | null,
  current: readonly RoomMemberFact[],
): RoomMemberFact | null {
  if (previous === null) return null;
  const before = previous.find((member) => member.role === 'host');
  const now = current.find((member) => member.role === 'host');
  if (before === undefined || now === undefined) return null;
  return before.accountId === now.accountId ? null : now;
}

export type RoomEnding = 'expired' | 'closed' | 'left' | 'removed';

/**
 * How the room ended for the viewer, or `null` while it has not (RSC-16…RSC-18). A room the server still returns as
 * `expired` or `closed` ended that way; a room that was open and is no longer returned means the viewer is out of it:
 * `left` when they pressed Leave in this page, `removed` otherwise (no cause is claimed that the contract does not carry).
 */
export function endingOf(
  previous: { stage: RoomStage } | null,
  current: { stage: RoomStage } | null,
  pressedLeave: boolean,
): RoomEnding | null {
  if (current !== null) {
    return current.stage === 'expired' || current.stage === 'closed' ? current.stage : null;
  }
  if (previous === null || previous.stage === 'expired' || previous.stage === 'closed') return null;
  return pressedLeave ? 'left' : 'removed';
}
