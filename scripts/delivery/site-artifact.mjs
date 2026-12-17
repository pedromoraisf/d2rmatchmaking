#!/usr/bin/env node
// Checks the built site before it is uploaded (stage-build): the design system's Storybook is inside it, with its noindex
// header and its fonts, and carries no image (DSY-15). Usage: node scripts/delivery/site-artifact.mjs <dist folder>
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkSiteDist } from '../lib/site-artifact.mjs';

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const dir = path.resolve(process.argv[2] ?? 'apps/web/dist');
  const problems = checkSiteDist(dir);
  if (problems.length > 0) {
    console.error(`site-artifact: ${problems.length} problem(s) in ${dir}`);
    for (const problem of problems) console.error(`  ✗ ${problem}`);
    process.exit(1);
  }
  console.log('site-artifact: OK');
}
