// A visual baseline is named after its story id (DSY-13), and check-images refuses a file name that says "capture", "print",
// "screenshot" or "maintainer". So no story may be named so that its baseline would be refused: rename the story, never the
// rule. The ids are derived from the stories' own files the way Storybook derives them (title and export name, kebab-cased).
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { checkImages } from '../check-images.mjs';

const root = process.cwd();
const src = path.join(root, 'packages', 'design-system', 'src');
const BASELINES = 'packages/design-system/visual/__screenshots__';

const kebab = (text) =>
  text
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase();

function storyFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return storyFiles(full);
    return name.endsWith('.stories.tsx') ? [full] : [];
  });
}

function storyIds(file) {
  const text = readFileSync(file, 'utf8');
  const title = /title:\s*'([^']+)'/.exec(text)?.[1];
  assert.ok(title, `${file} has a title`);
  return [...text.matchAll(/^export const (\w+)\b/gm)].map((m) => `${kebab(title)}--${kebab(m[1])}`);
}

test('the story ids are derived the way Storybook does (a known one)', () => {
  const ids = storyIds(path.join(src, 'button', 'Button.stories.tsx'));
  assert.ok(ids.includes('components-button--pt-br'), ids.join(', '));
  assert.ok(ids.includes('components-button--long-text'));
});

test('no story would produce a baseline file name that check-images refuses', () => {
  const ids = storyFiles(src).flatMap(storyIds);
  assert.ok(ids.length >= 90, `found ${ids.length} stories`);
  for (const project of ['desktop', 'phone']) {
    const files = ids.map((id) => `${BASELINES}/${project}/${id}.png`);
    assert.deepEqual(
      checkImages(files, () => 1),
      [],
      'rename the story, not the rule',
    );
  }
});
