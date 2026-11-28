// The site artifact carries the design system's Storybook (DSY-15): drawn fixtures for the rules, and the stage that builds it.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { parse } from 'yaml';
import { checkSiteArtifact } from '../lib/site-artifact.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const HEADERS = '/design-system/*\n  X-Robots-Tag: noindex\n';
const good = [
  'index.html',
  '_headers',
  'assets/index-abc.js',
  'design-system/index.html',
  'design-system/iframe.html',
  'design-system/index.json',
  'design-system/assets/cinzel-latin-500-AbC.woff2',
  'design-system/assets/alegreya-sans-latin-400-AbC.woff2',
  'design-system/assets/saira-condensed-latin-500-AbC.woff2',
  'design-system/favicon.svg',
];
const check = (files, headers = HEADERS) => checkSiteArtifact(files, () => headers);

test('a site with the Storybook, its fonts and the noindex header passes', () => {
  assert.deepEqual(check(good), []);
});

test('a site without the Storybook pages fails and names each missing page', () => {
  const problems = check(good.filter((f) => !f.startsWith('design-system/')));
  assert.ok(problems.some((p) => p.startsWith('design-system/index.html is missing')));
  assert.ok(problems.some((p) => p.startsWith('design-system/iframe.html is missing')));
});

test('a Storybook without one of the three font families fails', () => {
  const problems = check(good.filter((f) => !f.includes('saira-condensed')));
  assert.deepEqual(problems, ['the Storybook carries no saira-condensed font file']);
});

test('an image or a video inside the Storybook fails; the same file elsewhere in the site is not this rule', () => {
  assert.equal(check([...good, 'design-system/assets/hero.png']).length, 1);
  assert.equal(check([...good, 'design-system/assets/clip.webm']).length, 1);
  assert.deepEqual(check([...good, 'assets/logo.png']), []);
});

test('no _headers, or a _headers without the noindex rule for /design-system/*, fails', () => {
  assert.match(check(good.filter((f) => f !== '_headers'))[0], /_headers is missing/);
  assert.match(check(good, '/other/*\n  X-Robots-Tag: noindex\n')[0], /no "X-Robots-Tag: noindex" rule/);
  assert.match(
    check(good, '/design-system/*\n  Cache-Control: no-store\n')[0],
    /no "X-Robots-Tag: noindex" rule/,
  );
});

test('the committed _headers of the site has the rule', () => {
  const headers = readFileSync(path.join(root, 'apps', 'web', 'public', '_headers'), 'utf8');
  assert.deepEqual(check(good, headers), []);
});

test('stage-build builds the Storybook into the site and checks the artifact, for the site only, after the site build', () => {
  const workflow = parse(readFileSync(path.join(root, '.github', 'workflows', 'stage-build.yml'), 'utf8'));
  const steps = workflow.jobs.build.steps;
  const at = (fragment) => steps.findIndex((s) => typeof s.run === 'string' && s.run.includes(fragment));
  const site = at('@d2rmm/web build');
  const storybook = at('storybook build -o ../../apps/web/dist/design-system');
  const artifact = at('scripts/delivery/site-artifact.mjs apps/web/dist');
  assert.ok(
    site >= 0 && storybook > site && artifact > storybook,
    'site build, then Storybook, then the check',
  );
  assert.equal(steps[storybook].if, "inputs.app == 'site'");
  assert.equal(steps[artifact].if, "inputs.app == 'site'");
});
