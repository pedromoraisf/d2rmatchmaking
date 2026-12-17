import type { Result } from '../../../../shared-kernel/index.ts';
import type { FitCharacter } from '../../domain/room-fit.ts';
import type {
  AccountRefusal,
  AccountRegions,
  CharacterEligibility,
  QueueExit,
  QueueTools,
  RoomCreationLimits,
  RoomEntryChecks,
} from '../ports.ts';

export type Region = 'americas' | 'europe' | 'asia';

/** Accounts and their regions; an account that is not set has none (a session that names no account). */
export class FakeAccountRegions implements AccountRegions {
  readonly regions = new Map<string, Region>();
  async regionOf(accountId: string): Promise<Region | null> {
    return this.regions.get(accountId) ?? null;
  }
}

/** The characters of each account by id. */
export class FakeEligibility implements CharacterEligibility {
  readonly characters = new Map<string, FitCharacter>();
  async characterOf(accountId: string, characterId: string): Promise<FitCharacter | null> {
    return this.characters.get(`${accountId}:${characterId}`) ?? null;
  }
}

/** The first failing account check and the accounts in an open ready check. */
export class FakeEntryChecks implements RoomEntryChecks {
  readonly refusals = new Map<string, AccountRefusal>();
  readonly readyChecks = new Set<string>();
  async accountRefusal(accountId: string): Promise<AccountRefusal | null> {
    return this.refusals.get(accountId) ?? null;
  }
  async inReadyCheck(accountId: string): Promise<boolean> {
    return this.readyChecks.has(accountId);
  }
}

/**
 * The accounts with a waiting ticket, and the accounts whose ticket was removed. `exclusive` runs one piece of work at a time,
 * as Matchmaking's lock does; `checking` holds the accounts whose ready check formed since the entry checks (it shows only inside
 * the lock).
 */
export class FakeQueueExit implements QueueExit {
  readonly waiting = new Set<string>();
  readonly left: string[] = [];
  readonly checking = new Set<string>();
  #tail: Promise<unknown> = Promise.resolve();

  exclusive<T>(work: (queue: QueueTools) => Promise<T>): Promise<T> {
    const run = this.#tail.then(() =>
      work({
        leaveQueueOf: async (accountId) => {
          this.left.push(accountId);
          this.waiting.delete(accountId);
        },
        inReadyCheck: async (accountId) => this.checking.has(accountId),
      }),
    );
    this.#tail = run.catch(() => undefined);
    return run;
  }

  /** A queue join of Matchmaking, which runs under the same lock and refuses an account that has a room (QUE-06). */
  joinQueue(accountId: string, hasOpenRoom: () => Promise<boolean>): Promise<'queued' | 'in-room'> {
    return this.exclusive(async () => {
      if (await hasOpenRoom()) {
        return 'in-room' as const;
      }
      this.waiting.add(accountId);
      return 'queued' as const;
    });
  }
}

export class InMemoryRoomCreationLimits implements RoomCreationLimits {
  readonly #times = new Map<string, Date[]>();
  async timestamps(accountId: string): Promise<readonly Date[]> {
    return [...(this.#times.get(accountId) ?? [])];
  }
  async record(accountId: string, at: Date): Promise<void> {
    this.#times.set(accountId, [...(this.#times.get(accountId) ?? []), at]);
  }
}

/** The value of an ok result, or a failure of the test. */
export function valueOf<T, E>(result: Result<T, E>): T {
  if (!result.ok) {
    throw new Error(`expected ok, got ${JSON.stringify(result.error)}`);
  }
  return result.value;
}
