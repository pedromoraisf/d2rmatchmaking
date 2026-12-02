import { describe, expect, it } from 'vitest';
import {
  FakeClock,
  FakeScheduler,
  type MatchFormedPayload,
  type RoomListingChangedPayload,
} from '../../../shared-kernel/index.ts';
import { LobbyRoom } from '../domain/lobby-room.ts';
import { listingOf, type RoomListing } from '../domain/room-listing.ts';
import { createListingProjector, LISTING_WINDOW_MS } from './listing-projector.ts';
import type { RoomListMetrics } from './ports.ts';

const START = new Date('2026-11-28T12:00:00.000Z');

function members(count: number): MatchFormedPayload['members'] {
  return Array.from({ length: count }, (_, index) => ({
    accountId: `account-${index + 1}`,
    characterId: null,
    joinOrder: index + 1,
    role: index === 0 ? ('host' as const) : ('member' as const),
  }));
}

function open(id: string, overrides: Partial<MatchFormedPayload> = {}): LobbyRoom {
  const opened = LobbyRoom.fromMatch(
    {
      matchId: `match-${id}`,
      mode: 'leveling',
      activity: 'baal',
      difficulty: 'hell',
      region: 'americas',
      ladder: 'sc-ladder',
      era: 'lod',
      members: members(8),
      ...overrides,
    },
    12,
    { next: () => id },
    START,
  );
  if (!opened.ok) {
    throw new Error('expected the room to open');
  }
  return opened.value.room;
}

function without(room: LobbyRoom, accountId: string): LobbyRoom {
  const left = room.leave(accountId);
  if (!left.ok) {
    throw new Error('expected the member to leave');
  }
  return left.value.room;
}

async function setup(
  initial: LobbyRoom[] = [],
  options: {
    failReads?: { count: number };
    failPublish?: { count: number; region?: 'americas' | 'europe' | 'asia' };
    /** Holds every read of a room until the test opens the gate (a read of the database that is still running). */
    gate?: { promise: Promise<void> };
    /** Makes the first `count` reads of a region's list fail (the read at start, or a later one). */
    failList?: { count: number };
    /** The reader answers with the listings of the rooms the test started with, never with what the store holds now (a stale list). */
    staleList?: boolean;
  } = {},
) {
  const clock = new FakeClock(START);
  const scheduler = new FakeScheduler(clock);
  const store = new Map<string, LobbyRoom>(initial.map((room) => [room.id, room]));
  const published: RoomListingChangedPayload[] = [];
  const changes: [string, number][] = [];
  const errors: unknown[] = [];
  const reads: string[] = [];
  let listCalls = 0;
  const initialListings = initial.flatMap((room) => {
    const listing = listingOf(room);
    return listing === null ? [] : [listing];
  });
  const metrics: RoomListMetrics = { changes: (kind, count) => changes.push([kind, count]) };
  const projector = createListingProjector({
    rooms: {
      findById: async (id) => {
        reads.push(id);
        await options.gate?.promise;
        if (options.failReads !== undefined && options.failReads.count > 0) {
          options.failReads.count -= 1;
          return Promise.reject(new Error('database down'));
        }
        return Promise.resolve(store.get(id) ?? null);
      },
    },
    reader: {
      listLive: (region) => {
        listCalls += 1;
        if (options.failList !== undefined && options.failList.count > 0) {
          options.failList.count -= 1;
          return Promise.reject(new Error('database down'));
        }
        if (options.staleList === true) {
          return Promise.resolve(initialListings.filter((listing) => listing.region === region));
        }
        return Promise.resolve(
          [...store.values()].flatMap((room) => {
            const listing = listingOf(room);
            return listing !== null && listing.region === region ? [listing] : [];
          }),
        );
      },
    },
    publish: (event) => {
      const failing = options.failPublish;
      if (
        failing !== undefined &&
        failing.count > 0 &&
        (failing.region === undefined || failing.region === event.payload.region)
      ) {
        failing.count -= 1;
        return Promise.reject(new Error('the bus is down'));
      }
      published.push(event.payload);
      return Promise.resolve();
    },
    clock,
    scheduler,
    metrics,
    onError: (error) => errors.push(error),
  });
  const advance = async (ms: number) => {
    clock.advance(ms);
    await projector.settled();
  };
  // The projector reads the rooms listed at start before anything else; the test adds its rooms after that.
  await projector.settled();
  return { projector, store, published, changes, errors, advance, clock, reads, listCalls: () => listCalls };
}

describe('the window (RLS-12, D-10)', () => {
  it('waits the whole window and then sends one event', async () => {
    const { projector, store, published, advance } = await setup();
    const room = without(open('room-1'), 'account-8');
    store.set(room.id, room);

    projector.markDirty(room.id);
    await advance(LISTING_WINDOW_MS - 1);
    expect(published).toEqual([]);
    await advance(1);

    expect(published).toHaveLength(1);
    expect(published[0]?.added.map((row) => row.id)).toEqual(['room-1']);
  });

  it('sends one event for every change inside the window, a room once with its last state', async () => {
    const { projector, store, published, advance } = await setup();
    const first = without(open('room-1'), 'account-8');
    const second = without(open('room-2'), 'account-8');
    store.set(first.id, first);
    store.set(second.id, second);
    projector.markDirty('room-1');
    projector.markDirty('room-2');
    await advance(LISTING_WINDOW_MS);
    published.length = 0;

    store.set('room-1', without(first, 'account-7'));
    projector.markDirty('room-1');
    store.set('room-2', without(second, 'account-7'));
    projector.markDirty('room-2');
    store.set('room-1', without(without(first, 'account-7'), 'account-6'));
    projector.markDirty('room-1');
    await advance(LISTING_WINDOW_MS);

    expect(published).toHaveLength(1);
    expect(published[0]?.changed).toEqual([
      { id: 'room-1', members: 5, stage: 'formed' },
      { id: 'room-2', members: 6, stage: 'formed' },
    ]);
    expect(published[0]?.added).toEqual([]);
  });

  it('sends nothing when a room changed and came back inside the window', async () => {
    const { projector, store, published, advance } = await setup();
    const room = without(open('room-1'), 'account-8');
    store.set(room.id, room);
    projector.markDirty(room.id);
    await advance(LISTING_WINDOW_MS);
    published.length = 0;

    store.set(room.id, without(room, 'account-7'));
    projector.markDirty(room.id);
    store.set(room.id, room);
    projector.markDirty(room.id);
    await advance(LISTING_WINDOW_MS);

    expect(published).toEqual([]);
  });

  it('sends nothing for a room that entered and left inside the window', async () => {
    const { projector, store, published, advance } = await setup();
    const room = without(open('room-1'), 'account-8');
    store.set(room.id, room);
    projector.markDirty(room.id);
    store.delete(room.id);
    await advance(LISTING_WINDOW_MS);

    expect(published).toEqual([]);
  });

  it('opens a new window for a change after the first has left', async () => {
    const { projector, store, published, advance } = await setup();
    const room = without(open('room-1'), 'account-8');
    store.set(room.id, room);
    projector.markDirty(room.id);
    await advance(LISTING_WINDOW_MS);
    store.set(room.id, without(room, 'account-7'));
    projector.markDirty(room.id);
    await advance(LISTING_WINDOW_MS);

    expect(published.map((event) => event.seq)).toEqual([1, 2]);
  });
});

describe('what an event carries (RLS-13)', () => {
  it('adds a room whole, then changes it by count and stage, then removes it with its reason', async () => {
    const { projector, store, published, advance } = await setup();
    const room = without(open('room-1'), 'account-8');
    store.set(room.id, room);
    projector.markDirty(room.id);
    await advance(LISTING_WINDOW_MS);
    expect(published[0]?.added[0]).toEqual({
      id: 'room-1',
      origin: 'platform',
      gameName: 'mmbaalh-12',
      activity: 'baal',
      difficulty: 'hell',
      ladder: 'ladder',
      core: 'softcore',
      era: 'lod',
      stage: 'formed',
      members: 7,
      capacity: 8,
      tags: [],
    });

    const observed = room.markAssignmentDelivered('account-1', START)?.room ?? room;
    store.set(room.id, observed);
    projector.markDirty(room.id);
    await advance(LISTING_WINDOW_MS);
    expect(published[1]).toMatchObject({
      added: [],
      changed: [{ id: 'room-1', members: 7, stage: 'awaiting_host' }],
      removed: [],
    });

    store.set(room.id, open('room-1'));
    projector.markDirty(room.id);
    await advance(LISTING_WINDOW_MS);
    expect(published[2]).toMatchObject({
      added: [],
      changed: [],
      removed: [{ id: 'room-1', reason: 'full' }],
    });
  });

  it.each([
    ['close', 'closed'],
    ['expire', 'expired'],
  ] as const)('removes a room that ends, as %s', async (how, reason) => {
    const { projector, store, published, advance } = await setup();
    const room = without(open('room-1'), 'account-8');
    store.set(room.id, room);
    projector.markDirty(room.id);
    await advance(LISTING_WINDOW_MS);

    const ended =
      how === 'close'
        ? room.close('account-1')
        : room.expireIfDue(new Date(START.getTime() + 10 * 60 * 1000));
    const next = ended === null ? null : 'ok' in ended ? (ended.ok ? ended.value.room : null) : ended.room;
    if (next === null) {
      throw new Error('expected the room to end');
    }
    store.set(room.id, next);
    projector.markDirty(room.id);
    await advance(LISTING_WINDOW_MS);

    expect(published[1]?.removed).toEqual([{ id: 'room-1', reason }]);
  });

  it('replaces the whole row when something besides the count and stage changed (a new run name)', async () => {
    const { projector, store, published, advance } = await setup();
    const room = without(open('room-1'), 'account-8');
    store.set(room.id, room);
    projector.markDirty(room.id);
    await advance(LISTING_WINDOW_MS);
    const renamed = Object.assign(Object.create(Object.getPrototypeOf(room) as object) as LobbyRoom, room, {
      gameName: { value: 'mmbaalh-13', number: 13 },
    });
    store.set(room.id, renamed);
    projector.markDirty(room.id);
    await advance(LISTING_WINDOW_MS);

    expect(published[1]?.added.map((row) => row.gameName)).toEqual(['mmbaalh-13']);
    expect(published[1]?.changed).toEqual([]);
  });

  it('never sends a room with no listing facts or one that is full from the start', async () => {
    const { projector, store, published, advance } = await setup();
    store.set('test-match', open('test-match', { members: members(1) }));
    store.set('full', open('full'));
    projector.markDirty('test-match');
    projector.markDirty('full');
    await advance(LISTING_WINDOW_MS);

    expect(published).toEqual([]);
  });
});

describe('seq and regions (RLS-14, RLS-15)', () => {
  it('rises by one for each event of a region, and each region counts alone', async () => {
    const { projector, store, published, advance } = await setup();
    const americas = without(open('room-a'), 'account-8');
    const europe = without(open('room-e', { region: 'europe' }), 'account-8');
    store.set(americas.id, americas);
    store.set(europe.id, europe);
    projector.markDirty('room-a');
    projector.markDirty('room-e');
    await advance(LISTING_WINDOW_MS);
    store.set('room-a', without(americas, 'account-7'));
    projector.markDirty('room-a');
    await advance(LISTING_WINDOW_MS);

    expect(published.map((event) => [event.region, event.seq])).toEqual([
      ['americas', 1],
      ['europe', 1],
      ['americas', 2],
    ]);
  });

  it('a snapshot carries the seq of the last event its rows include', async () => {
    const { projector, store, advance } = await setup();
    const room = without(open('room-1'), 'account-8');
    store.set(room.id, room);
    projector.markDirty(room.id);
    await advance(LISTING_WINDOW_MS);

    const snapshot = await projector.snapshot('americas');

    expect(snapshot.seq).toBe(1);
    expect(snapshot.rooms.map((row) => [row.id, row.members])).toEqual([['room-1', 7]]);
    expect((await projector.snapshot('europe')).seq).toBe(0);
  });

  it('a snapshot sends what is waiting first, so its seq includes it', async () => {
    const { projector, store, published } = await setup();
    const room = without(open('room-1'), 'account-8');
    store.set(room.id, room);
    projector.markDirty(room.id);

    const snapshot = await projector.snapshot('americas');

    expect(published.map((event) => event.seq)).toEqual([1]);
    expect(snapshot.seq).toBe(1);
    expect(snapshot.rooms.map((row) => row.id)).toEqual(['room-1']);
  });

  it('tells a room that was already listed when the process started that it left', async () => {
    const room = without(open('room-1'), 'account-8');
    const { projector, store, published, advance } = await setup([room]);

    store.delete(room.id);
    projector.markDirty(room.id);
    await advance(LISTING_WINDOW_MS);

    expect(published[0]?.removed).toEqual([{ id: 'room-1', reason: 'closed' }]);
  });
});

describe('the counter and a failure (RLS-16)', () => {
  it('counts the rooms sent of each kind', async () => {
    const { projector, store, changes, advance } = await setup();
    const room = without(open('room-1'), 'account-8');
    store.set(room.id, room);
    projector.markDirty(room.id);
    await advance(LISTING_WINDOW_MS);

    expect(changes).toEqual([
      ['added', 1],
      ['changed', 0],
      ['removed', 0],
    ]);
  });

  it('reports a failed window and sends the room in the next one', async () => {
    const { projector, store, published, errors, advance } = await setup([], { failReads: { count: 1 } });
    const room = without(open('room-1'), 'account-8');
    store.set(room.id, room);
    projector.markDirty(room.id);

    await advance(LISTING_WINDOW_MS);
    expect(errors).toHaveLength(1);
    expect(published).toEqual([]);

    await advance(LISTING_WINDOW_MS);
    expect(published[0]?.added.map((row) => row.id)).toEqual(['room-1']);
  });
});

describe('a window that fails loses nothing (architecture review of #225)', () => {
  it('(a) a room that cannot be read is sent in the next window', async () => {
    const { projector, store, published, errors, advance } = await setup([], { failReads: { count: 1 } });
    const room = without(open('room-1'), 'account-8');
    store.set(room.id, room);
    projector.markDirty(room.id);
    await advance(LISTING_WINDOW_MS);
    expect(errors).toHaveLength(1);

    // The room was listed and then changes: the retry must still say what the watchers do not hold.
    await advance(LISTING_WINDOW_MS);
    store.set(room.id, without(room, 'account-7'));
    projector.markDirty(room.id);
    await advance(LISTING_WINDOW_MS);

    expect(published.map((event) => [event.seq, event.added.length, event.changed.length])).toEqual([
      [1, 1, 0],
      [2, 0, 1],
    ]);
  });

  it('(a) a read that fails half way through the window sends the rooms read before it', async () => {
    const { projector, store, published, advance } = await setup([], { failReads: { count: 0 } });
    const first = without(open('room-1'), 'account-8');
    const second = without(open('room-2'), 'account-8');
    store.set(first.id, first);
    store.set(second.id, second);
    projector.markDirty('room-1');
    projector.markDirty('room-2');
    // The second read fails once; the first room was already compared.
    let reads = 0;
    const original = store.get.bind(store);
    store.get = (id: string) => {
      reads += 1;
      if (reads === 2) {
        throw new Error('database down');
      }
      return original(id);
    };
    await advance(LISTING_WINDOW_MS);
    await advance(LISTING_WINDOW_MS);

    expect(published).toHaveLength(1);
    expect(published[0]?.added.map((row) => row.id).sort()).toEqual(['room-1', 'room-2']);
  });

  it('(b) a publish that fails is sent again with the same seq, no gap and no duplicate', async () => {
    const { projector, store, published, errors, advance } = await setup([], { failPublish: { count: 1 } });
    const room = without(open('room-1'), 'account-8');
    store.set(room.id, room);
    projector.markDirty(room.id);

    await advance(LISTING_WINDOW_MS);
    expect(errors).toHaveLength(1);
    expect(published).toEqual([]);
    await advance(LISTING_WINDOW_MS);

    expect(published.map((event) => event.seq)).toEqual([1]);
    expect(published[0]?.added.map((row) => row.id)).toEqual(['room-1']);
  });

  it('(c) two regions, the second publish fails: the first is not sent twice and the second arrives next window', async () => {
    const { projector, store, published, errors, advance } = await setup([], {
      failPublish: { count: 1, region: 'europe' },
    });
    const americas = without(open('room-a'), 'account-8');
    const europe = without(open('room-e', { region: 'europe' }), 'account-8');
    store.set(americas.id, americas);
    store.set(europe.id, europe);
    projector.markDirty('room-a');
    projector.markDirty('room-e');

    await advance(LISTING_WINDOW_MS);
    expect(errors).toHaveLength(1);
    expect(published.map((event) => event.region)).toEqual(['americas']);
    await advance(LISTING_WINDOW_MS);

    expect(published.map((event) => [event.region, event.seq])).toEqual([
      ['americas', 1],
      ['europe', 1],
    ]);
  });
});

describe('rooms opened from the list (open-rooms OPR-05, OPR-12)', () => {
  function opened(id: string, activity: 'baal' | 'duel1v1' = 'baal'): LobbyRoom {
    const result = LobbyRoom.open(
      {
        hostAccountId: 'account-1',
        hostCharacterId: 'character-1',
        activity,
        difficulty: 'hell',
        tags: ['teleporter', 'chill'],
        region: 'americas',
        ladder: 'sc-ladder',
        era: 'lod',
      },
      12,
      { next: () => id },
      START,
    );
    if (!result.ok) {
      throw new Error('expected the room to open');
    }
    return result.value.room;
  }

  function joined(room: LobbyRoom, accountId: string): LobbyRoom {
    const result = room.join(accountId, `${accountId}-character`);
    if (!result.ok) {
      throw new Error('expected the join');
    }
    return result.value.room;
  }

  it('lists a new room whole, with its tags, and counts a join as a change', async () => {
    const { projector, store, published, advance } = await setup();
    const room = opened('room-1');
    store.set(room.id, room);
    projector.markDirty(room.id);
    await advance(LISTING_WINDOW_MS);
    expect(published[0]?.added).toEqual([
      expect.objectContaining({
        id: 'room-1',
        members: 1,
        capacity: 8,
        stage: 'formed',
        tags: ['teleporter', 'chill'],
      }),
    ]);

    store.set(room.id, joined(room, 'account-2'));
    projector.markDirty(room.id);
    await advance(LISTING_WINDOW_MS);
    expect(published[1]).toMatchObject({
      added: [],
      changed: [{ id: 'room-1', members: 2, stage: 'formed' }],
      removed: [],
    });
  });

  it('takes a duel off the list when its last slot is taken and puts it back, whole, when the slot reopens', async () => {
    const { projector, store, published, advance } = await setup();
    const room = opened('room-1', 'duel1v1');
    store.set(room.id, room);
    projector.markDirty(room.id);
    await advance(LISTING_WINDOW_MS);

    const full = joined(room, 'account-2');
    store.set(room.id, full);
    projector.markDirty(room.id);
    await advance(LISTING_WINDOW_MS);
    expect(published[1]).toMatchObject({
      added: [],
      changed: [],
      removed: [{ id: 'room-1', reason: 'full' }],
    });

    store.set(room.id, without(full, 'account-2'));
    projector.markDirty(room.id);
    await advance(LISTING_WINDOW_MS);
    expect(published[2]?.added).toEqual([
      expect.objectContaining({ id: 'room-1', members: 1, capacity: 2, tags: ['teleporter', 'chill'] }),
    ]);
    expect(published[2]?.removed).toEqual([]);
  });

  it('sends nothing for a slot taken and freed inside one window', async () => {
    const { projector, store, published, advance } = await setup();
    const room = opened('room-1', 'duel1v1');
    store.set(room.id, room);
    projector.markDirty(room.id);
    await advance(LISTING_WINDOW_MS);

    const full = joined(room, 'account-2');
    store.set(room.id, full);
    projector.markDirty(room.id);
    store.set(room.id, without(full, 'account-2'));
    projector.markDirty(room.id);
    await advance(LISTING_WINDOW_MS);

    expect(published).toHaveLength(1);
  });

  it('counts a host who leaves as a change of the count only, the role being no part of a row', async () => {
    const { projector, store, published, advance } = await setup();
    const room = joined(opened('room-1'), 'account-2');
    store.set(room.id, room);
    projector.markDirty(room.id);
    await advance(LISTING_WINDOW_MS);

    store.set(room.id, without(room, 'account-1'));
    projector.markDirty(room.id);
    await advance(LISTING_WINDOW_MS);

    expect(published[1]).toMatchObject({ added: [], changed: [{ id: 'room-1', members: 1 }], removed: [] });
  });
});

describe('the acceptance reset stops the projector before it truncates (40P01)', () => {
  const gateOf = (): { promise: Promise<void>; open: () => void } => {
    let open = (): void => undefined;
    const promise = new Promise<void>((resolve) => {
      open = resolve;
    });
    return { promise, open };
  };

  it('pause cancels the window that waits: nothing is read or sent while paused, and resume sends it', async () => {
    const { projector, store, published, advance } = await setup();
    const room = without(open('room-1'), 'account-8');
    store.set(room.id, room);
    projector.markDirty(room.id);

    await projector.pause();
    await advance(LISTING_WINDOW_MS * 3);
    expect(published).toEqual([]);

    // A change that comes while paused (the relay's sweep at the end of reset) waits for resume.
    projector.markDirty(room.id);
    await advance(LISTING_WINDOW_MS * 3);
    expect(published).toEqual([]);

    projector.resume();
    await advance(LISTING_WINDOW_MS);
    expect(published).toHaveLength(1);
    expect(published[0]?.added.map((row) => row.id)).toEqual(['room-1']);
  });

  it('pause waits for a window that is reading the database and resolves only when it has ended', async () => {
    const gate = gateOf();
    const { projector, store, published, clock } = await setup([], { gate });
    const room = without(open('room-1'), 'account-8');
    store.set(room.id, room);
    projector.markDirty(room.id);
    clock.advance(LISTING_WINDOW_MS);

    let paused = false;
    const pausing = projector.pause().then(() => {
      paused = true;
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(paused, 'the read is still running').toBe(false);

    gate.open();
    await pausing;
    expect(paused).toBe(true);
    expect(published, 'the window that was reading finished before pause returned').toHaveLength(1);
  });

  it('a snapshot asked while paused waits for resume, so no read of the list runs during the truncate', async () => {
    const { projector, store } = await setup();
    const room = without(open('room-1'), 'account-8');
    store.set(room.id, room);
    await projector.pause();
    let answered = false;
    const snapshot = projector.snapshot('americas').then((value) => {
      answered = true;
      return value;
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(answered).toBe(false);

    projector.resume();
    expect((await snapshot).rooms.map((listing) => listing.id)).toEqual(['room-1']);
  });
});

describe('what the projector keeps between windows (survivors of the nightly mutation run)', () => {
  /** A copy of the room with some of its fields replaced (a room whose facts changed). */
  function altered(room: LobbyRoom, patch: Record<string, unknown>): LobbyRoom {
    return Object.assign(Object.create(Object.getPrototypeOf(room) as object) as LobbyRoom, room, patch);
  }

  it('learns the rooms already listed once: a snapshot does not forget what the watchers were sent since', async () => {
    const room = without(open('room-1'), 'account-8');
    const { projector, store, published, advance } = await setup([room], { staleList: true });
    store.set('room-1', without(room, 'account-7'));
    projector.markDirty('room-1');
    await advance(LISTING_WINDOW_MS);
    expect(published).toHaveLength(1);
    expect(published[0]?.changed).toEqual([{ id: 'room-1', members: 6, stage: 'formed' }]);

    await projector.snapshot('americas');
    projector.markDirty('room-1');
    await advance(LISTING_WINDOW_MS);

    expect(published, 'the room has not changed since it was sent').toHaveLength(1);
  });

  it('does not take as already listed a room of the window it is told about when it learns the list late', async () => {
    const failList = { count: 1 };
    const { projector, store, published, errors, advance } = await setup([], { failList });
    expect(errors, 'the read at start failed').toHaveLength(1);
    const room = without(open('room-1'), 'account-8');
    store.set(room.id, room);

    projector.markDirty(room.id);
    await advance(LISTING_WINDOW_MS);

    expect(published).toHaveLength(1);
    expect(published[0]?.added.map((row) => row.id)).toEqual(['room-1']);
  });

  it('a snapshot with nothing waiting does not read the rooms or learn the list for a window', async () => {
    const failList = { count: 2 };
    const { projector, errors } = await setup([], { failList });
    expect(errors).toHaveLength(1);

    await expect(projector.snapshot('americas')).rejects.toThrow('database down');

    expect(errors, 'the failed read reaches the caller of the snapshot, not the window').toHaveLength(1);
  });

  it('reads a room once for the window it was marked in and not again in the next', async () => {
    const { projector, store, reads, advance } = await setup();
    store.set('room-1', without(open('room-1'), 'account-8'));
    store.set('room-2', without(open('room-2'), 'account-8'));
    projector.markDirty('room-1');
    await advance(LISTING_WINDOW_MS);
    projector.markDirty('room-2');
    await advance(LISTING_WINDOW_MS);

    expect(reads).toEqual(['room-1', 'room-2']);
  });

  it('a snapshot after a window does not read its rooms again', async () => {
    const { projector, store, reads, advance } = await setup();
    store.set('room-1', without(open('room-1'), 'account-8'));
    projector.markDirty('room-1');
    await advance(LISTING_WINDOW_MS);
    await projector.snapshot('americas');

    expect(reads).toEqual(['room-1']);
  });

  it('a room that left is told as left again when the bus failed the first time', async () => {
    const room = without(open('room-1'), 'account-8');
    const failPublish = { count: 1 };
    const { projector, store, published, errors, advance } = await setup([room], { failPublish });
    store.delete('room-1');
    projector.markDirty('room-1');
    await advance(LISTING_WINDOW_MS);
    expect(errors).toHaveLength(1);
    expect(published).toEqual([]);

    await advance(LISTING_WINDOW_MS);

    expect(published).toHaveLength(1);
    expect(published[0]?.removed).toEqual([{ id: 'room-1', reason: 'closed' }]);
  });

  it('a room that did not change in a region that was not sent is not looked at again', async () => {
    const first = without(open('room-1', { region: 'americas' }), 'account-8');
    const quiet = without(open('room-2', { region: 'europe' }), 'account-8');
    const failPublish = { count: 1, region: 'americas' as const };
    const { projector, store, reads, advance } = await setup([first, quiet], { failPublish });
    store.set('room-1', without(first, 'account-7'));
    projector.markDirty('room-1');
    projector.markDirty('room-2');
    await advance(LISTING_WINDOW_MS);
    await advance(LISTING_WINDOW_MS);

    expect(reads).toEqual(['room-1', 'room-2', 'room-1']);
  });

  it('the regions already sent are not looked at again when a later one fails', async () => {
    const failPublish = { count: 1, region: 'europe' as const };
    const { projector, store, published, reads, advance } = await setup([], { failPublish });
    store.set('room-1', without(open('room-1', { region: 'americas' }), 'account-8'));
    store.set('room-2', without(open('room-2', { region: 'europe' }), 'account-8'));
    projector.markDirty('room-1');
    projector.markDirty('room-2');
    await advance(LISTING_WINDOW_MS);
    await advance(LISTING_WINDOW_MS);

    expect(reads).toEqual(['room-1', 'room-2', 'room-2']);
    expect(published.map((event) => event.region)).toEqual(['americas', 'europe']);
  });

  it('sends a window that adds one room and removes another, and one that adds one and changes another', async () => {
    const leaving = without(open('room-1'), 'account-8');
    const changing = without(open('room-2'), 'account-8');
    const { projector, store, published, advance } = await setup([leaving, changing]);
    store.delete('room-1');
    store.set('room-3', without(open('room-3'), 'account-8'));
    projector.markDirty('room-1');
    projector.markDirty('room-3');
    await advance(LISTING_WINDOW_MS);
    expect(published).toHaveLength(1);
    expect(published[0]?.added.map((row) => row.id)).toEqual(['room-3']);
    expect(published[0]?.removed.map((row) => row.id)).toEqual(['room-1']);

    store.set('room-2', without(changing, 'account-7'));
    store.set('room-4', without(open('room-4'), 'account-8'));
    projector.markDirty('room-2');
    projector.markDirty('room-4');
    await advance(LISTING_WINDOW_MS);
    expect(published).toHaveLength(2);
    expect(published[1]?.added.map((row) => row.id)).toEqual(['room-4']);
    expect(published[1]?.changed.map((row) => row.id)).toEqual(['room-2']);
  });

  it('pausing twice keeps one pause: a snapshot waiting on the first is let go by one resume', async () => {
    const { projector, store } = await setup();
    store.set('room-1', without(open('room-1'), 'account-8'));
    await projector.pause();
    const snapshot = projector.snapshot('americas');
    await projector.pause();
    projector.resume();

    // Microtasks only, no timer: a snapshot that was let go answers within a few of them; one that was lost never does.
    let answered = false;
    void snapshot.then(() => {
      answered = true;
    });
    for (let tick = 0; tick < 50; tick += 1) {
      await Promise.resolve();
    }

    expect(answered).toBe(true);
  });

  it('resuming with nothing marked schedules no window', async () => {
    const failList = { count: 1 };
    const { projector, listCalls, advance } = await setup([], { failList });
    expect(listCalls()).toBe(1);
    await projector.pause();
    projector.resume();
    await advance(LISTING_WINDOW_MS * 3);

    expect(listCalls(), 'a window would learn the list again').toBe(1);
  });

  describe('a change of any fact but the count and the stage sends the row whole', () => {
    const cases: {
      name: string;
      patch: (room: LobbyRoom) => Record<string, unknown>;
      expected: Partial<RoomListing>;
    }[] = [
      {
        name: 'difficulty',
        patch: () => ({ difficulty: 'nightmare' }),
        expected: { difficulty: 'nightmare' },
      },
      { name: 'activity', patch: () => ({ activity: 'chaos' }), expected: { activity: 'chaos' } },
      {
        name: 'ladder',
        patch: (room) => ({ listing: { ...room.listing, ladder: 'sc-nonladder' } }),
        expected: { ladder: 'non-ladder' },
      },
      {
        name: 'core',
        patch: (room) => ({ listing: { ...room.listing, ladder: 'hc-ladder' } }),
        expected: { core: 'hardcore' },
      },
      {
        name: 'era',
        patch: (room) => ({ listing: { ...room.listing, era: 'rotw' } }),
        expected: { era: 'rotw' },
      },
      {
        name: 'capacity',
        patch: (room) => ({ listing: { ...room.listing, capacity: (room.listing?.capacity ?? 0) + 1 } }),
        expected: { capacity: 9 },
      },
    ];

    for (const { name, patch, expected } of cases) {
      it(`${name} alone`, async () => {
        const room = without(open('room-1'), 'account-8');
        const { projector, store, published, advance } = await setup([room]);
        store.set('room-1', altered(room, patch(room)));
        projector.markDirty('room-1');
        await advance(LISTING_WINDOW_MS);

        expect(published).toHaveLength(1);
        expect(published[0]?.changed).toEqual([]);
        expect(published[0]?.added).toHaveLength(1);
        expect(published[0]?.added[0]).toMatchObject(expected);
      });
    }
  });
});
