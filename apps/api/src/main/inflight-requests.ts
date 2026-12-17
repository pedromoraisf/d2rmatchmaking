// The HTTP requests of this process that the test controls must wait for before a reset truncates (lessons: the reset must
// also wait for the API's in-flight requests). A request is plain `idle` in `pg_stat_activity` between its non-transactional
// statements and its transaction, so the database's quiet wait cannot see it; this counts them in the process instead.

/** Counts the requests in flight, can refuse new ones, and tells when the count reaches zero. Each request is counted once. */
export class InflightRequests {
  readonly #open = new Set<unknown>();
  #refusing = false;
  #idle: (() => void)[] = [];

  /** Counts a request. Returns false, counting nothing, while new requests are refused. */
  begin(request: unknown): boolean {
    if (this.#refusing) {
      return false;
    }
    this.#open.add(request);
    return true;
  }

  /** Stops counting a request. Calling it again for the same request does nothing (a response and an abort both end it). */
  end(request: unknown): void {
    if (!this.#open.delete(request) || this.#open.size > 0) {
      return;
    }
    const waiting = this.#idle;
    this.#idle = [];
    for (const resolve of waiting) {
      resolve();
    }
  }

  get count(): number {
    return this.#open.size;
  }

  get refusing(): boolean {
    return this.#refusing;
  }

  /** From now on `begin` refuses, until `admit`. */
  refuse(): void {
    this.#refusing = true;
  }

  admit(): void {
    this.#refusing = false;
  }

  /** Resolves true when no request is in flight, or false after `timeoutMs` with some still running. */
  whenIdle(timeoutMs: number): Promise<boolean> {
    if (this.#open.size === 0) {
      return Promise.resolve(true);
    }
    return new Promise<boolean>((resolve) => {
      const done = (): void => {
        clearTimeout(timer);
        resolve(true);
      };
      const timer = setTimeout(() => {
        this.#idle = this.#idle.filter((waiter) => waiter !== done);
        resolve(false);
      }, timeoutMs);
      this.#idle.push(done);
    });
  }
}
