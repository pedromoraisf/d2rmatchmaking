// Runs git in a test's temporary repository without the variables a git hook exports. Lefthook runs the harness tests
// inside pre-commit, where git exports GIT_DIR, GIT_INDEX_FILE and, in a worktree, GIT_WORK_TREE and friends; a child
// git that inherits them acts on the real repository instead of the temporary one (`init` rewrites its config,
// `commit` adds commits to the checked-out branch). On 2026-12-05 that set `core.bare=true` on the shared repository and
// pushed three test commits to a feature branch. Every harness test that runs git against a temporary directory goes
// through this module.
import { execFileSync } from 'node:child_process';

/**
 * `process.env` (or `base`) without any `GIT_*` variable, with `extra` on top. A test that deliberately points a child
 * at a repository passes that variable in `extra`.
 * @param {Record<string, string>} [extra]
 * @param {NodeJS.ProcessEnv} [base]
 * @returns {Record<string, string>}
 */
export function cleanGitEnv(extra = {}, base = process.env) {
  const env = /** @type {Record<string, string>} */ ({});
  for (const [key, value] of Object.entries(base)) {
    if (!key.startsWith('GIT_') && value !== undefined) env[key] = value;
  }
  return { ...env, ...extra };
}

/**
 * Removes every `GIT_*` variable from this process's own environment, for a test that calls library code which runs
 * git with the inherited environment. Returns the names it removed.
 * @returns {string[]}
 */
export function scrubGitEnv() {
  const removed = Object.keys(process.env).filter((key) => key.startsWith('GIT_'));
  for (const key of removed) Reflect.deleteProperty(process.env, key);
  return removed;
}

/**
 * A git runner bound to `dir`, with the inherited `GIT_*` variables removed. Returns stdout.
 * @param {string} dir
 * @returns {(...args: string[]) => string}
 */
export function gitIn(dir) {
  return (...args) =>
    execFileSync('git', args, { cwd: dir, env: cleanGitEnv(), encoding: 'utf8', stdio: 'pipe' });
}

/**
 * `git init` in `dir` on branch `main`, with a local identity and no signing, so commits work on any machine.
 * @param {string} dir
 * @returns {(...args: string[]) => string}
 */
export function initTempRepo(dir) {
  const git = gitIn(dir);
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'test');
  git('config', 'commit.gpgsign', 'false');
  return git;
}
