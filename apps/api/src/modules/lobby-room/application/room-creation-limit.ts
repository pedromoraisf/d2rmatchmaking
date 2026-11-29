/** At most this many rooms per account in the window (OPR-04, D-03). */
export const ROOM_CREATION_LIMIT = { max: 5, windowMs: 10 * 60 * 1000 } as const;

/**
 * Whether the account has created as many rooms as the limit allows: those from the last 10 minutes count, the one made
 * exactly 10 minutes ago no longer does.
 */
export function isRoomCreationLimited(created: readonly Date[], now: Date): boolean {
  const since = now.getTime() - ROOM_CREATION_LIMIT.windowMs;
  return created.filter((at) => at.getTime() > since).length >= ROOM_CREATION_LIMIT.max;
}
