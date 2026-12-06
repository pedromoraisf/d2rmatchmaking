import { describe, expect, it } from 'vitest';
import { isLegacyMatchmakingPath, LEGACY_MATCHMAKING_PATH, ROOM_LIST_PATH } from './legacy-paths.ts';

describe('isLegacyMatchmakingPath', () => {
  it.each(['/matchmaking', '/matchmaking/'])('knows %s as the old page', (path) => {
    expect(isLegacyMatchmakingPath(path)).toBe(true);
  });

  it.each(['/', '/profile', '/matchmaking/x', '/matchmakings', '/Matchmaking', '/code-signing'])(
    'does not take %s for it',
    (path) => {
      expect(isLegacyMatchmakingPath(path)).toBe(false);
    },
  );

  it('has the list at the root', () => {
    expect(LEGACY_MATCHMAKING_PATH).toBe('/matchmaking');
    expect(ROOM_LIST_PATH).toBe('/');
  });
});
