import { D2R_REGION, D2R_ROOM_LIST_ROWS } from '@d2rmm/telemetry';
import { withSpan, type AnyDomainEvent, type Clock, type Scheduler } from '../../../shared-kernel/index.ts';
import {
  listingOf,
  rowOf,
  unlistedReason,
  type RoomListing,
  type RoomRowFacts,
} from '../domain/room-listing.ts';
import type { LobbyRoomRepository, RoomListMetrics, RoomListReader } from './ports.ts';

type Region = 'americas' | 'europe' | 'asia';
const REGIONS: readonly Region[] = ['americas', 'europe', 'asia'];

/** How long the first change of a window waits for the others before the window leaves (design.md D-10, NFR-01). */
export const LISTING_WINDOW_MS = 1000;

export interface ListingProjectorDeps {
  readonly rooms: Pick<LobbyRoomRepository, 'findById'>;
  readonly reader: RoomListReader;
  /** Publishes the transient `RoomListingChanged` on the bus. */
  readonly publish: (event: Extract<AnyDomainEvent, { type: 'RoomListingChanged' }>) => Promise<void>;
  readonly clock: Clock;
  readonly scheduler: Scheduler;
  readonly metrics: RoomListMetrics;
  /** Where a failed window is reported. What it could not send is looked at again in the next window, with the same difference. */
  readonly onError: (error: unknown) => void;
  readonly windowMs?: number;
}

/** The list of a region at one point of its sequence (RLS-11, RLS-14). */
interface Pending {
  readonly bucket: Bucket;
  /** What `sent` holds for each room once the region's event is published: its new row, or nothing for a room that left. */
  readonly updates: Map<string, { readonly region: Region; readonly row: RoomRowFacts } | null>;
  /** The rooms this event is about: marked again if it cannot be sent. */
  readonly ids: Set<string>;
}

interface Bucket {
  readonly added: RoomRowFacts[];
  readonly changed: { id: string; members: number; stage: RoomRowFacts['stage'] }[];
  readonly removed: { id: string; reason: 'full' | 'closed' | 'expired' }[];
}

export interface ListSnapshot {
  readonly region: Region;
  readonly seq: number;
  readonly rooms: readonly RoomListing[];
}

export interface ListingProjector {
  /** A room's row may have changed (a durable room event): it is looked at in the next window. */
  markDirty(roomId: string): void;
  /** The whole list of the region, built between two windows so its `seq` says exactly which changes it includes. */
  snapshot(region: Region): Promise<ListSnapshot>;
  /** Resolves when the work queued so far has finished (tests, shutdown). */
  settled(): Promise<void>;
  /**
   * Stops the projector from reading the database: the window that waits is cancelled (its rooms stay marked), a snapshot
   * asked from now on waits for `resume`, and the returned promise resolves once the window or snapshot that was already
   * reading has ended. The acceptance reset calls it before it truncates: a read that joins `lobby.rooms`, `lobby.runs` and
   * `lobby.members` takes their locks in the opposite order of the truncate, and Postgres ends the pair as a deadlock
   * (40P01, 1 s) that the reset answers with 503.
   */
  pause(): Promise<void>;
  /** Lets the projector read again: the rooms marked while paused leave in the next window. */
  resume(): void;
}

/**
 * Coalesces the changes of the room list into one event per region per window (room-list § Projection and coalescing).
 * A durable room event marks its room dirty; the first mark of a window schedules one flush `windowMs` later. The flush reads
 * each dirty room, compares it with the row last sent for it and sends only what differs: a room that enters the list or whose
 * facts change as a whole row (`added`), one whose count or stage changed as `changed`, one that left as `removed` with its
 * reason. A room that went and came back inside the window sends nothing. Windows and snapshots run one after another on one
 * queue, so a snapshot's `seq` is exact. All state is process-local and rebuilt from the database (ADR 006, rule 13).
 */
export function createListingProjector(deps: ListingProjectorDeps): ListingProjector {
  const windowMs = deps.windowMs ?? LISTING_WINDOW_MS;
  const dirty = new Set<string>();
  /** The row last sent for each listed room, by id: what a watcher of the region holds. */
  const sent = new Map<string, { readonly region: Region; readonly row: RoomRowFacts }>();
  const seqOf = new Map<Region, number>(REGIONS.map((region) => [region, 0]));
  let queue: Promise<unknown> = Promise.resolve();
  let seeded = false;
  let scheduled = false;
  let paused: { readonly lifted: Promise<void>; readonly lift: () => void } | undefined;
  let cancelWindow: (() => void) | undefined;

  const enqueue = <T>(job: () => Promise<T>): Promise<T> => {
    const run = queue.then(job, job);
    queue = run.catch(() => undefined);
    return run;
  };

  /**
   * Learns the rooms already listed, once, at start: a room listed before this process started must still be told as left.
   * It runs first on the queue, before any window. If it failed and runs again later, the rooms of the window being
   * looked at are left out, so a room that is new in this window is still sent as added.
   */
  const seed = async (exclude: ReadonlySet<string> = new Set()): Promise<void> => {
    if (seeded) {
      return;
    }
    for (const region of REGIONS) {
      for (const listing of await deps.reader.listLive(region)) {
        if (!exclude.has(listing.id)) {
          sent.set(listing.id, { region, row: rowOf(listing) });
        }
      }
    }
    seeded = true;
  };

  const flush = async (): Promise<void> => {
    const ids = [...dirty];
    dirty.clear();
    // What each region will send and what `sent` becomes once it has been sent. Nothing is committed to `sent` or to `seqOf`
    // until the region's event is published, so a window that fails is computed again from what the watchers hold.
    const pending = new Map<Region, Pending>();
    const pendingOf = (region: Region): Pending => {
      const existing = pending.get(region);
      if (existing !== undefined) {
        return existing;
      }
      const created: Pending = {
        bucket: { added: [], changed: [], removed: [] },
        updates: new Map(),
        ids: new Set(),
      };
      pending.set(region, created);
      return created;
    };
    try {
      await seed(new Set(ids));
      for (const id of ids) {
        const room = await deps.rooms.findById(id);
        const previous = sent.get(id);
        const listing = room === null ? null : listingOf(room);
        if (listing !== null) {
          const row = rowOf(listing);
          const region = pendingOf(listing.region);
          if (previous === undefined || !sameFacts(previous.row, row)) {
            region.bucket.added.push(row);
          } else if (previous.row.members !== row.members || previous.row.stage !== row.stage) {
            region.bucket.changed.push({ id, members: row.members, stage: row.stage });
          } else {
            continue;
          }
          region.updates.set(id, { region: listing.region, row });
          region.ids.add(id);
        } else if (previous !== undefined) {
          const reason = room === null ? 'closed' : (unlistedReason(room) ?? 'closed');
          const region = pendingOf(previous.region);
          region.bucket.removed.push({ id, reason });
          region.updates.set(id, null);
          region.ids.add(id);
        }
      }
    } catch (error) {
      // Nothing was sent or committed: every room of the window is looked at again.
      for (const id of ids) {
        dirty.add(id);
      }
      deps.onError(error);
      schedule();
      return;
    }
    const regions = [...pending.keys()];
    for (const [position, region] of regions.entries()) {
      const { bucket, updates } = pending.get(region) as Pending;
      const total = bucket.added.length + bucket.changed.length + bucket.removed.length;
      if (total === 0) {
        continue;
      }
      const seq = (seqOf.get(region) ?? 0) + 1;
      try {
        await withSpan('lobby.room-list.flush', { [D2R_REGION]: region, [D2R_ROOM_LIST_ROWS]: total }, () =>
          deps.publish({ type: 'RoomListingChanged', payload: { region, seq, ...bucket } }),
        );
      } catch (error) {
        // This region and the ones after it were not sent: their rooms come back with the same difference and the same next
        // `seq`. The regions before it were sent and are committed below, so they are not sent twice.
        for (const later of regions.slice(position)) {
          for (const id of (pending.get(later) as Pending).ids) {
            dirty.add(id);
          }
        }
        deps.onError(error);
        schedule();
        return;
      }
      seqOf.set(region, seq);
      for (const [id, update] of updates) {
        if (update === null) {
          sent.delete(id);
        } else {
          sent.set(id, update);
        }
      }
      deps.metrics.changes('added', bucket.added.length);
      deps.metrics.changes('changed', bucket.changed.length);
      deps.metrics.changes('removed', bucket.removed.length);
    }
  };

  const schedule = (): void => {
    // Paused: the rooms stay marked and `resume` schedules their window.
    if (scheduled || paused !== undefined) {
      return;
    }
    scheduled = true;
    cancelWindow = deps.scheduler.at(new Date(deps.clock.now().getTime() + windowMs), () => {
      scheduled = false;
      cancelWindow = undefined;
      void enqueue(flush);
    });
  };

  void enqueue(() => seed()).catch(deps.onError);

  return {
    markDirty(roomId) {
      dirty.add(roomId);
      schedule();
    },
    snapshot: async (region) => {
      await paused?.lifted;
      return enqueue(async () => {
        // What is waiting for its window leaves first, so the list read below is what the watchers hold plus nothing pending.
        if (dirty.size > 0) {
          await flush();
        }
        await seed();
        const rooms = await deps.reader.listLive(region);
        return { region, seq: seqOf.get(region) ?? 0, rooms };
      });
    },
    settled: async () => {
      await queue;
    },
    pause: async () => {
      if (paused === undefined) {
        let lift = (): void => undefined;
        const lifted = new Promise<void>((resolve) => {
          lift = resolve;
        });
        paused = { lifted, lift };
      }
      cancelWindow?.();
      cancelWindow = undefined;
      scheduled = false;
      await queue;
    },
    resume() {
      const was = paused;
      paused = undefined;
      was?.lift();
      if (dirty.size > 0) {
        schedule();
      }
    },
  };
}

/** Whether two rows say the same about a room apart from its count and stage. */
function sameFacts(a: RoomRowFacts, b: RoomRowFacts): boolean {
  return (
    a.gameName === b.gameName &&
    a.activity === b.activity &&
    a.difficulty === b.difficulty &&
    a.ladder === b.ladder &&
    a.core === b.core &&
    a.era === b.era &&
    a.capacity === b.capacity &&
    // Stryker disable next-line ConditionalExpression: equivalent — the origin of a listing is the type 'platform' alone, so two rows never differ by it
    a.origin === b.origin
  );
}
