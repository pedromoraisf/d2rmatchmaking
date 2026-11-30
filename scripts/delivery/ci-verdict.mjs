// The `verify` stage (ADR 033): reads the `ci` run of a commit and never re-runs it. The decision is a pure function;
// the CLI polls `gh api` with long sleeps until ci finishes (a run that has not started is waited for, a bounded time).
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/**
 * `runs` are the workflow runs of one commit (`{ status, conclusion, event, head_branch }`, newest first). Returns
 * `pass`, `fail`, `wait` (a run is not finished) or `absent` (no run). With `required` false an absent run is a pass: a
 * branch push without a pull request has no ci run, and its preview must not wait for one.
 *
 * One commit can carry two ci runs that test different trees: the `push` run tests the commit, the `pull_request` run
 * tests `refs/pull/<n>/merge`. `event` and `branch` (what triggered the deploy) keep only the run of the same event on
 * the same branch, so the verdict is the one of the tree being deployed. Left out, nothing is filtered when `required` is false; a required verdict without them is `absent`.
 */
export function verdictOf(runs, { required, event, branch }) {
  const unset = (value) => value === undefined || value === '';
  // Without the event and the branch that triggered the deploy a required verdict cannot tell the run that tested the
  // commit from the pull request's merge run: it fails closed, never judging the newest run.
  if (required && (unset(event) || unset(branch))) return 'absent';
  const list = (Array.isArray(runs) ? runs : []).filter(
    (run) => (unset(event) || run.event === event) && (unset(branch) || run.head_branch === branch),
  );
  if (list.length === 0) return required ? 'absent' : 'pass';
  const latest = list[0];
  if (latest.status !== 'completed') return 'wait';
  return latest.conclusion === 'success' ? 'pass' : 'fail';
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Polls `readRuns` until the verdict is final or `budgetMs` is spent; returns the last verdict. */
export async function waitForVerdict(
  readRuns,
  { required, event, branch, budgetMs, intervalMs, now = Date.now, wait = sleep },
) {
  const start = now();
  for (;;) {
    const verdict = verdictOf(await readRuns(), { required, event, branch });
    if (verdict === 'pass' || verdict === 'fail') return verdict;
    if (now() - start + intervalMs > budgetMs) return verdict;
    await wait(intervalMs);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  // `ci-verdict.mjs <sha> <required: true|false> [event] [branch]`; needs GH_TOKEN and GH_REPO.
  const [sha, required, event, branch] = process.argv.slice(2);
  const readRuns = () => {
    const json = execFileSync(
      'gh',
      [
        'api',
        '-X',
        'GET',
        `repos/${process.env.GH_REPO}/actions/workflows/ci.yml/runs`,
        '-f',
        `head_sha=${sha}`,
        '-f',
        'per_page=100',
      ],
      { encoding: 'utf8' },
    );
    return JSON.parse(json).workflow_runs;
  };
  const verdict = await waitForVerdict(readRuns, {
    required: required === 'true',
    event,
    branch,
    budgetMs: 30 * 60_000,
    intervalMs: 30_000,
  });
  process.stdout.write(`ci verdict for ${sha}: ${verdict}\n`);
  if (verdict !== 'pass') {
    process.stderr.write(
      `::error::The ci run of ${sha} is not green (${verdict}); nothing is deployed from it\n`,
    );
    process.exit(1);
  }
}
