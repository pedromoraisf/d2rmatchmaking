// The reset of an acceptance stack whose APIs share one database.
//
// A stack runs several API processes on the database of its worker (staging, plain and, once a scenario asks for it, the
// preview-off one). Each API starts work by itself (sweeps, the outbox relay, the room list window) and the reset
// truncates every table. A truncate takes its locks in the order of its table list, and a job of another API takes its own
// in another order: when the second API still runs while the first truncates, Postgres ends the pair as a deadlock (40P01,
// after 1 s) and the reset answers 503. So every API is made quiet first, every API is reset while all are quiet, and only
// then are they resumed.

/** What the harness needs from a control answer. */
export interface ControlAnswer {
  readonly status: number;
  text(): Promise<string>;
}

type Control = 'quiesce' | 'reset' | 'resume';

/**
 * Quiesces every API, resets every API, then resumes every API that was quiesced, even when a step failed, so a failure never
 * leaves an API paused. Throws the first failure (a refused resume only when nothing before it failed).
 */
export async function resetApis(
  apis: readonly string[],
  post: (url: string) => Promise<ControlAnswer>,
): Promise<void> {
  const call = async (api: string, control: Control): Promise<void> => {
    const answer = await post(`${api}/__test/${control}`);
    if (answer.status !== 204) {
      const detail = answer.status === 503 ? ` ${await answer.text().catch(() => '')}` : '';
      throw new Error(`${control} of ${api} answered ${answer.status}${detail}`);
    }
  };
  const quiet: string[] = [];
  let failure: unknown;
  try {
    for (const api of apis) {
      await call(api, 'quiesce');
      quiet.push(api);
    }
    for (const api of apis) {
      await call(api, 'reset');
    }
  } catch (error) {
    failure = error;
  }
  for (const api of quiet) {
    try {
      await call(api, 'resume');
    } catch (error) {
      failure ??= error;
    }
  }
  if (failure !== undefined) {
    throw failure;
  }
}
