// How a bot leaves (staging-bots SBT-10): leave the room or the queue, delete the agent (which revokes its token), log the
// session out, close the streams. A failed step is logged and the rest still run; the result says which failed. A step that
// does not settle within its limit fails, so one hung request or stream cannot hold the run (staging, 2026-12-10).

/** How long one leave step may take before it counts as failed. */
export const LEAVE_STEP_MS = 15_000;

/** How long the bots have to leave after the first SIGINT or SIGTERM before the process ends anyway. */
export const LEAVE_GRACE_MS = 90_000;

function withinLimit(run, stepMs) {
  let timer;
  const limit = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`did not end within ${stepMs} ms`)), stepMs);
  });
  return Promise.race([Promise.resolve().then(run), limit]).finally(() => clearTimeout(timer));
}

/**
 * @param {{ name: string, steps: Array<[string, () => Promise<unknown>]>, log: { line: Function }, stepMs?: number }} input
 * @returns {Promise<{ name: string, failed: string[] }>}
 */
export async function leave({ name, steps, log, stepMs = LEAVE_STEP_MS }) {
  const failed = [];
  for (const [step, run] of steps) {
    try {
      await withinLimit(run, stepMs);
      log.line('bot.left-step', { bot: name, step });
    } catch (error) {
      failed.push(step);
      log.line('bot.left-step-failed', {
        bot: name,
        step,
        reason: error instanceof Error ? error.message : 'failed',
      });
    }
  }
  return { name, failed };
}

/**
 * Every bot leaves at the same time, each running its own steps in order: a bot stuck on a step holds no other bot back.
 * @param {{ bots: Array<{ name: string, steps: Array<[string, () => Promise<unknown>]> }>, log: { line: Function }, stepMs?: number }} input
 */
export function leaveAll({ bots, log, stepMs = LEAVE_STEP_MS }) {
  return Promise.all(bots.map(({ name, steps }) => leave({ name, steps, log, stepMs })));
}

/**
 * The first SIGINT or SIGTERM asks the bots to leave (`abort`); a second one, or `graceMs` passing, ends the process with
 * 130, so a cancelled run always stops.
 */
export function handleInterrupts({ on, abort, exit, graceMs = LEAVE_GRACE_MS, setTimer = setTimeout }) {
  let interrupted = false;
  for (const signalName of ['SIGINT', 'SIGTERM']) {
    on(signalName, () => {
      if (interrupted) {
        exit(130);
        return;
      }
      interrupted = true;
      abort();
      setTimer(() => exit(130), graceMs).unref?.();
    });
  }
}

/** The exit code of a run: 0 when every step of every bot worked. */
export function exitCodeOf(results) {
  return results.some((result) => result.failed.length > 0) ? 1 : 0;
}
