import { describe, expect, it } from 'vitest';
import { isProfilePath, PROFILE_PATH } from './profile-path.ts';

describe('isProfilePath', () => {
  it.each(['/profile', '/profile/'])('%s is the profile', (path) => {
    expect(isProfilePath(path)).toBe(true);
  });

  it.each(['/', '', '/profile/x', '/profiles', '/Profile', '/code-signing'])('%j is not', (path) => {
    expect(isProfilePath(path)).toBe(false);
  });

  it('the constant is the address the agent opens', () => {
    expect(PROFILE_PATH).toBe('/profile');
  });
});
