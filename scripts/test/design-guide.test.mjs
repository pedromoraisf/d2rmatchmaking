// The design system's usage guide (DSY-18): it names every script of the package, every check and the flows a contributor
// needs, and AGENTS.md lists the commands. A script added without a line in the guide fails here.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const root = process.cwd();
const read = (...parts) => readFileSync(path.join(root, ...parts), 'utf8');
const guide = read('docs', 'engineering', 'design-system.md');
const scripts = Object.keys(JSON.parse(read('packages', 'design-system', 'package.json')).scripts);

test('the guide names every script of the package', () => {
  for (const script of scripts) {
    assert.ok(
      guide.includes(script),
      `docs/engineering/design-system.md does not mention the script "${script}"`,
    );
  }
});

test('the guide names the checks, the baseline flow, the consumer setup and the fonts', () => {
  for (const wanted of [
    'check-tokens.mjs',
    'check-stories.mjs',
    'site-artifact.mjs',
    'token-legacy.json',
    '--base',
    'visual-actual',
    'visual-baselines',
    'update-baselines',
    'gh run download',
    'css-modules.d.ts',
    'resolve.dedupe',
    'Nunito Sans',
    'sync-fonts',
    'not-applicable',
    'contrast.ts',
    'data-story-hover',
    'design-system-is-leaf',
    '/design-system/',
  ]) {
    assert.ok(guide.includes(wanted), `the guide does not mention "${wanted}"`);
  }
});

test('the guide says a missing baseline is a failure and that baselines come from CI', () => {
  assert.match(guide, /missing baseline is a failure/u);
  assert.match(guide, /never made on a developer machine or in a cloud session/u);
});

test('AGENTS.md lists the design system commands and the guide, and the testing guide points to it', () => {
  const agents = read('AGENTS.md');
  for (const wanted of [
    'storybook:build',
    'test:stories',
    'test:visual',
    'check-tokens.mjs',
    'check-stories.mjs',
    'design-system.md',
  ]) {
    assert.ok(agents.includes(wanted), `AGENTS.md does not list ${wanted}`);
  }
  assert.ok(read('docs', 'engineering', 'testing.md').includes('design-system.md'));
});

test('every file the guide links to exists', () => {
  for (const [, target] of guide.matchAll(/\]\(([^)#]+)(?:#[^)]*)?\)/g)) {
    if (/^https?:/.test(target)) continue;
    assert.doesNotThrow(
      () => readFileSync(path.join(root, 'docs', 'engineering', target)),
      `${target} does not exist`,
    );
  }
});
