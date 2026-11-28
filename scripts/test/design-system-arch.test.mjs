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
const fixture = path.join(here, 'fixtures', 'arch-design-system', 'imports-app');

test('design-system-is-leaf: a package file importing an app fails with exactly that rule', () => {
  const run = (type) =>
    spawnSync(process.execPath, [depcruise, '--config', config, '--output-type', type, 'apps', 'packages'], {
      cwd: fixture,
      encoding: 'utf8',
    });
  assert.notEqual(run('err').status, 0, 'the fixture must fail the architecture check');
  const report = JSON.parse(run('json').stdout);
  const names = report.summary.violations.filter((v) => v.rule.severity === 'error').map((v) => v.rule.name);
  assert.deepEqual([...new Set(names)], ['design-system-is-leaf']);
});
