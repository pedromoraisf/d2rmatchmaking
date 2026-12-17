// Proves the design-token rule (DSY-03) on drawn fixtures: raw colours and font names fail outside tokens.css, tokens
// pass, and the legacy list only shrinks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  TOKENS_FILE,
  checkAgainstBase,
  checkAgainstLegacy,
  legacyListOnBase,
  findInCss,
  findInScript,
  findRawValues,
  scanTree,
} from '../lib/design-tokens.mjs';

const kinds = (findings) => findings.map((f) => f.kind);

// A git hook exports `GIT_DIR`, `GIT_INDEX_FILE` and other `GIT_*` variables (in a worktree, `GIT_DIR` points at the real
// repository). The tests below run git on scratch repositories, and with those variables a `git init`, `config` or `commit`
// wrote into the real repository instead: it set `core.bare`, a test identity and two commits on the branch being committed
// (2026-12-10, agent-rejoin-fix). Every git call of this file, and of the code it tests, runs without them.
for (const name of Object.keys(process.env).filter((key) => key.startsWith('GIT_'))) {
  Reflect.deleteProperty(process.env, name);
}

test('a hex colour, rgb(), hsl() and a named colour in CSS are raw colours', () => {
  assert.deepEqual(kinds(findInCss('a { color: #fff; }')), ['colour']);
  assert.deepEqual(kinds(findInCss('a { background: rgba(0, 0, 0, 0.2); }')), ['colour']);
  assert.deepEqual(kinds(findInCss('a { border: 1px solid hsl(10 20% 30%); }')), ['colour']);
  assert.deepEqual(kinds(findInCss('a { color: red; }')), ['colour']);
  assert.deepEqual(kinds(findInCss('a { box-shadow: 0 0 4px black; }')), ['colour']);
});

test('a custom property that defines a raw colour outside tokens.css is refused', () => {
  assert.deepEqual(kinds(findInCss(':root { --mine: #123456; }')), ['colour']);
});

test('tokens, transparent, currentColor and gradients of tokens pass', () => {
  const css = `
    a { color: var(--color-text); background: transparent; border: var(--border-width) solid currentColor; }
    b { background: linear-gradient(180deg, var(--color-panel), transparent); }
    c { background: color-mix(in srgb, var(--dc) 14%, transparent); }
    d { background: url(#gradient); margin: 0 }
    e { content: "red"; animation-name: red; }
  `;
  assert.deepEqual(findInCss(css), []);
});

test('a font-family that is not a token is refused; a token or inherit passes', () => {
  assert.deepEqual(kinds(findInCss("a { font-family: 'Cinzel', serif; }")), ['font-family']);
  assert.deepEqual(kinds(findInCss('a { font-family: Arial; }')), ['font-family']);
  assert.deepEqual(findInCss('a { font-family: var(--font-body); }'), []);
  assert.deepEqual(findInCss('a { font-family: inherit; }'), []);
});

test('comments are ignored and the line is reported', () => {
  const findings = findInCss('/* color: #fff; */\n\na { color: #abc; }');
  assert.equal(findings.length, 1);
  assert.equal(findings[0].line, 3);
});

test('an inline style in TSX with a raw colour or font is refused', () => {
  assert.deepEqual(kinds(findInScript('const s = { color: "#d6b46c" };')), ['colour']);
  assert.deepEqual(kinds(findInScript("const s = { border: '1px solid rgb(1, 2, 3)' };")), ['colour']);
  assert.deepEqual(kinds(findInScript("const s = { color: 'red' };")), ['colour']);
  assert.deepEqual(kinds(findInScript("const s = { fontFamily: 'Cinzel' };")), ['font-family']);
});

test('a token reference, an id selector and a comment in TSX pass', () => {
  const tsx = `
    const s = { color: 'var(--color-text)', fontFamily: 'var(--font-body)' };
    const sample = { fontFamily: token };
    const el = document.querySelector('#root');
    const ids = ['#a-b-c-d-e'];
    // color: '#fff'
  `;
  assert.deepEqual(findInScript(tsx), []);
});

test('tokens.css is the one file allowed to hold raw values', () => {
  assert.deepEqual(findRawValues(TOKENS_FILE, ':root { --c: #fff; font-family: Cinzel; }'), []);
  assert.equal(findRawValues('packages/design-system/src/x.module.css', 'a { color: #fff; }').length, 1);
});

test('the legacy list: a new offender, a clean listed file and a longer list all fail', () => {
  const offender = new Map([['apps/web/src/new.css', [{ line: 2, kind: 'colour', text: 'color: #fff' }]]]);
  const legacy = { ceiling: 1, files: ['apps/web/src/old.css'] };
  const errors = checkAgainstLegacy(offender, legacy);
  assert.equal(errors.length, 2);
  assert.match(errors[0], /new\.css:2 raw colour outside tokens\.css/);
  assert.match(errors[1], /old\.css is clean/);
  const longer = checkAgainstLegacy(
    new Map([
      ['a.css', [{ line: 1, kind: 'colour', text: 'x' }]],
      ['b.css', [{ line: 1, kind: 'colour', text: 'x' }]],
    ]),
    {
      ceiling: 1,
      files: ['a.css', 'b.css'],
    },
  );
  assert.equal(longer.length, 1);
  assert.match(longer[0], /above its ceiling of 1/);
  assert.deepEqual(checkAgainstLegacy(new Map(), { ceiling: 0, files: [] }), []);
});

test('the repository passes with its committed legacy list, and the list stays under its ceiling', () => {
  const legacy = JSON.parse(readFileSync(new URL('../design/token-legacy.json', import.meta.url), 'utf8'));
  assert.deepEqual(checkAgainstLegacy(scanTree(process.cwd()), legacy), []);
  assert.ok(legacy.files.length <= legacy.ceiling);
});

test('the command exits 0 on the repository', () => {
  execFileSync(process.execPath, ['scripts/design/check-tokens.mjs'], { encoding: 'utf8' });
});

test('against the base: a file may leave the list, a new file or a higher ceiling fails', () => {
  const base = { ceiling: 3, files: ['a.css', 'b.css', 'c.css'] };
  assert.deepEqual(checkAgainstBase({ ceiling: 2, files: ['a.css', 'b.css'] }, base), []);
  assert.deepEqual(checkAgainstBase(base, base), []);
  // One edit that adds a file and raises the ceiling together passes the file's own check and fails here.
  const grew = checkAgainstBase({ ceiling: 4, files: ['a.css', 'b.css', 'c.css', 'd.css'] }, base);
  assert.equal(grew.length, 2);
  assert.match(grew[0], /d\.css joined the legacy list/);
  assert.match(grew[1], /ceiling rose from 3 to 4/);
  // A new file under an unchanged ceiling (another one left) is still a join.
  assert.match(checkAgainstBase({ ceiling: 3, files: ['a.css', 'd.css'] }, base)[0], /d\.css joined/);
});

test('--base compares with the list on a ref, and an unreadable ref fails instead of passing', () => {
  const run = (...args) =>
    spawnSync(process.execPath, ['scripts/design/check-tokens.mjs', ...args], { encoding: 'utf8' });
  const head = run('--base', 'HEAD');
  assert.equal(head.status, 0, head.stderr);
  const missing = run('--base', 'refs/remotes/origin/no-such-branch');
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /cannot read the legacy list on the base/);
  assert.equal(run('--base').status, 1);
});

test('the scan reaches .storybook and folders named test or fixtures, and skips only test files', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'tokens-'));
  try {
    const write = (file, text) => {
      mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      writeFileSync(path.join(root, file), text);
    };
    write('packages/design-system/.storybook/preview.css', 'body { color: #fff; }');
    write('apps/web/src/test/fake.css', 'a { background: rgb(1, 2, 3); }');
    write('apps/web/src/fixtures/card.tsx', "export const s = { color: '#abcdef' };");
    write('apps/web/src/app/App.test.tsx', "export const s = { color: '#123456' };");
    write('apps/web/src/app/clean.css', 'a { color: var(--color-text); }');
    write('packages/design-system/dist/out.css', 'a { color: #000; }');
    const found = [...scanTree(root).keys()].sort();
    assert.deepEqual(found, [
      'apps/web/src/fixtures/card.tsx',
      'apps/web/src/test/fake.css',
      'packages/design-system/.storybook/preview.css',
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a base list without a numeric ceiling or a files list fails instead of passing silently', () => {
  const legacy = { ceiling: 3, files: ['a.css'] };
  for (const base of [
    { files: ['a.css'] },
    { ceiling: '3', files: ['a.css'] },
    { ceiling: null, files: ['a.css'] },
    { ceiling: Number.NaN, files: [] },
    { ceiling: 3 },
    { ceiling: 3, files: 'a.css' },
    null,
  ]) {
    const errors = checkAgainstBase(legacy, base);
    assert.equal(errors.length, 1, JSON.stringify(base));
    assert.match(errors[0], /cannot be compared/);
  }
  assert.match(
    checkAgainstBase({ files: [] }, { ceiling: 3, files: [] })[0],
    /the legacy list has no numeric/,
  );
});

test('the legacy list on a base: a commit without the file introduces it; a missing ref or any git error fails', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'legacy-base-'));
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: 'pipe' });
  try {
    git('init', '-q', '-b', 'main');
    git('config', 'user.email', 'test@example.com');
    git('config', 'user.name', 'test');
    git('config', 'commit.gpgsign', 'false');
    writeFileSync(path.join(dir, 'readme.txt'), 'x');
    git('add', '-A');
    git('commit', '-q', '-m', 'without the list');
    assert.equal(legacyListOnBase(dir, 'HEAD'), null);
    mkdirSync(path.join(dir, 'scripts', 'design'), { recursive: true });
    const list = JSON.stringify({ ceiling: 2, files: ['a.css', 'b.css'] });
    writeFileSync(path.join(dir, 'scripts', 'design', 'token-legacy.json'), list);
    git('add', '-A');
    git('commit', '-q', '-m', 'with the list');
    assert.equal(legacyListOnBase(dir, 'HEAD'), list);
    assert.equal(legacyListOnBase(dir, 'HEAD~1'), null);
    assert.throws(() => legacyListOnBase(dir, 'refs/remotes/origin/no-such-branch'));
    assert.throws(() => legacyListOnBase(dir, 'HEAD:readme.txt'), 'a blob is not a base commit');
    assert.throws(() => legacyListOnBase(path.join(dir, 'not-a-repo'), 'HEAD'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('--base on a commit without the list prints the introduction line and still checks the ceiling and the tree', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'legacy-intro-'));
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: 'pipe' });
  try {
    git('init', '-q', '-b', 'main');
    git('config', 'user.email', 'test@example.com');
    git('config', 'user.name', 'test');
    git('config', 'commit.gpgsign', 'false');
    writeFileSync(path.join(dir, 'readme.txt'), 'x');
    git('add', '-A');
    git('commit', '-q', '-m', 'without the list');
    const ref = git('rev-parse', 'HEAD').trim();
    const run = (base) =>
      spawnSync(process.execPath, [path.resolve('scripts/design/check-tokens.mjs'), '--base', base], {
        cwd: path.resolve('.'),
        encoding: 'utf8',
        env: { ...process.env, GIT_DIR: path.join(dir, '.git') },
      });
    const introduced = run(ref);
    assert.equal(introduced.status, 0, introduced.stderr);
    assert.match(introduced.stdout, /has no legacy list yet: this branch introduces it/);
    assert.match(introduced.stdout, /check-tokens: OK/);
    assert.equal(run('refs/remotes/origin/no-such-branch').status, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
