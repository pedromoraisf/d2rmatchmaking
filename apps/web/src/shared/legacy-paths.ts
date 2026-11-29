// The addresses the site no longer has (QMT-08). The matchmaking page is gone: quick match is a button on the room list, so an
// old bookmark of it lands on the list instead of a dead end (★5).
export const LEGACY_MATCHMAKING_PATH = '/matchmaking';

/** Whether the address is the old matchmaking page, with or without a trailing slash. */
export function isLegacyMatchmakingPath(pathname: string): boolean {
  return pathname === LEGACY_MATCHMAKING_PATH || pathname === `${LEGACY_MATCHMAKING_PATH}/`;
}

/** The address the room list lives at. */
export const ROOM_LIST_PATH = '/';
