// DSY-17: the site, the agent window and the design system run on one React. The package is consumed as source, so a
// second copy would break hooks ("invalid hook call"). Three things keep it one copy: the same version range in the three
// package.json files, the same resolved react from each of them, and Vite's dedupe in both apps.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const root = process.cwd();
const packages = ['apps/web', 'apps/agent', 'packages/design-system'];
const manifest = (dir) => JSON.parse(readFileSync(path.join(root, dir, 'package.json'), 'utf8'));
const resolveReact = (dir, name) =>
  realpathSync(createRequire(path.join(root, dir, 'package.json')).resolve(`${name}/package.json`));

for (const name of ['react', 'react-dom']) {
  test(`${name}: one version range in the site, the agent window and the design system`, () => {
    const ranges = packages.map((dir) => manifest(dir).dependencies?.[name]);
    assert.ok(
      ranges.every((r) => typeof r === 'string'),
      `${name} is a dependency of all three: ${ranges}`,
    );
    assert.equal(new Set(ranges).size, 1, `${name} ranges differ: ${ranges}`);
  });

  test(`${name}: each resolves to the same installed copy`, () => {
    const paths = packages.map((dir) => resolveReact(dir, name));
    assert.equal(new Set(paths).size, 1, `${name} resolves to several copies: ${paths}`);
  });
}

test('both apps tell Vite to dedupe react and react-dom', () => {
  for (const app of ['apps/web', 'apps/agent']) {
    const config = readFileSync(path.join(root, app, 'vite.config.ts'), 'utf8');
    assert.match(config, /dedupe:\s*\[\s*'react',\s*'react-dom'\s*\]/, `${app}/vite.config.ts`);
  }
});
