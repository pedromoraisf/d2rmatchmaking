import { useEffect, useState } from 'react';

/**
 * Milliseconds the page has held the view it read at `key` (the server's time of the view), ticking once a second. A new
 * view starts the count again, so a figure shown from the server's times never drifts with the page's own clock.
 */
export function useElapsed(key: string, enabled = true): number {
  const [base, setBase] = useState(() => ({ key, at: Date.now() }));
  const [now, setNow] = useState(() => Date.now());
  if (base.key !== key) {
    setBase({ key, at: Date.now() });
  }
  useEffect(() => {
    if (!enabled) return undefined;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [enabled]);
  return Math.max(0, now - base.at);
}
