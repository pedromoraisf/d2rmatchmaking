// The build channel of the window (AGW-14, design.md): the same rule as `Channel::of` in `src-tauri/src/channel.rs`. A build
// without `D2RMM_CHANNEL` is production; an exact channel name is accepted; anything else (empty, other case) fails the
// build, so a typo can never switch the diagnostics panel on or off by accident. Read by `vite.config.ts` and by the tests.
export const CHANNELS = ['preview', 'staging', 'production'] as const;
export type Channel = (typeof CHANNELS)[number];

export function channelOf(raw: string | undefined): Channel {
  if (raw === undefined) {
    return 'production';
  }
  const channel = CHANNELS.find((name) => name === raw);
  if (channel === undefined) {
    throw new Error(`D2RMM_CHANNEL must be one of ${CHANNELS.join(', ')} (got "${raw}")`);
  }
  return channel;
}

// The diagnostics panel is built into preview and staging windows only.
export function showsDiagnostics(channel: Channel): boolean {
  return channel !== 'production';
}
