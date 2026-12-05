// Proves that harness tests running git in a temporary directory cannot touch the repository a git hook points at.
// Inside Lefthook's pre-commit, git exports GIT_DIR, GIT_INDEX_FILE and GIT_WORK_TREE; a child git that inherits them
// writes to the real repository (2026-12-05: `core.bare=true` on the shared config and three test commits pushed).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanGitEnv, gitIn, initTempRepo, scrubGitEnv } from './lib/git-sandbox.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** A repository with one commit and a distinct identity, standing for the real one. */
const makeDecoy = (base) => {
  const dir = path.join(base, 'decoy');
  const git = (...args) =>
    execFileSync('git', ['-C', dir, ...args], { env: cleanGitEnv(), encoding: 'utf8' });
  execFileSync('git', ['init', '-q', '-b', 'trunk', dir], { env: cleanGitEnv() });
  git('config', 'user.name', 'decoy-owner');
  git('config', 'user.email', 'owner@decoy.invalid');
  git('config', 'commit.gpgsign', 'false');
  writeFileSync(path.join(dir, 'kept.txt'), 'kept');
  git('add', '-A');
  git('commit', '-q', '-m', 'decoy root');
  return { dir, git };
};

/** Everything a stray child git could change: refs, HEAD, the local config and the tracked tree. */
const snapshot = ({ dir, git }) => ({
  refs: git('for-each-ref', '--format=%(refname) %(objectname)'),
  head: git('rev-parse', 'HEAD'),
  config: readFileSync(path.join(dir, '.git', 'config'), 'utf8'),
  tree: git('ls-files'),
});

/** Points this process at the decoy the way a pre-commit hook in a worktree would; returns the restore function. */
const pretendHook = (decoyDir) => {
  const saved = { ...process.env };
  process.env.GIT_DIR = path.join(decoyDir, '.git');
  process.env.GIT_INDEX_FILE = path.join(decoyDir, '.git', 'index');
  process.env.GIT_WORK_TREE = decoyDir;
  process.env.GIT_PREFIX = '';
  return () => {
    for (const key of Object.keys(process.env)) if (!(key in saved)) Reflect.deleteProperty(process.env, key);
    Object.assign(process.env, saved);
  };
};

test('a bare child git with the hook variables writes to the decoy (the failure this module prevents)', () => {
  const base = mkdtempSync(path.join(tmpdir(), 'git-sandbox-'));
  const decoy = makeDecoy(base);
  const restore = pretendHook(decoy.dir);
  try {
    const temp = mkdtempSync(path.join(base, 'temp-'));
    execFileSync('git', ['config', 'user.name', 'test'], { cwd: temp, stdio: 'pipe' });
    restore();
    assert.equal(decoy.git('config', '--local', 'user.name').trim(), 'test');
  } finally {
    restore();
    rmSync(base, { recursive: true, force: true });
  }
});

test('initTempRepo and gitIn leave the decoy hook repository untouched: refs, config (core.bare, user.*) and tree', () => {
  const base = mkdtempSync(path.join(tmpdir(), 'git-sandbox-'));
  const decoy = makeDecoy(base);
  const before = snapshot(decoy);
  const restore = pretendHook(decoy.dir);
  try {
    const temp = mkdtempSync(path.join(base, 'temp-'));
    const git = initTempRepo(temp);
    writeFileSync(path.join(temp, 'readme.txt'), 'x');
    git('add', '-A');
    git('commit', '-q', '-m', 'without the list');
    git('rm', '-q', 'readme.txt');
    git('commit', '-q', '-m', 'empties the tree');
    assert.equal(
      gitIn(temp)('rev-list', '--count', 'HEAD').trim(),
      '2',
      'the commits land in the temporary repo',
    );
    assert.equal(git('config', '--local', 'user.name').trim(), 'test');
  } finally {
    restore();
  }
  try {
    assert.deepEqual(snapshot(decoy), before);
    assert.equal(decoy.git('config', '--local', '--get', 'core.bare').trim(), 'false');
    assert.equal(decoy.git('config', '--local', '--get', 'user.name').trim(), 'decoy-owner');
    assert.equal(decoy.git('config', '--local', '--get', 'user.email').trim(), 'owner@decoy.invalid');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('cleanGitEnv drops every GIT_* variable and keeps an explicit one on top', () => {
  const env = cleanGitEnv(
    { GIT_DIR: '/explicit/.git' },
    {
      PATH: '/bin',
      GIT_DIR: '/hook/.git',
      GIT_INDEX_FILE: '/hook/index',
      GIT_WORK_TREE: '/hook',
      GIT_CEILING: '',
    },
  );
  assert.deepEqual(env, { PATH: '/bin', GIT_DIR: '/explicit/.git' });
});

test('scrubGitEnv removes the hook variables from this process', () => {
  const restore = pretendHook('/nowhere');
  try {
    const removed = scrubGitEnv();
    for (const key of ['GIT_DIR', 'GIT_INDEX_FILE', 'GIT_PREFIX', 'GIT_WORK_TREE'])
      assert.ok(removed.includes(key), key);
    assert.equal(Object.keys(process.env).filter((key) => key.startsWith('GIT_')).length, 0);
  } finally {
    restore();
  }
});

test('every harness test that runs git in a temporary directory goes through git-sandbox.mjs', () => {
  const dirs = [path.join(root, 'scripts', 'test'), path.join(root, '.claude', 'hooks', 'test')];
  const files = dirs.flatMap((dir) =>
    readdirSync(dir, { recursive: true })
      .map(String)
      .filter((name) => name.endsWith('.mjs') && !name.split(path.sep).includes('fixtures'))
      .map((name) => path.join(dir, name)),
  );
  const runsGit = /\b(?:execFileSync|spawnSync|execFile|spawn)\(\s*['"]git['"]|\bexecSync\(\s*[`'"]git\s/;
  const offenders = files.filter((file) => {
    if (file.endsWith(path.join('lib', 'git-sandbox.mjs')) || file === fileURLToPath(import.meta.url))
      return false;
    const text = readFileSync(file, 'utf8');
    return runsGit.test(text) && /mkdtemp/.test(text) && !text.includes('git-sandbox.mjs');
  });
  assert.deepEqual(
    offenders.map((file) => path.relative(root, file)),
    [],
    'run git in a temporary directory with gitIn/initTempRepo (or cleanGitEnv) from scripts/test/lib/git-sandbox.mjs',
  );
});
