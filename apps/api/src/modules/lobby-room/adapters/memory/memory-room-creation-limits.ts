import type { RoomCreationLimits } from '../../application/ports.ts';
import { ROOM_CREATION_LIMIT } from '../../application/room-creation-limit.ts';

/**
 * In-memory room creations per account (ADR 006, OPR-04). `record` drops what the window no longer counts, so an account never
 * keeps more than the limit's worth; an account that stops creating rooms keeps one small entry until the process restarts.
 */
export class MemoryRoomCreationLimits implements RoomCreationLimits {
  readonly #entries = new Map<string, Date[]>();

  async timestamps(accountId: string): Promise<readonly Date[]> {
    return [...(this.#entries.get(accountId) ?? [])];
  }

  async record(accountId: string, at: Date): Promise<void> {
    const kept = (this.#entries.get(accountId) ?? []).filter(
      (time) => at.getTime() - time.getTime() < ROOM_CREATION_LIMIT.windowMs,
    );
    this.#entries.set(accountId, [...kept, new Date(at.getTime())]);
  }

  /** The acceptance stack's reset forgets every creation (test controls, AD-045). */
  clear(): void {
    this.#entries.clear();
  }
}
