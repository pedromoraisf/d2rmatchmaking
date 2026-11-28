#!/usr/bin/env node
// Fails on a raw colour or font-family outside packages/design-system/tokens.css (ADR 041, DSY-03). Files that still
// hold raw values are listed in scripts/design/token-legacy.json, a list that can only shrink.
// Usage: node scripts/design/check-tokens.mjs [--list]   (--list prints the files that currently have raw values)
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkAgainstLegacy, scanTree } from '../lib/design-tokens.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const offenders = scanTree(root);
if (process.argv.includes('--list')) {
  for (const [file, findings] of offenders) process.stdout.write(`${file} (${findings.length})\n`);
  process.exit(0);
}
const legacy = JSON.parse(readFileSync(path.join(root, 'scripts', 'design', 'token-legacy.json'), 'utf8'));
const errors = checkAgainstLegacy(offenders, legacy);
if (errors.length > 0) {
  console.error(`check-tokens: ${errors.length} problem(s)`);
  for (const e of errors) console.error(`  ✗ ${e}`);
  process.exit(1);
}
console.log(`check-tokens: OK (${offenders.size} legacy file(s) with raw values, ceiling ${legacy.ceiling})`);
