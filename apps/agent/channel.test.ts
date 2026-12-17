import { describe, expect, it } from 'vitest';
import { CHANNELS, channelOf, showsDiagnostics } from './channel.ts';

describe('the window build channel (AGW-14)', () => {
  it('is production when no channel is given', () => {
    expect(channelOf(undefined)).toBe('production');
  });

  it('accepts each channel by its exact name', () => {
    for (const name of CHANNELS) expect(channelOf(name)).toBe(name);
  });

  it.each(['', 'Production', 'STAGING', 'prod', 'preview ', 'release', 'main'])(
    'refuses %j, so a typo fails the build',
    (raw) => {
      expect(() => channelOf(raw)).toThrow(/D2RMM_CHANNEL/);
    },
  );

  it('builds the panel into preview and staging, never into production', () => {
    expect(showsDiagnostics('preview')).toBe(true);
    expect(showsDiagnostics('staging')).toBe(true);
    expect(showsDiagnostics('production')).toBe(false);
  });
});
