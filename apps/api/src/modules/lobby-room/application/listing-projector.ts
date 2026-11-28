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
  /** Where a failed window is reported; the window's rooms are marked again and leave in the next one. */
  readonly onError: (error: unknown) => void;
  readonly windowMs?: number;
}

/** The list of a region at one point of its sequence (RLS-11, RLS-14). */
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
    try {
      await seed(new Set(ids));
      const buckets = new Map<Region, Bucket>();
      const bucket = (region: Region): Bucket => {
        const existing = buckets.get(region);
        if (existing !== undefined) {
          return existing;
        }
        const created: Bucket = { added: [], changed: [], removed: [] };
        buckets.set(region, created);
        return created;
      };
      for (const id of ids) {
        const room = await deps.rooms.findById(id);
        const previous = sent.get(id);
        const listing = room === null ? null : listingOf(room);
        if (listing !== null) {
          const row = rowOf(listing);
          if (previous === undefined || !sameFacts(previous.row, row)) {
            bucket(listing.region).added.push(row);
          } else if (previous.row.members !== row.members || previous.row.stage !== row.stage) {
            bucket(listing.region).changed.push({ id, members: row.members, stage: row.stage });
          } else {
            continue;
          }
          sent.set(id, { region: listing.region, row });
        } else if (previous !== undefined) {
          const reason = room === null ? 'closed' : (unlistedReason(room) ?? 'closed');
          bucket(previous.region).removed.push({ id, reason });
          sent.delete(id);
        }
      }
      for (const [region, payload] of buckets) {
        const total = payload.added.length + payload.changed.length + payload.removed.length;
        if (total === 0) {
          continue;
        }
        const seq = (seqOf.get(region) ?? 0) + 1;
        await withSpan('lobby.room-list.flush', { [D2R_REGION]: region, [D2R_ROOM_LIST_ROWS]: total }, () =>
          deps.publish({ type: 'RoomListingChanged', payload: { region, seq, ...payload } }),
        );
        seqOf.set(region, seq);
        deps.metrics.changes('added', payload.added.length);
        deps.metrics.changes('changed', payload.changed.length);
        deps.metrics.changes('removed', payload.removed.length);
      }
    } catch (error) {
      for (const id of ids) {
        dirty.add(id);
      }
      deps.onError(error);
      schedule();
    }
  };

  const schedule = (): void => {
    if (scheduled) {
      return;
    }
    scheduled = true;
    deps.scheduler.at(new Date(deps.clock.now().getTime() + windowMs), () => {
      scheduled = false;
      void enqueue(flush);
    });
  };

  void enqueue(() => seed()).catch(deps.onError);

  return {
    markDirty(roomId) {
      dirty.add(roomId);
      schedule();
    },
    snapshot: (region) =>
      enqueue(async () => {
        // What is waiting for its window leaves first, so the list read below is what the watchers hold plus nothing pending.
        if (dirty.size > 0) {
          await flush();
        }
        await seed();
        const rooms = await deps.reader.listLive(region);
        return { region, seq: seqOf.get(region) ?? 0, rooms };
      }),
    settled: async () => {
      await queue;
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
    a.origin === b.origin
  );
}
