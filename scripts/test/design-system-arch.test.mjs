// Proves the design-system-is-leaf rule of .dependency-cruiser.cjs (ADR 041, DSY-17): the package imports nothing from
// apps/ or another workspace package. The fixture mirrors apps/ and packages/ and is scanned as the working directory.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const config = path.join(root, '.dependency-cruiser.cjs');
const depcruise = path.join(root, 'node_modules', 'dependency-cruiser', 'bin', 'dependency-cruiser.mjs');

const cruise = (name, type) =>
  spawnSync(process.execPath, [depcruise, '--config', config, '--output-type', type, 'apps', 'packages'], {
    cwd: path.join(here, 'fixtures', 'arch-design-system', name),
    encoding: 'utf8',
  });
const errorRules = (name) => {
  const report = JSON.parse(cruise(name, 'json').stdout);
  return [
    ...new Set(report.summary.violations.filter((v) => v.rule.severity === 'error').map((v) => v.rule.name)),
  ];
};

for (const [name, why] of [
  ['imports-app', 'a package file importing an app'],
  ['story-imports-app', 'a story importing an app'],
  ['config-in-src', 'a config file under src importing an app (the exemption is the package root only)'],
]) {
  test(`design-system-is-leaf: ${why} fails with exactly that rule`, () => {
    assert.notEqual(cruise(name, 'err').status, 0, `${name} must fail the architecture check`);
    assert.deepEqual(errorRules(name), ['design-system-is-leaf']);
  });
}

test('design-system-is-leaf: the package-root eslint.config.mjs may extend the shared presets', () => {
  assert.equal(cruise('root-config-ok', 'err').status, 0);
  assert.deepEqual(errorRules('root-config-ok'), []);
});
