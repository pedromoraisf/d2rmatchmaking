// AGW-04…AGW-08: the five states after the pairing screen, in both languages. Each test reads its text through the same
// translators, so no sentence is repeated here.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RoomState } from '../shared/labels.ts';
import {
  ATTENTION_VIEWS,
  CONFIRMED_VIEW,
  FIXTURE_GAME_NAME,
  FIXTURE_HOTKEY,
  FIXTURE_VERSION,
  JOINING_VIEW,
  ELSEWHERE_VIEW,
  GAME_CLOSED_VIEW,
} from './fixtures.ts';
import { AttentionView, ConfirmedView, ConnectedView, JoiningView, ReadyCheckView } from './StateViews.tsx';
import { LANGUAGES } from './testSupport.ts';
import type { AttentionCause } from './windowState.ts';

afterEach(cleanup);

const joiningRoom = JOINING_VIEW.room as RoomState;
const elsewhereRoom = ELSEWHERE_VIEW.room as RoomState;
const confirmedRoom = CONFIRMED_VIEW.room as RoomState;
const closedRoom = GAME_CLOSED_VIEW.room as RoomState;
const ALT_Q = 'Alt+Q';
const HOTKEY_REFUSED: AttentionCause = 'hotkeyRefused';
const CAUSES = Object.keys(ATTENTION_VIEWS) as AttentionCause[];

describe.each(LANGUAGES)('the states in %s', (_language, t) => {
  const base = { version: FIXTURE_VERSION, translate: t };

  it('connected: one line and a link to the rooms (AGW-04)', () => {
    const onOpen = vi.fn();
    render(<ConnectedView {...base} onOpen={onOpen} />);
    expect(screen.getByRole('status').textContent).toBe(t('window.status.connected'));
    expect(screen.getByText(t('window.line.connected'))).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: t('window.cta.rooms') }));
    expect(onOpen).toHaveBeenCalledWith('rooms');
  });

  it('ready check: the hotkey of the view, a link to the site, no countdown and no Accept (AGW-05)', () => {
    const onOpen = vi.fn();
    render(<ReadyCheckView {...base} hotkey={FIXTURE_HOTKEY} onOpen={onOpen} />);
    expect(screen.getByRole('status').textContent).toBe(t('window.status.partyFound'));
    expect(screen.getByText(t('window.line.readyCheck', { hotkey: FIXTURE_HOTKEY }))).toBeTruthy();
    expect(screen.queryByRole('timer')).toBeNull();
    expect(screen.queryByRole('button', { name: /accept|aceitar/i })).toBeNull();
    expect(onOpen).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: t('window.cta.readyCheck') }));
    expect(onOpen).toHaveBeenCalledExactlyOnceWith('readyCheck');
  });

  it('joining: the room name in the display type, the instruction and the reveal hint (AGW-06)', () => {
    render(<JoiningView {...base} room={joiningRoom} onOpen={vi.fn()} />);
    expect(screen.getByLabelText(t('window.gameNameLabel')).textContent).toBe(FIXTURE_GAME_NAME);
    expect(screen.getByText(t('window.line.joining'))).toBeTruthy();
    expect(screen.getByText(t('room.revealHint'))).toBeTruthy();
  });

  it('joining: says the player is in another game, with the held name only (AGW-06)', () => {
    render(<JoiningView {...base} room={elsewhereRoom} onOpen={vi.fn()} />);
    expect(screen.getByText(t('room.elsewhere', { gameName: FIXTURE_GAME_NAME }))).toBeTruthy();
    expect(screen.queryByText(t('window.line.joining'))).toBeNull();
    expect(screen.queryByText(t('room.revealHint'))).toBeNull();
  });

  it('game closed: says so, never "you are in", with the name and the room link (ARJ-08)', () => {
    const onOpen = vi.fn();
    render(<JoiningView {...base} room={closedRoom} onOpen={onOpen} />);
    expect(screen.getByRole('status').textContent).toBe(t('window.status.gameClosed'));
    expect(screen.getByLabelText(t('window.gameNameLabel')).textContent).toBe(FIXTURE_GAME_NAME);
    expect(screen.getByText(t('window.line.gameClosed'))).toBeTruthy();
    expect(screen.queryByText(t('window.line.confirmed'))).toBeNull();
    expect(screen.queryByText(t('window.line.joining'))).toBeNull();
    expect(screen.queryByText(t('room.revealHint'))).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: t('window.cta.room') }));
    expect(onOpen).toHaveBeenCalledWith('room');
  });

  it('presence confirmed: the name, the closing line and a link to the room (AGW-07)', () => {
    const onOpen = vi.fn();
    render(<ConfirmedView {...base} room={confirmedRoom} onOpen={onOpen} />);
    expect(screen.getByRole('status').textContent).toBe(t('window.status.presenceConfirmed'));
    expect(screen.getByLabelText(t('window.gameNameLabel')).textContent).toBe(FIXTURE_GAME_NAME);
    expect(screen.getByText(t('window.line.confirmed'))).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: t('window.cta.room') }));
    expect(onOpen).toHaveBeenCalledWith('room');
  });

  it.each(CAUSES)(
    'needs attention (%s): its status in words, its line and its one action (AGW-08)',
    (cause) => {
      const onOpen = vi.fn();
      const onNewCode = vi.fn();
      render(
        <AttentionView
          {...base}
          cause={cause}
          view={ATTENTION_VIEWS[cause]}
          onOpen={onOpen}
          onNewCode={onNewCode}
        />,
      );
      const words = screen.getByRole('status').textContent ?? '';
      expect(words).toBe(t(`window.status.${cause}`));
      // The mark is never the only carrier: it has a text alternative equal to the words.
      expect(screen.getByRole('img', { name: words })).toBeTruthy();
      if (cause === 'pairingFailed') {
        fireEvent.click(screen.getByRole('button', { name: t('window.cta.newCode') }));
        expect(onNewCode).toHaveBeenCalledOnce();
      } else {
        fireEvent.click(screen.getByRole('button', { name: t('window.cta.help') }));
        expect(onOpen).toHaveBeenCalledWith('help');
      }
    },
  );

  it('needs attention (hotkey refused) says which key and why, in this language (AGW-08)', () => {
    render(
      <AttentionView
        {...base}
        cause={HOTKEY_REFUSED}
        view={ATTENTION_VIEWS.hotkeyRefused}
        onOpen={vi.fn()}
        onNewCode={vi.fn()}
      />,
    );
    expect(
      screen.getByText(t('window.line.hotkeyRefused', { key: FIXTURE_HOTKEY, reason: 'refused' })),
    ).toBeTruthy();
  });

  it('ready check: names a changed accept hotkey (RDY-07, AST-01; from the old status view tests)', () => {
    render(<ReadyCheckView {...base} hotkey={ALT_Q} onOpen={vi.fn()} />);
    expect(screen.getByText(t('window.line.readyCheck', { hotkey: ALT_Q }))).toBeTruthy();
  });

  it('joining: no reveal hint once the name matched, or when the name is not masked (AGN-04)', () => {
    const matched: RoomState = { ...joiningRoom, matched: true };
    const unmasked: RoomState = { ...joiningRoom, needsReveal: false };
    for (const room of [matched, unmasked]) {
      render(<JoiningView {...base} room={room} onOpen={vi.fn()} />);
      expect(screen.queryByText(t('room.revealHint'))).toBeNull();
      cleanup();
    }
  });

  it.each(['no-manager', 'refused', 'unmapped', 'dispatch'] as const)(
    'needs attention (hotkey refused): shows the reason code %s as its own (AST-08)',
    (reason) => {
      render(
        <AttentionView
          {...base}
          cause={HOTKEY_REFUSED}
          view={{ ...ATTENTION_VIEWS.hotkeyRefused, hotkeyUnavailable: reason }}
          onOpen={vi.fn()}
          onNewCode={vi.fn()}
        />,
      );
      expect(screen.getByText(t('window.line.hotkeyRefused', { key: FIXTURE_HOTKEY, reason }))).toBeTruthy();
    },
  );
});
