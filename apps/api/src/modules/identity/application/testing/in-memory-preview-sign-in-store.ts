import type { PreviewAttempt, PreviewCodeGrant, PreviewSignInStore } from '../ports.ts';

/** In-memory PreviewSignInStore: attempts by state hash and codes by code hash, each `take` deleting what it returns. */
export class InMemoryPreviewSignInStore implements PreviewSignInStore {
  readonly #attempts = new Map<string, PreviewAttempt>();
  readonly #codes = new Map<string, PreviewCodeGrant>();

  async insertAttempt(attempt: PreviewAttempt): Promise<void> {
    this.#attempts.set(attempt.stateHash, attempt);
  }

  async takeAttempt(stateHash: string): Promise<PreviewAttempt | null> {
    const attempt = this.#attempts.get(stateHash) ?? null;
    this.#attempts.delete(stateHash);
    return attempt;
  }

  async insertCode(grant: PreviewCodeGrant): Promise<void> {
    this.#codes.set(grant.codeHash, grant);
  }

  async takeCode(codeHash: string): Promise<PreviewCodeGrant | null> {
    const grant = this.#codes.get(codeHash) ?? null;
    this.#codes.delete(codeHash);
    return grant;
  }

  async sweep(now: Date): Promise<void> {
    for (const [key, attempt] of this.#attempts) {
      if (attempt.expiresAt.getTime() < now.getTime()) this.#attempts.delete(key);
    }
    for (const [key, grant] of this.#codes) {
      if (grant.expiresAt.getTime() < now.getTime()) this.#codes.delete(key);
    }
  }

  /** Test helpers. */
  attemptCount(): number {
    return this.#attempts.size;
  }
  codeCount(): number {
    return this.#codes.size;
  }
  /** The stored values, to prove that no secret is kept in the clear. */
  storedText(): string {
    return JSON.stringify([...this.#attempts.values(), ...this.#codes.values()]);
  }
}
