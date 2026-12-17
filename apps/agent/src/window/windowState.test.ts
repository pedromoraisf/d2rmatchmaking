// AGW-02, AGW-08: one pure function picks the screen, with this order: terms, needs attention, ready check, presence
// confirmed, joining, connected, pair this PC.
import { describe, expect, it } from 'vitest';
import type { RoomState } from '../shared/labels.ts';
import {
  ATTENTION_VIEWS,
  CONFIRMED_VIEW,
  CONNECTED_VIEW,
  ELSEWHERE_VIEW,
  GAME_CLOSED_VIEW,
  JOINING_VIEW,
  PAIR_VIEW,
  READY_CHECK_VIEW,
} from './fixtures.ts';
import { attentionCause, windowState } from './windowState.ts';

describe('windowState (AGW-02)', () => {
  it.each([
    ['pair', PAIR_VIEW],
    ['connected', CONNECTED_VIEW],
    ['readyCheck', READY_CHECK_VIEW],
    ['joining', JOINING_VIEW],
    ['joining', ELSEWHERE_VIEW],
    ['confirmed', CONFIRMED_VIEW],
  ] as const)('shows %s for its view', (screen, view) => {
    expect(windowState(view, true)).toStrictEqual({ screen });
  });

  it('never shows a confirmed room as "you are in" while the game is closed, and returns when it runs (ARJ-08)', () => {
    expect(windowState(GAME_CLOSED_VIEW, true)).toStrictEqual({ screen: 'joining' });
    expect(
      windowState(
        { ...GAME_CLOSED_VIEW, room: { ...(GAME_CLOSED_VIEW.room as RoomState), gameClosed: false } },
        true,
      ),
    ).toStrictEqual({ screen: 'confirmed' });
    const neverConfirmed = {
      ...JOINING_VIEW,
      room: { ...(JOINING_VIEW.room as RoomState), gameClosed: true },
    };
    expect(windowState(neverConfirmed, true)).toStrictEqual({ screen: 'joining' });
  });

  it('shows the pairing screen before the core publishes its first state', () => {
    expect(windowState(null, true)).toStrictEqual({ screen: 'pair' });
  });

  it('shows the capture terms before anything else while there is no consent (AGW-09)', () => {
    for (const view of [null, PAIR_VIEW, CONFIRMED_VIEW, ATTENTION_VIEWS.offline]) {
      expect(windowState(view, false)).toStrictEqual({ screen: 'terms' });
    }
  });

  it.each(Object.entries(ATTENTION_VIEWS))('needs attention for %s', (cause, view) => {
    expect(windowState(view, true)).toStrictEqual({ screen: 'attention', cause });
  });

  it('lets a problem outrank an open ready check and a confirmed room (decision 10)', () => {
    expect(windowState({ ...READY_CHECK_VIEW, connectivity: 'unreachable' }, true)).toStrictEqual({
      screen: 'attention',
      cause: 'offline',
    });
    expect(windowState({ ...CONFIRMED_VIEW, update: 'failed' }, true)).toStrictEqual({
      screen: 'attention',
      cause: 'updateFailed',
    });
  });

  it('lets an open ready check outrank a held room', () => {
    expect(windowState({ ...JOINING_VIEW, readyCheckOpen: true }, true)).toStrictEqual({
      screen: 'readyCheck',
    });
  });

  it('calls an agent offline when the pairing cannot reach the server, paired or not (AGS-11)', () => {
    expect(windowState({ ...PAIR_VIEW, pairing: 'unreachable' }, true)).toStrictEqual({
      screen: 'attention',
      cause: 'offline',
    });
  });

  it('does not call an unpaired agent offline just because connectivity says so', () => {
    expect(windowState({ ...PAIR_VIEW, connectivity: 'unreachable' }, true)).toStrictEqual({
      screen: 'pair',
    });
  });

  it('keeps the first cause of the order when several apply', () => {
    const view = {
      ...ATTENTION_VIEWS.updateRequired,
      connectivity: 'unreachable',
      hotkeyUnavailable: 'refused',
    } as const;
    expect(attentionCause(view)).toBe('updateRequired');
    expect(attentionCause({ ...view, update: 'idle' })).toBe('offline');
    expect(attentionCause({ ...view, update: 'idle', connectivity: 'connected' })).toBe('hotkeyRefused');
  });

  it('has no cause for a healthy agent, and a capture that only reads badly is not one', () => {
    expect(attentionCause(CONNECTED_VIEW)).toBeNull();
    expect(
      attentionCause({
        ...CONNECTED_VIEW,
        capture: {
          brightness: 90,
          blank: false,
          windowWidth: 1920,
          windowHeight: 1080,
          party: null,
          method: 'print-window',
          readRatePercent: 80,
        },
      }),
    ).toBeNull();
  });

  // ARR-08: a resolution no real print has proved, after a minute with no screen recognised, is told as not verified.
  it('says the resolution is not verified only when the core says so, after every other cause', () => {
    const notVerified = ATTENTION_VIEWS.notVerified;
    expect(attentionCause(notVerified)).toBe('notVerified');
    expect(attentionCause({ ...notVerified, hotkeyUnavailable: 'refused' })).toBe('hotkeyRefused');
    expect(
      attentionCause({
        ...notVerified,
        capture: { ...notVerified.capture, resolutionNotVerified: false },
      }),
    ).toBeNull();
  });
});
