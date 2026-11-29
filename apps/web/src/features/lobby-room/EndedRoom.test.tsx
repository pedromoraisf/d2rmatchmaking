import { cleanup, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderInLanguage } from '../../test/render.tsx';
import { EndedRoom } from './EndedRoom.tsx';
import { isRoomDismissed } from './dismissed-rooms.ts';
import type { RoomEnding } from './room-logic.ts';
import type { RoomShown } from './room-shown.ts';

beforeEach(() => {
  window.localStorage.clear();
});
afterEach(cleanup);

function room(overrides: Partial<RoomShown> = {}): RoomShown {
  return {
    roomId: '4821',
    gameName: 'mmbaalh-13',
    stage: 'closed',
    run: 2,
    activity: 'baal',
    difficulty: 'hell',
    members: [],
    runs: [
      { run: 1, gameName: 'mmbaalh-12', openedAt: '2026-11-29T10:00:00.000Z' },
      { run: 2, gameName: 'mmbaalh-13', openedAt: '2026-11-29T10:06:41.000Z' },
    ],
    expiresAt: null,
    serverNow: '2026-11-29T10:10:00.000Z',
    nextGameName: null,
    openedAt: '2026-11-29T10:00:00.000Z',
    ...overrides,
  };
}

function show(ending: RoomEnding, languages: readonly string[] = ['en-US']) {
  const onPutAway = vi.fn();
  renderInLanguage(<EndedRoom ending={ending} room={room()} onPutAway={onPutAway} />, languages);
  return { onPutAway };
}

describe('EndedRoom: what each ending says', () => {
  it('says the game was not created within 3 minutes when the room expired (RSC-16)', () => {
    show('expired');
    expect(screen.getByText('The room expired')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toContain('not created within 3 minutes');
    expect(screen.getByRole('status').textContent).toContain('released');
  });

  it('says the host closed the room when it was closed (RSC-17)', () => {
    show('closed');
    expect(screen.getByText('The room was closed')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toContain('The host closed the room');
  });

  it('says the viewer left and that their slot reopens when they pressed Leave (RSC-18)', () => {
    show('left');
    expect(screen.getByText('You left the room')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toContain('slot reopens on the room list');
  });

  it('says the viewer is no longer in the room when the server removed them, naming no cause (RSC-18)', () => {
    show('removed');
    expect(screen.getByText('You are no longer in this room')).toBeTruthy();
    const body = screen.getByRole('status').textContent ?? '';
    expect(body).toContain('The server removed you from the room');
    expect(body).not.toMatch(/agent|offline|heartbeat|stream/i);
  });

  it('is in Portuguese for a Portuguese browser', () => {
    show('expired', ['pt-BR']);
    expect(screen.getByText('A sala expirou')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Voltar às salas abertas' })).toBeTruthy();
  });
});

describe('EndedRoom: the run history stays (RSC-16, RSC-17)', () => {
  it('lists every run with its game name and, for a finished run, how long it lasted', () => {
    show('closed');
    const table = screen.getByRole('region', { name: 'Runs in this room' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(2);
    expect(rows[0]?.textContent).toContain('mmbaalh-12');
    expect(rows[0]?.textContent).toContain('6:41');
    expect(rows[1]?.textContent).toContain('mmbaalh-13');
    expect(rows[1]?.textContent).not.toContain('Now');
  });
});

describe('EndedRoom: Back to open rooms (RSC-16…RSC-20)', () => {
  it('offers one button, puts the room away and tells the site', async () => {
    const { onPutAway } = show('expired');
    const buttons = screen.getAllByRole('button');
    expect(buttons.map((b) => b.textContent)).toEqual(['Back to open rooms']);
    await userEvent.click(buttons[0] as HTMLElement);
    expect(isRoomDismissed('4821')).toBe(true);
    expect(onPutAway).toHaveBeenCalledOnce();
  });

  it('keeps the room put away across a remount', async () => {
    show('closed');
    await userEvent.click(screen.getByRole('button', { name: 'Back to open rooms' }));
    cleanup();
    expect(isRoomDismissed('4821')).toBe(true);
  });

  it('stores only the room id in the browser', async () => {
    show('closed');
    await userEvent.click(screen.getByRole('button', { name: 'Back to open rooms' }));
    expect(window.localStorage.getItem('d2rmm.dismissed-rooms')).toBe('["4821"]');
  });

  it('can be reached and operated by keyboard alone', async () => {
    const { onPutAway } = show('left');
    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getByRole('region', { name: 'Runs in this room' }));
    await userEvent.tab();
    expect(document.activeElement?.textContent).toBe('Back to open rooms');
    await userEvent.keyboard('{Enter}');
    expect(onPutAway).toHaveBeenCalledOnce();
  });
});
