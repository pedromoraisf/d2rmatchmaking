import { useState } from 'react';
import type { ApiResult } from '../../shared/api-client.ts';
import { tracedAction } from '../../shared/telemetry.ts';

/**
 * Runs a room action under its traced name. A refused action sets `failed` (the screen stays as it was and says so);
 * an action that went through clears it and tells the site to read its room again.
 */
export function useRoomAction(onActed: () => void) {
  const [failed, setFailed] = useState(false);

  async function act(name: string, run: () => Promise<ApiResult<void>>): Promise<boolean> {
    const result = await tracedAction(name, run);
    setFailed(!result.ok);
    if (result.ok) onActed();
    return result.ok;
  }

  return { act, failed };
}
