#!/usr/bin/env node
// Fails when a component exported from packages/design-system has no stories, when its stories skip a state without
// saying why, or when a token group has no documentation page (ADR 041, DSY-10, DSY-11, DSY-14).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPackage } from '../lib/design-stories.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const errors = checkPackage(root);
if (errors.length > 0) {
  console.error(`check-stories: ${errors.length} problem(s)`);
  for (const e of errors) console.error(`  ✗ ${e}`);
  process.exit(1);
}
console.log('check-stories: OK');
