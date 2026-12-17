import type { Character, Declaration, DeclaredLadder, Era } from '../domain/character/character.ts';
import type { StoredFacts } from '../domain/character/reconcile.ts';
import type { Transaction } from '../../../shared-kernel/index.ts';

/**
 * A character as stored: the reading that last replaced it, when it was read (CHR-09, CHR-11), and the ladder and era the
 * player declared, null until a declaration (CHR-15).
 */
export interface StoredCharacter extends Character {
  readonly id: string;
  readonly ladder: DeclaredLadder | null;
  readonly era: Era | null;
  readonly readAt: Date;
}

/** Characters keyed by account and name (design.md § Identity module, CHR-09). */
export interface CharacterRepository {
  /**
   * Serializes the batches of one account until the caller's transaction ends, so the account limit (security finding 2)
   * holds when two agents post at once.
   */
  lockAccount(tx: Transaction, accountId: string): Promise<void>;
  /** The name, class, mode and level of every character the account holds now, read in the caller's transaction. */
  storedCharacters(tx: Transaction, accountId: string): Promise<readonly StoredFacts[]>;
  /**
   * Creates each character or replaces its reading with this one, in the caller's transaction. A replaced character keeps
   * the ladder and era the player declared (CHR-15).
   */
  upsertMany(
    tx: Transaction,
    accountId: string,
    characters: readonly Character[],
    readAt: Date,
  ): Promise<void>;
  /**
   * Sets the ladder and era of one of the account's characters that has none yet; false when the account holds no such
   * undeclared character (CHR-15, CHR-16, ERC-02).
   */
  declare(accountId: string, characterId: string, declaration: Declaration): Promise<boolean>;
  /** One of the account's characters, or null when the account holds none at that id (CHR-16). */
  findOne(accountId: string, characterId: string): Promise<StoredCharacter | null>;
  /** Sets the era of one of the account's declared characters, the ladder untouched; false when there is none (ERC-01). */
  setEra(accountId: string, characterId: string, era: Era): Promise<boolean>;
  /**
   * The stored spelling of each (account, character) pair, in one query, `null` for a pair the account does not hold. The
   * answer is in the order of the pairs (SNM-03).
   */
  namesOf(
    pairs: readonly { readonly accountId: string; readonly characterId: string }[],
  ): Promise<(string | null)[]>;
  /** The account's characters, ordered by name. */
  listByAccount(accountId: string): Promise<StoredCharacter[]>;
}

/**
 * Whether a character is in use: named by the account's waiting queue ticket, its open ready check or its seat in an open
 * room (ERC-04). Identity defines the port; `main/` builds it from the public ports of Matchmaking and Lobby Room.
 */
export interface CharacterUse {
  inUse(accountId: string, characterId: string): Promise<boolean>;
}
