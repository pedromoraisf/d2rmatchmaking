// The site artifact carries the design system's Storybook (DSY-15): drawn fixtures for the rules, and the stage that builds it.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { parse } from 'yaml';
import { checkSiteArtifact, externalLoads } from '../lib/site-artifact.mjs';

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
  'design-system/nunito-sans-regular.woff2',
  'design-system/favicon.svg',
];
const check = (files, headers = HEADERS, texts = {}) =>
  checkSiteArtifact(files, (file) => texts[file] ?? headers);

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

test("Storybook's own Nunito Sans is the only font besides the three families; any other family, or a non-woff2 file, fails", () => {
  assert.deepEqual(check(good), []);
  const other = check([...good, 'design-system/assets/inter-latin-400.woff2']);
  assert.equal(other.length, 1);
  assert.match(other[0], /inter-latin-400\.woff2: a font that is neither one of the three families/);
  assert.equal(check([...good, 'design-system/assets/cinzel-latin-500.woff']).length, 1);
  assert.equal(check([...good, 'design-system/assets/cinzel-latin-500.ttf']).length, 1);
});

test('nothing the built Storybook loads names another host (no request leaves the origin)', () => {
  const html =
    '<html><head><link rel="stylesheet" href="./a.css"><script src="https://cdn.example/x.js"></script></head></html>';
  assert.deepEqual(externalLoads('a.html', html), ['https://cdn.example/x.js']);
  assert.deepEqual(
    externalLoads('a.html', '<a href="https://storybook.js.org/docs">docs</a><script src="./x.js"></script>'),
    [],
  );
  assert.deepEqual(
    externalLoads(
      'a.css',
      "@font-face { src: url('https://fonts.gstatic.com/a.woff2') } a { background: url(./b.svg) }",
    ),
    ['https://fonts.gstatic.com/a.woff2'],
  );
  assert.deepEqual(externalLoads('a.css', '@import "https://fonts.googleapis.com/css2?family=X";'), [
    'https://fonts.googleapis.com/css2?family=X',
  ]);
  assert.deepEqual(
    externalLoads('a.js', 'const f = "https://cdn.example/font.woff2"; import("https://cdn.example/m.mjs");'),
    ['https://cdn.example/font.woff2', 'https://cdn.example/m.mjs'],
  );
  // A documentation link or a library's own URL in a string is a link, not a load.
  assert.deepEqual(
    externalLoads(
      'a.js',
      'const docs = "https://storybook.js.org/docs/writing-stories"; // https://github.com/FezVrasta/popper.js',
    ),
    [],
  );
  const files = [...good, 'design-system/assets/preview.js', 'design-system/assets/preview.css'];
  const problems = check(files, HEADERS, {
    'design-system/assets/preview.js': 'import("https://cdn.example/m.mjs")',
    'design-system/assets/preview.css': "@import url('https://fonts.googleapis.com/css2?family=Inter');",
  });
  assert.equal(problems.length, 2);
  assert.ok(problems.every((p) => /loads https:\/\/.* from another host/.test(p)));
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
