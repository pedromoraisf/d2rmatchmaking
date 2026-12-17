import type { PlayerName } from './player-name.ts';

const TEST_BATTLETAG_SUFFIX = '#test';

/** An account. Test accounts carry a `testKey` and a battletag of `<display>#test` (AD-042). */
export interface Account {
  readonly id: string;
  readonly battletag: string;
  readonly displayName: string;
  readonly testKey?: string;
  /** The Battle.net `sub`, the stable identifier of a Battle.net account (IDB-03). Absent on test accounts. */
  readonly bnetSub?: string;
  /** The player's region, read from the store; a new account has the default until the profile sets it (D-02). */
  readonly region?: AccountRegion;
}

/** The regions of the glossary. */
export type AccountRegion = 'americas' | 'europe' | 'asia';

const REGIONS: readonly string[] = ['americas', 'europe', 'asia'];

/** The region a request names, or null when it is none of the glossary's three (PRF-11). */
export function parseRegion(value: unknown): AccountRegion | null {
  return typeof value === 'string' && REGIONS.includes(value) ? (value as AccountRegion) : null;
}

/** The region of an account that never chose one. */
export const DEFAULT_REGION: AccountRegion = 'americas';

/** An account created by Battle.net sign-in: it always has its `sub`. */
export interface BattleNetAccount extends Account {
  readonly bnetSub: string;
}

/** Builds the test account for a player name. */
export function newTestAccount(id: string, name: PlayerName): Account {
  return {
    id,
    battletag: `${name.value}${TEST_BATTLETAG_SUFFIX}`,
    displayName: name.value,
    testKey: name.testKey,
  };
}

/**
 * The display name of a BattleTag: its name part (`Name#1234` → `Name`). The number is never shown; the full BattleTag
 * is stored, and never sent to telemetry (IDB-11).
 */
export function displayNameOf(battletag: string): string {
  const separator = battletag.indexOf('#');
  return separator < 0 ? battletag : battletag.slice(0, separator);
}

/** A new account of the first Battle.net sign-in: its stable `sub`, its BattleTag and the display name (IDB-02). */
export function newBattleNetAccount(id: string, bnetSub: string, battletag: string): BattleNetAccount {
  return { id, battletag, displayName: displayNameOf(battletag), bnetSub };
}

/** True only for accounts created by the test sign-in. */
export function isTestAccount(account: Account): boolean {
  return account.battletag.endsWith(TEST_BATTLETAG_SUFFIX) && account.testKey !== undefined;
}
