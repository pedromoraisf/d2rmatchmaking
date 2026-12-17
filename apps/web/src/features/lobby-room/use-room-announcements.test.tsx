import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import { createElement, useRef } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { i18nWrapper } from '../../test/render.tsx';
import { announcementsBetween, useRoomAnnouncements } from './use-room-announcements.ts';
import type { RoomMemberShown, RoomShown } from './room-shown.ts';
import { useScreenFocus } from './use-screen-focus.ts';

afterEach(cleanup);

const ALICE: RoomMemberShown = {
  accountId: 'a',
  joinOrder: 1,
  role: 'host',
  confirmed: false,
  class: 'sorceress',
  level: 91,
};
const BOB: RoomMemberShown = {
  accountId: 'b',
  joinOrder: 2,
  role: 'member',
  confirmed: false,
  class: 'barbarian',
  level: 84,
};
const CARA: RoomMemberShown = {
  accountId: 'c',
  joinOrder: 3,
  role: 'member',
  confirmed: false,
  class: 'paladin',
  level: 77,
};

function room(overrides: Partial<RoomShown> = {}): RoomShown {
  return {
    roomId: 'r1',
    gameName: 'mmbaalh-12',
    stage: 'awaiting_host',
    run: 1,
    activity: 'baal',
    difficulty: 'hell',
    members: [ALICE, BOB, CARA],
    runs: [{ run: 1, gameName: 'mmbaalh-12' }],
    expiresAt: null,
    serverNow: '2026-11-29T10:00:00.000Z',
    nextGameName: null,
    openedAt: '2026-11-29T10:00:00.000Z',
    ...overrides,
  };
}

describe('announcementsBetween (RSC-14, RSC-19, RSC-22)', () => {
  it('announces nothing on the first view, for another room, or when nothing changed', () => {
    expect(announcementsBetween(null, room(), 'b')).toEqual([]);
    expect(announcementsBetween(room({ roomId: 'r0' }), room(), 'b')).toEqual([]);
    expect(announcementsBetween(room(), room(), 'b')).toEqual([]);
  });

  it('announces a stage change once, by stage', () => {
    expect(announcementsBetween(room(), room({ stage: 'created' }), 'b')).toEqual([
      { kind: 'stage', stage: 'created' },
    ]);
  });

  it('announces the run, not the stage, when the next run opened', () => {
    const previous = room({ stage: 'active', run: 1 });
    const current = room({ stage: 'awaiting_host', run: 2, gameName: 'mmbaalh-13' });
    expect(announcementsBetween(previous, current, 'b')).toEqual([
      { kind: 'runOpened', run: 2, name: 'mmbaalh-13' },
    ]);
  });

  it('announces a new host by class and level, and "you" to the new host', () => {
    const previous = room();
    const current = room({ members: [{ ...BOB, role: 'host' }, CARA] });
    expect(announcementsBetween(previous, current, 'c')).toEqual([
      { kind: 'newHost', characterClass: 'barbarian', level: 84 },
    ]);
    expect(announcementsBetween(previous, current, 'b')).toEqual([{ kind: 'youHost' }]);
  });

  it('announces a player newly in the game only when nothing bigger changed', () => {
    const confirmed = room({ members: [ALICE, { ...BOB, confirmed: true }, CARA] });
    expect(announcementsBetween(room(), confirmed, 'a')).toEqual([{ kind: 'presence' }]);
    expect(announcementsBetween(room(), { ...confirmed, stage: 'created' }, 'a')).toEqual([
      { kind: 'stage', stage: 'created' },
    ]);
  });

  it('does not announce a member who left the confirmed count or went to another game', () => {
    const before = room({ members: [{ ...ALICE, confirmed: true }, BOB, CARA] });
    expect(announcementsBetween(before, room(), 'b')).toEqual([]);
    const elsewhere = room({ members: [ALICE, { ...BOB, confirmed: true, elsewhere: true }, CARA] });
    expect(announcementsBetween(room(), elsewhere, 'a')).toEqual([]);
  });

  it('announces a member back from a closed game, and nothing for one who closed it (GCM-03)', () => {
    const closed = room({ members: [{ ...ALICE, confirmed: true, gameClosed: true }, BOB, CARA] });
    expect(
      announcementsBetween(room({ members: [{ ...ALICE, confirmed: true }, BOB, CARA] }), closed, 'b'),
    ).toEqual([]);
    expect(
      announcementsBetween(closed, room({ members: [{ ...ALICE, confirmed: true }, BOB, CARA] }), 'b'),
    ).toEqual([{ kind: 'presence' }]);
  });

  it('puts the run before the host change and says both', () => {
    const previous = room({ stage: 'active' });
    const current = room({ stage: 'awaiting_host', run: 2, members: [{ ...BOB, role: 'host' }, CARA] });
    expect(announcementsBetween(previous, current, 'c').map((a) => a.kind)).toEqual(['runOpened', 'newHost']);
  });
});

describe('useRoomAnnouncements', () => {
  it('has no message until the room changes, then says each change once', () => {
    const { result, rerender } = renderHook(({ shown }) => useRoomAnnouncements(shown, 'b'), {
      initialProps: { shown: room() },
      wrapper: i18nWrapper(['en-US']),
    });
    expect(result.current).toBe('');
    rerender({ shown: room({ stage: 'created' }) });
    expect(result.current).toBe('The room is now Created.');
    rerender({ shown: room({ stage: 'created' }) });
    expect(result.current).toBe('The room is now Created.');
  });

  it('says the run and its name when the next run opens', () => {
    const { result, rerender } = renderHook(({ shown }) => useRoomAnnouncements(shown, 'b'), {
      initialProps: { shown: room({ stage: 'active' }) },
      wrapper: i18nWrapper(['en-US']),
    });
    rerender({ shown: room({ stage: 'awaiting_host', run: 2, gameName: 'mmbaalh-13' }) });
    expect(result.current).toBe('Run 2 opened. The game name is mmbaalh-13.');
  });

  it('keeps the run that opened when the stage change that comes with it follows (RSC-14)', () => {
    // The run opens first, then the room says it is awaiting the host again: both sentences are read, not only the second.
    const { result, rerender } = renderHook(({ shown }) => useRoomAnnouncements(shown, 'b'), {
      initialProps: { shown: room({ stage: 'active' }) },
      wrapper: i18nWrapper(['en-US']),
    });
    rerender({ shown: room({ stage: 'active', run: 2, gameName: 'mmbaalh-13' }) });
    expect(result.current).toBe('Run 2 opened. The game name is mmbaalh-13.');
    rerender({ shown: room({ stage: 'awaiting_host', run: 2, gameName: 'mmbaalh-13' }) });
    expect(result.current).toBe('Run 2 opened. The game name is mmbaalh-13. The room is now Awaiting host.');
  });

  it('keeps both sentences when the stage change arrives before the run', () => {
    const { result, rerender } = renderHook(({ shown }) => useRoomAnnouncements(shown, 'b'), {
      initialProps: { shown: room({ stage: 'active' }) },
      wrapper: i18nWrapper(['en-US']),
    });
    rerender({ shown: room({ stage: 'awaiting_host' }) });
    expect(result.current).toBe('The room is now Awaiting host.');
    rerender({ shown: room({ stage: 'awaiting_host', run: 2, gameName: 'mmbaalh-13' }) });
    expect(result.current).toBe('The room is now Awaiting host. Run 2 opened. The game name is mmbaalh-13.');
  });

  it('does not repeat a sentence and starts again for the next run', () => {
    const { result, rerender } = renderHook(({ shown }) => useRoomAnnouncements(shown, 'b'), {
      initialProps: { shown: room({ stage: 'active' }) },
      wrapper: i18nWrapper(['en-US']),
    });
    rerender({ shown: room({ stage: 'awaiting_host', run: 2, gameName: 'mmbaalh-13' }) });
    expect(result.current).toBe('Run 2 opened. The game name is mmbaalh-13.');
    rerender({ shown: room({ stage: 'active', run: 2, gameName: 'mmbaalh-13' }) });
    expect(result.current).toBe('The room is now Active.');
    rerender({ shown: room({ stage: 'awaiting_host', run: 3, gameName: 'mmbaalh-14' }) });
    expect(result.current).toBe('Run 3 opened. The game name is mmbaalh-14.');
  });

  it('does not carry an old "awaiting the host" sentence into a later run', () => {
    const { result, rerender } = renderHook(({ shown }) => useRoomAnnouncements(shown, 'b'), {
      initialProps: { shown: room({ stage: 'formed' }) },
      wrapper: i18nWrapper(['en-US']),
    });
    rerender({ shown: room({ stage: 'awaiting_host' }) });
    rerender({ shown: room({ stage: 'created' }) });
    rerender({ shown: room({ stage: 'active' }) });
    rerender({ shown: room({ stage: 'active', run: 2, gameName: 'mmbaalh-13' }) });
    expect(result.current).toBe('Run 2 opened. The game name is mmbaalh-13.');
  });

  it('does not pair a stage change that has no run opening with it', () => {
    const { result, rerender } = renderHook(({ shown }) => useRoomAnnouncements(shown, 'b'), {
      initialProps: { shown: room({ stage: 'formed' }) },
      wrapper: i18nWrapper(['en-US']),
    });
    rerender({ shown: room({ stage: 'awaiting_host' }) });
    expect(result.current).toBe('The room is now Awaiting host.');
  });

  it('says a new host by class and level, without a name, in Portuguese too', () => {
    const { result, rerender } = renderHook(({ shown }) => useRoomAnnouncements(shown, 'c'), {
      initialProps: { shown: room() },
      wrapper: i18nWrapper(['pt-BR']),
    });
    rerender({ shown: room({ members: [{ ...BOB, role: 'host' }, CARA] }) });
    expect(result.current).toBe('A sala tem um novo anfitrião: Bárbaro, nível 84.');
  });

  it('starts again after the room goes away', () => {
    const { result, rerender } = renderHook(({ shown }) => useRoomAnnouncements(shown, 'b'), {
      initialProps: { shown: room() as RoomShown | null },
      wrapper: i18nWrapper(['en-US']),
    });
    rerender({ shown: null });
    rerender({ shown: room({ stage: 'created' }) });
    expect(result.current).toBe('');
  });
});

function FocusHarness({ screen: shown }: { screen: string }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useScreenFocus(shown, heading);
  return createElement('h2', { ref: heading, tabIndex: -1 }, shown);
}

describe('useScreenFocus (RSC-22)', () => {
  it('leaves the focus alone on the first render and moves it to the heading when the screen changes', () => {
    const { rerender } = render(createElement(FocusHarness, { screen: 'room' }));
    expect(document.activeElement).toBe(document.body);
    act(() => {
      rerender(createElement(FocusHarness, { screen: 'in-game' }));
    });
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'in-game' }));
  });

  it('does not move the focus again for the same screen', () => {
    const { rerender } = render(createElement(FocusHarness, { screen: 'room' }));
    rerender(createElement(FocusHarness, { screen: 'in-game' }));
    (document.activeElement as HTMLElement).blur();
    rerender(createElement(FocusHarness, { screen: 'in-game' }));
    expect(document.activeElement).toBe(document.body);
  });
});
