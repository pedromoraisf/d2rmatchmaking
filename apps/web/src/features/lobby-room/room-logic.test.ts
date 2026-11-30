import { describe, expect, it } from 'vitest';
import {
  endingOf,
  formatClock,
  hostChanged,
  runClock,
  runDuration,
  screenOf,
  secondsLeft,
  stepStateOf,
  type RoomMemberFact,
} from './room-logic.ts';

const T0 = '2026-11-29T10:00:00.000Z';
const at = (seconds: number) => new Date(Date.parse(T0) + seconds * 1000).toISOString();

describe('screenOf (RSC-09)', () => {
  it('shows the room before the game on run 1 until the room is active', () => {
    expect(screenOf('formed', 1)).toBe('room');
    expect(screenOf('awaiting_host', 1)).toBe('room');
    expect(screenOf('created', 1)).toBe('room');
  });

  it('shows the in-game screen when the room is active, on any run', () => {
    expect(screenOf('active', 1)).toBe('in-game');
    expect(screenOf('active', 4)).toBe('in-game');
  });

  it('keeps the in-game screen while the party rejoins a later run', () => {
    expect(screenOf('awaiting_host', 2)).toBe('in-game');
    expect(screenOf('created', 2)).toBe('in-game');
    expect(screenOf('awaiting_host', 1)).toBe('room');
  });

  it('shows the room screen for a formed room even on a later run', () => {
    expect(screenOf('formed', 2)).toBe('room');
  });

  it('shows the ending of an expired or closed room on any run', () => {
    expect(screenOf('expired', 1)).toBe('expired');
    expect(screenOf('expired', 3)).toBe('expired');
    expect(screenOf('closed', 1)).toBe('closed');
    expect(screenOf('closed', 3)).toBe('closed');
  });
});

describe('stepStateOf (RSC-02)', () => {
  it('marks the steps before the stage reached, the stage current and the rest to come', () => {
    expect(
      ['formed', 'awaiting_host', 'created', 'active'].map((s) => stepStateOf(s as 'formed', 'created')),
    ).toEqual(['reached', 'reached', 'current', 'upcoming']);
  });

  it('marks the first step current in a formed room and the last current in an active one', () => {
    expect(stepStateOf('formed', 'formed')).toBe('current');
    expect(stepStateOf('active', 'formed')).toBe('upcoming');
    expect(stepStateOf('active', 'active')).toBe('current');
    expect(stepStateOf('created', 'active')).toBe('reached');
  });

  it('marks every step to come for an ended room, which is no step', () => {
    expect(stepStateOf('formed', 'expired')).toBe('upcoming');
    expect(stepStateOf('active', 'closed')).toBe('upcoming');
  });
});

describe('secondsLeft (RSC-07)', () => {
  it('is null when the room has no expiry', () => {
    expect(secondsLeft(null, T0, 5000)).toBeNull();
  });

  it('counts from the server clock, not from the page', () => {
    expect(secondsLeft(at(180), T0, 0)).toBe(180);
    expect(secondsLeft(at(180), at(60), 0)).toBe(120);
  });

  it('subtracts the time the page has held the view', () => {
    expect(secondsLeft(at(180), T0, 60_000)).toBe(120);
  });

  it('rounds a part of a second up, so zero shows only when the time is up', () => {
    expect(secondsLeft(at(180), T0, 179_001)).toBe(1);
    expect(secondsLeft(at(180), T0, 180_000)).toBe(0);
  });

  it('never goes below zero', () => {
    expect(secondsLeft(at(180), T0, 400_000)).toBe(0);
    expect(secondsLeft(at(10), at(50), 0)).toBe(0);
  });
});

describe('runClock (RSC-10)', () => {
  it('counts whole seconds since the run opened, on the server clock', () => {
    expect(runClock(T0, at(252), 0)).toBe(252);
  });

  it('adds the time the page has held the view and rounds down', () => {
    expect(runClock(T0, at(10), 2_900)).toBe(12);
    expect(runClock(T0, at(10), 999)).toBe(10);
  });

  it('is zero when the run opens at the server time and never negative', () => {
    expect(runClock(T0, T0, 0)).toBe(0);
    expect(runClock(at(30), T0, 0)).toBe(0);
  });

  it('shows the same figure after a reload that reads the same server time', () => {
    expect(runClock(T0, at(120), 0)).toBe(runClock(T0, at(120), 0));
  });
});

describe('runDuration (RSC-15)', () => {
  it('is the time from the run opening to the next run opening', () => {
    expect(runDuration(T0, at(361))).toBe(361);
  });

  it('is null when either time is missing', () => {
    expect(runDuration(undefined, at(10))).toBeNull();
    expect(runDuration(T0, undefined)).toBeNull();
  });

  it('is never negative', () => {
    expect(runDuration(at(10), T0)).toBe(0);
  });
});

describe('formatClock', () => {
  it('shows minutes and two-digit seconds', () => {
    expect(formatClock(0)).toBe('0:00');
    expect(formatClock(8)).toBe('0:08');
    expect(formatClock(59)).toBe('0:59');
    expect(formatClock(60)).toBe('1:00');
    expect(formatClock(252)).toBe('4:12');
  });

  it('shows hours from one hour on', () => {
    expect(formatClock(3599)).toBe('59:59');
    expect(formatClock(3600)).toBe('1:00:00');
    expect(formatClock(3725)).toBe('1:02:05');
  });

  it('clamps a negative or fractional figure', () => {
    expect(formatClock(-5)).toBe('0:00');
    expect(formatClock(61.9)).toBe('1:01');
  });
});

const member = (
  accountId: string,
  role: 'host' | 'member',
  cls: RoomMemberFact['class'] = 'sorceress',
  level = 88,
): RoomMemberFact => ({
  accountId,
  role,
  class: cls,
  level,
});

describe('hostChanged (RSC-19)', () => {
  const before = [member('a', 'host'), member('b', 'member', 'paladin', 91)];

  it('reports nothing on the first view', () => {
    expect(hostChanged(null, before)).toBeNull();
  });

  it('reports nothing while the host stays', () => {
    expect(hostChanged(before, [member('a', 'host'), member('b', 'member', 'paladin', 91)])).toBeNull();
  });

  it('reports the member who became host, with class and level and no name', () => {
    const next = hostChanged(before, [member('b', 'host', 'paladin', 91)]);
    expect(next).toEqual({ accountId: 'b', role: 'host', class: 'paladin', level: 91 });
  });

  it('reports nothing when the current view has no host', () => {
    expect(hostChanged(before, [member('b', 'member')])).toBeNull();
  });

  it('reports nothing when the previous view had no host', () => {
    expect(hostChanged([member('b', 'member')], [member('b', 'host')])).toBeNull();
  });
});

describe('endingOf (RSC-16, RSC-17, RSC-18)', () => {
  it('is null while the room is open', () => {
    expect(endingOf({ stage: 'active' }, { stage: 'active' }, false)).toBeNull();
    expect(endingOf(null, { stage: 'formed' }, false)).toBeNull();
  });

  it('is the end the server reports when the server returns an ended room', () => {
    expect(endingOf({ stage: 'awaiting_host' }, { stage: 'expired' }, false)).toBe('expired');
    expect(endingOf({ stage: 'active' }, { stage: 'closed' }, true)).toBe('closed');
    expect(endingOf(null, { stage: 'closed' }, false)).toBe('closed');
  });

  it('is left when an open room is gone and the viewer pressed Leave', () => {
    expect(endingOf({ stage: 'created' }, null, true)).toBe('left');
  });

  it('is removed when an open room is gone and the viewer did not press Leave', () => {
    expect(endingOf({ stage: 'active' }, null, false)).toBe('removed');
  });

  it('is null when there was no open room to be out of', () => {
    expect(endingOf(null, null, false)).toBeNull();
    expect(endingOf({ stage: 'closed' }, null, false)).toBeNull();
    expect(endingOf({ stage: 'expired' }, null, true)).toBeNull();
  });
});
