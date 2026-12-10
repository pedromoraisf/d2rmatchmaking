import { describe, expect, it } from 'vitest';
import type { ReadyCheckView, SiteStreamEvent } from '@d2rmm/contracts';
import type { RoomShown } from '../features/lobby-room/room-shown.ts';
import { applyStreamEvent, mergeRoomRead, shownRoom } from './site-state.ts';

const check: ReadyCheckView = {
  id: 'rc-1',
  mode: 'pvp',
  difficulty: 'hell',
  deadline: '2026-11-10T12:01:00.000Z',
  now: '2026-11-10T12:00:00.000Z',
  members: [
    { position: 1, class: 'sorceress', level: 91, accepted: false, you: true },
    { position: 2, class: 'barbarian', level: 84, accepted: false, you: false },
  ],
};

const started: SiteStreamEvent = { type: 'ready_check.started', data: check };

describe('applyStreamEvent: ready checks (RDY-01 … RDY-03)', () => {
  it('shows the check the stream opens', () => {
    const next = applyStreamEvent({ agent: null, room: null, readyCheck: null }, started);
    expect(next.readyCheck).toStrictEqual(check);
  });

  it('replaces the view with an acceptance of the same check', () => {
    const accepted: ReadyCheckView = {
      ...check,
      members: [
        { position: 1, class: 'sorceress', level: 91, accepted: true, you: true },
        { position: 2, class: 'barbarian', level: 84, accepted: false, you: false },
      ],
    };
    const next = applyStreamEvent(
      { agent: null, room: null, readyCheck: check },
      { type: 'ready_check.updated', data: accepted },
    );
    expect(next.readyCheck?.members[0]?.accepted).toBe(true);
  });

  it('ignores an update for a check the player is not showing', () => {
    const state = { agent: null, room: null, readyCheck: check };
    const next = applyStreamEvent(state, { type: 'ready_check.updated', data: { ...check, id: 'rc-other' } });
    expect(next).toBe(state);
  });

  it('clears the check when it resolves', () => {
    const next = applyStreamEvent(
      { agent: null, room: null, readyCheck: check },
      { type: 'ready_check.resolved', data: { id: 'rc-1', outcome: 'declined' } },
    );
    expect(next.readyCheck).toBeNull();
  });

  it('keeps the check when a different one resolves', () => {
    const state = { agent: null, room: null, readyCheck: check };
    const next = applyStreamEvent(state, {
      type: 'ready_check.resolved',
      data: { id: 'rc-other', outcome: 'accepted' },
    });
    expect(next).toBe(state);
  });
});

describe('applyStreamEvent: how a ready check ended (QMT-07)', () => {
  const youAccepted: ReadyCheckView = {
    ...check,
    members: [
      { position: 1, class: 'sorceress', level: 91, accepted: true, you: true },
      { position: 2, class: 'barbarian', level: 84, accepted: false, you: false },
    ],
  };

  it.each(['accepted', 'declined', 'timed-out'] as const)(
    'keeps the outcome %s with whether you had accepted',
    (outcome) => {
      const accepted = applyStreamEvent(
        { agent: null, room: null, readyCheck: youAccepted, readyOutcome: null },
        { type: 'ready_check.resolved', data: { id: 'rc-1', outcome } },
      );
      expect(accepted.readyOutcome).toStrictEqual({ id: 'rc-1', outcome, acceptedByYou: true });
      const waiting = applyStreamEvent(
        { agent: null, room: null, readyCheck: check, readyOutcome: null },
        { type: 'ready_check.resolved', data: { id: 'rc-1', outcome } },
      );
      expect(waiting.readyOutcome).toStrictEqual({ id: 'rc-1', outcome, acceptedByYou: false });
    },
  );

  it('forgets the last outcome when the next check opens', () => {
    const next = applyStreamEvent(
      {
        agent: null,
        room: null,
        readyCheck: null,
        readyOutcome: { id: 'rc-0', outcome: 'declined', acceptedByYou: false },
      },
      started,
    );
    expect(next.readyOutcome).toBeNull();
  });
});

describe('applyStreamEvent: why a ticket left (QUE-14, QMT-05)', () => {
  const waiting = {
    id: 'q-1',
    status: 'waiting' as const,
    mode: 'pvp' as const,
    options: {
      mode: 'pvp' as const,
      characterId: 'c-1',
      difficulty: 'hell' as const,
      region: 'americas' as const,
      format: 'duel' as const,
      rules: 'gm' as const,
    },
    joinedAt: '2026-11-10T12:00:00.000Z',
    band: null,
    poolSize: 1,
  };

  it.each(['agent-offline', 'agent-revoked', 'site-closed', 'left-by-player'] as const)(
    'keeps %s as the notice',
    (reason) => {
      const next = applyStreamEvent(
        { agent: null, room: null, queue: waiting, queueNotice: null },
        { type: 'queue.updated', data: { status: 'left', reason } },
      );
      expect(next.queue).toBeNull();
      expect(next.queueNotice).toBe(reason);
    },
  );

  it('shows no notice for a match, and clears the notice when a ticket waits again', () => {
    const matched = applyStreamEvent(
      { agent: null, room: null, queue: waiting, queueNotice: 'site-closed' },
      { type: 'queue.updated', data: { status: 'left', reason: 'matched' } },
    );
    expect(matched.queueNotice).toBeNull();
    const again = applyStreamEvent(
      { agent: null, room: null, queue: null, queueNotice: 'left-by-player' },
      { type: 'queue.updated', data: waiting },
    );
    expect(again.queueNotice).toBeNull();
  });
});

describe('applyStreamEvent: rooms (LBR-01, LBR-04, LBR-06, LBR-07)', () => {
  const host = { accountId: 'acc-1', characterId: null, joinOrder: 1, role: 'host' as const };
  const guest = { accountId: 'acc-2', characterId: null, joinOrder: 2, role: 'member' as const };
  const shown: RoomShown = {
    roomId: 'room-1',
    gameName: 'mmbaalh-12',
    stage: 'created' as const,
    run: 1,
    members: [
      {
        accountId: 'acc-1',
        joinOrder: 1,
        role: 'host' as const,
        confirmed: true,
        class: 'sorceress' as const,
        level: 91,
      },
      {
        accountId: 'acc-2',
        joinOrder: 2,
        role: 'member' as const,
        confirmed: false,
        class: 'barbarian' as const,
        level: 84,
      },
    ],
    runs: [{ run: 1, gameName: 'mmbaalh-12' }],
    activity: 'baal',
    difficulty: 'hell',
    expiresAt: null,
    serverNow: '2026-11-29T10:00:00.000Z',
    nextGameName: null,
    openedAt: '2026-11-29T10:00:00.000Z',
  };
  const state = { agent: null, room: shown, session: { accountId: 'acc-2' } };

  it('opens an assigned room Formed with its first run', () => {
    const empty: { agent: null; room: RoomShown | null } = { agent: null, room: null };
    const next = applyStreamEvent(empty, {
      type: 'room.assigned',
      data: { roomId: 'room-2', run: 1, expectedGameName: 'mmbaalh-13', members: [host] },
    });

    expect(next.room).toMatchObject({ roomId: 'room-2', stage: 'formed', run: 1, gameName: 'mmbaalh-13' });
    expect(next.room?.runs).toEqual([{ run: 1, gameName: 'mmbaalh-13' }]);
    // Events carry neither the expiry nor the activity: nothing counts down until the room is read (RSC-07).
    expect(next.room?.expiresAt).toBeNull();
    expect(next.room?.activity).toBeUndefined();
    expect(next.room?.difficulty).toBeUndefined();
  });

  it('keeps the class and level already read when an event lists the members', () => {
    const next = applyStreamEvent(state, {
      type: 'room.member_changed',
      data: {
        roomId: 'room-1',
        change: 'confirmed',
        accountId: 'acc-2',
        members: [host, { ...guest, confirmed: true }],
      },
    });

    expect(next.room?.members.map((member) => [member.class, member.level, member.confirmed])).toEqual([
      ['sorceress', 91, false],
      ['barbarian', 84, true],
    ]);
  });

  it('marks a member elsewhere on the event and confirms them again on the return (ARL-10, ARL-11)', () => {
    const away = applyStreamEvent<{ agent: null; room: RoomShown | null }>(state, {
      type: 'room.member_changed',
      data: {
        roomId: 'room-1',
        change: 'elsewhere',
        accountId: 'acc-1',
        members: [{ ...host, confirmed: true, elsewhere: true }, guest],
      },
    });
    expect(away.room?.members.map((member) => [member.confirmed, member.elsewhere])).toEqual([
      [true, true],
      [false, false],
    ]);
    expect(away.room?.stage).toBe(state.room?.stage);

    const back = applyStreamEvent(away, {
      type: 'room.member_changed',
      data: {
        roomId: 'room-1',
        change: 'returned',
        accountId: 'acc-1',
        members: [{ ...host, confirmed: true }, guest],
      },
    });
    expect(back.room?.members.map((member) => [member.confirmed, member.elsewhere])).toEqual([
      [true, false],
      [false, false],
    ]);
  });

  it('marks a member game closed on the event and lifts it on the return (GCM-01, GCM-02, GCM-03)', () => {
    const closed = applyStreamEvent<{ agent: null; room: RoomShown | null }>(state, {
      type: 'room.member_changed',
      data: {
        roomId: 'room-1',
        change: 'game_closed',
        accountId: 'acc-1',
        members: [{ ...host, confirmed: true, gameClosed: true }, guest],
      },
    });
    expect(closed.room?.members.map((member) => [member.confirmed, member.gameClosed])).toEqual([
      [true, true],
      [false, false],
    ]);
    expect(closed.room?.stage).toBe(state.room?.stage);

    const back = applyStreamEvent(closed, {
      type: 'room.member_changed',
      data: {
        roomId: 'room-1',
        change: 'returned',
        accountId: 'acc-1',
        members: [{ ...host, confirmed: true }, guest],
      },
    });
    expect(back.room?.members.map((member) => member.gameClosed)).toEqual([false, false]);
  });

  it('adds the next run once, with nobody confirmed', () => {
    const opened: SiteStreamEvent = {
      type: 'room.run_opened',
      data: { roomId: 'room-1', run: 2, expectedGameName: 'mmbaalh-13', members: [host, guest] },
    };

    const once = applyStreamEvent(state, opened);
    const twice = applyStreamEvent(once, opened);

    expect(twice.room?.runs.map((run) => run.run)).toEqual([1, 2]);
    expect(twice.room).toMatchObject({ run: 2, gameName: 'mmbaalh-13' });
    expect(twice.room?.members.every((member) => !member.confirmed)).toBe(true);
  });

  it('keeps the members and their marks when a stage change lists none (stream-budget SBG-02)', () => {
    const confirmed = applyStreamEvent(state, {
      type: 'room.member_changed',
      data: {
        roomId: 'room-1',
        change: 'confirmed',
        accountId: 'acc-2',
        members: [host, { ...guest, confirmed: true }],
      },
    });

    const next = applyStreamEvent(confirmed, {
      type: 'room.stage_changed',
      data: { roomId: 'room-1', stage: 'active', members: [] },
    });

    expect(next.room?.stage).toBe('active');
    expect(next.room?.members.map((member) => [member.accountId, member.confirmed])).toEqual([
      [host.accountId, false],
      [guest.accountId, true],
    ]);
    expect(next.room?.members.map((member) => [member.class, member.level])).toEqual([
      ['sorceress', 91],
      ['barbarian', 84],
    ]);
  });

  it('takes the marks from a stage change that lists the members', () => {
    const next = applyStreamEvent(state, {
      type: 'room.stage_changed',
      data: { roomId: 'room-1', stage: 'created', members: [{ ...host, confirmed: true }, guest] },
    });

    expect(next.room?.stage).toBe('created');
    expect(next.room?.members.map((member) => member.confirmed)).toEqual([true, false]);
  });

  it('ignores room events of another room', () => {
    const other = applyStreamEvent(state, {
      type: 'room.stage_changed',
      data: { roomId: 'room-9', stage: 'active', members: [host] },
    });

    expect(other).toBe(state);
  });

  it('clears the room only when the departure is the signed-in player', () => {
    const someoneElse = applyStreamEvent(state, {
      type: 'room.member_changed',
      data: { roomId: 'room-1', change: 'left', accountId: 'acc-1', members: [{ ...guest, role: 'host' }] },
    });
    const me = applyStreamEvent(state, {
      type: 'room.member_changed',
      data: { roomId: 'room-1', change: 'left', accountId: 'acc-2', members: [host] },
    });

    expect(someoneElse.room?.members.map((member) => member.role)).toEqual(['host']);
    expect(me.room).toBeNull();
  });
});

describe('shownRoom and mergeRoomRead (RSC-07, RSC-24)', () => {
  const view = {
    roomId: 'room-1',
    mode: 'leveling' as const,
    activity: 'baal',
    difficulty: 'hell' as const,
    stage: 'awaiting_host' as const,
    run: 1,
    expectedGameName: 'mmbaalh-12',
    password: '' as const,
    you: 'acc-1',
    members: [
      {
        accountId: 'acc-1',
        characterId: null,
        joinOrder: 1,
        role: 'host' as const,
        class: 'sorceress' as const,
        level: 90,
      },
    ],
    runs: [{ run: 1, gameName: 'mmbaalh-12', openedAt: '2026-11-29T10:00:00.000Z' }],
    nextGameName: 'mmbaalh-13',
    openedAt: '2026-11-29T10:00:00.000Z',
    expiresAt: '2026-11-29T10:03:00.000Z',
    serverNow: '2026-11-29T10:00:00.000Z',
  };

  it('carries the reserved next name and the times of the room and of each run (RSC-13, RSC-15)', () => {
    expect(shownRoom(view)).toMatchObject({
      nextGameName: 'mmbaalh-13',
      openedAt: '2026-11-29T10:00:00.000Z',
      runs: [{ run: 1, gameName: 'mmbaalh-12', openedAt: '2026-11-29T10:00:00.000Z' }],
    });
    expect(shownRoom({ ...view, nextGameName: null }).nextGameName).toBeNull();
  });

  it('carries the activity, difficulty, expiry and the server time of the read', () => {
    expect(shownRoom(view)).toMatchObject({
      activity: 'baal',
      difficulty: 'hell',
      expiresAt: '2026-11-29T10:03:00.000Z',
      serverNow: '2026-11-29T10:00:00.000Z',
    });
  });

  const events: RoomShown = {
    ...shownRoom(view),
    members: [{ accountId: 'acc-1', joinOrder: 1, role: 'host', confirmed: true, class: null, level: null }],
    expiresAt: null,
    serverNow: '1970-01-01T00:00:00.000Z',
    activity: undefined,
    difficulty: undefined,
  };

  it('takes the read into a room at the same stage and run, keeping the confirmations the events set', () => {
    const merged = mergeRoomRead(events, shownRoom(view));
    expect(merged).toMatchObject({ activity: 'baal', expiresAt: '2026-11-29T10:03:00.000Z' });
    expect(merged.members.map((m) => [m.class, m.level, m.confirmed])).toEqual([['sorceress', 90, true]]);
  });

  it('takes only the marks, the activity and the difficulty from a read of another stage or run', () => {
    const ahead = { ...events, stage: 'created' as const };
    const merged = mergeRoomRead(ahead, shownRoom(view));
    expect(merged).toMatchObject({ stage: 'created', expiresAt: null, activity: 'baal', difficulty: 'hell' });
    expect(merged.serverNow).toBe(events.serverNow);
    expect(merged.members.map((m) => [m.class, m.level, m.confirmed])).toEqual([['sorceress', 90, true]]);
    expect(mergeRoomRead({ ...events, run: 2 }, shownRoom(view))).toMatchObject({ run: 2, expiresAt: null });
  });

  it('leaves the room alone when the read is of another room', () => {
    const other = { ...events, roomId: 'room-9' };
    expect(mergeRoomRead(other, shownRoom(view))).toEqual(other);
  });
});

describe('applyStreamEvent: the room list (room-list, read by room-list-screen)', () => {
  it('changes nothing for the list events until the list screen reads them', () => {
    const state = { room: null, readyCheck: null } as unknown as Parameters<typeof applyStreamEvent>[0];
    const snapshot: SiteStreamEvent = {
      type: 'rooms.snapshot',
      data: { region: 'americas', seq: 0, rooms: [] },
    };
    const changed: SiteStreamEvent = {
      type: 'rooms.changed',
      data: { seq: 1, added: [], changed: [], removed: [] },
    };

    expect(applyStreamEvent(state, snapshot)).toBe(state);
    expect(applyStreamEvent(state, changed)).toBe(state);
  });
});
