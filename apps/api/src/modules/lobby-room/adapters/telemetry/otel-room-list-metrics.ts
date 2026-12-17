import type { Counter, Meter } from '@opentelemetry/api';
import { D2R_ROOM_LIST_CHANGE, INSTRUMENT_NAMES } from '@d2rmm/telemetry';
import type { RoomListMetrics } from '../../application/ports.ts';

/**
 * The OpenTelemetry adapter of `RoomListMetrics` on the application meter: `d2r.room_list.changes`, a counter by kind.
 * Its one attribute is the bounded kind; no room, region, account or name reaches it.
 */
export class OtelRoomListMetrics implements RoomListMetrics {
  readonly #changes: Counter;

  constructor(meter: Meter) {
    this.#changes = meter.createCounter(INSTRUMENT_NAMES.roomListChanges, {
      description:
        'Rooms sent to the room list watchers in a change window, by kind (added, changed or removed).',
    });
  }

  changes(kind: 'added' | 'changed' | 'removed', count: number): void {
    if (count > 0) {
      this.#changes.add(count, { [D2R_ROOM_LIST_CHANGE]: kind });
    }
  }
}
