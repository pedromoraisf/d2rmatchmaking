#!/usr/bin/env node
// Fails on a raw colour or font-family outside packages/design-system/tokens.css (ADR 041, DSY-03). Files that still
// hold raw values are listed in scripts/design/token-legacy.json, a list that can only shrink.
// Usage: node scripts/design/check-tokens.mjs [--list] [--base <git ref>]
//   --list         prints the files that currently have raw values
//   --base <ref>   also compares the legacy list with the one on <ref> (the pull request's base): a file that joined it, or a
//                  ceiling that rose, fails. The ref must be fetched (CI: `git fetch --depth=1 origin <base>`); a ref that
//                  cannot be read fails the check, so a shallow clone never turns the rule into a silent pass.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkAgainstBase, checkAgainstLegacy, scanTree } from '../lib/design-tokens.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const offenders = scanTree(root);
if (process.argv.includes('--list')) {
  for (const [file, findings] of offenders) process.stdout.write(`${file} (${findings.length})\n`);
  process.exit(0);
}
const legacy = JSON.parse(readFileSync(path.join(root, 'scripts', 'design', 'token-legacy.json'), 'utf8'));
const errors = checkAgainstLegacy(offenders, legacy);
const baseAt = process.argv.indexOf('--base');
if (baseAt !== -1) {
  const ref = process.argv[baseAt + 1];
  try {
    if (ref === undefined) throw new Error('--base needs a git ref');
    const text = execFileSync('git', ['show', `${ref}:scripts/design/token-legacy.json`], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    errors.push(...checkAgainstBase(legacy, JSON.parse(text)));
  } catch (error) {
    errors.push(
      `cannot read the legacy list on the base "${ref}" (${String(error.message).split('\n')[0]}); fetch it first: git fetch --depth=1 origin <branch>`,
    );
  }
}
if (errors.length > 0) {
  console.error(`check-tokens: ${errors.length} problem(s)`);
  for (const e of errors) console.error(`  ✗ ${e}`);
  process.exit(1);
}
console.log(`check-tokens: OK (${offenders.size} legacy file(s) with raw values, ceiling ${legacy.ceiling})`);
