// Proves the stories check (DSY-14) on drawn fixtures, and that the real package passes it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  STATES,
  TOKEN_PAGES,
  checkPackage,
  checkStories,
  exportedComponents,
} from '../lib/design-stories.mjs';

const docs = new Map(TOKEN_PAGES.map((p) => [p, '<TokenTable prefixes={[]} kind="plain" />']));
const allStates = STATES.map((s) => `export const ${s} = {};`).join('\n');
const stories = (name, body = allStates) =>
  new Map([[`${name}.stories.tsx`, `export default { title: 'x' };\n${body}`]]);

test('exports that name components are found, types and lower-case names are not', () => {
  const { names, errors } = exportedComponents(`
    export { Button, Chip as Tag } from './button';
    export type { ButtonProps } from './button';
    export { BREAKPOINTS } from './breakpoints';
    export { type Foo, Switch } from './switch';
    export function Dialog() {}
    // export { Hidden } from './x';
  `);
  assert.deepEqual(errors, []);
  assert.deepEqual(names, ['Button', 'Dialog', 'Switch', 'Tag']);
});

test('a component with every state story passes', () => {
  assert.deepEqual(
    checkStories({ indexText: "export { Button } from './b';", stories: stories('Button'), docs }),
    [],
  );
});

test('an exported component without a stories file fails and is named', () => {
  const errors = checkStories({
    indexText: "export { Button, Chip } from './b';",
    stories: stories('Button'),
    docs,
  });
  assert.equal(errors.length, 1);
  assert.match(errors[0], /Chip is exported .* Chip\.stories\.tsx does not exist/);
});

test('a missing state fails unless a not-applicable line gives a reason', () => {
  const body = allStates.replace('export const Loading = {};', '');
  const failing = checkStories({
    indexText: "export { Chip } from './c';",
    stories: stories('Chip', body),
    docs,
  });
  assert.match(failing[0], /no Loading story/);
  const noReason = checkStories({
    indexText: "export { Chip } from './c';",
    stories: stories('Chip', `${body}\n// not-applicable: Loading —`),
    docs,
  });
  assert.equal(noReason.length, 1);
  const withReason = checkStories({
    indexText: "export { Chip } from './c';",
    stories: stories('Chip', `${body}\n// not-applicable: Loading — a chip never waits`),
    docs,
  });
  assert.deepEqual(withReason, []);
});

test('stories without a default export fail', () => {
  const s = new Map([['Chip.stories.tsx', allStates]]);
  assert.match(
    checkStories({ indexText: "export { Chip } from './c';", stories: s, docs })[0],
    /no default export/,
  );
});

test('export * is refused because the check could not see through it', () => {
  assert.match(checkStories({ indexText: "export * from './x';", stories: new Map(), docs })[0], /export \*/);
});

test('a token group without its page, or a page that does not read tokens.css, fails', () => {
  const missing = new Map(docs);
  missing.delete('type.mdx');
  assert.match(
    checkStories({ indexText: '', stories: new Map(), docs: missing })[0],
    /docs\/type\.mdx does not exist/,
  );
  const hardcoded = new Map(docs).set('colour.mdx', '# Colour\n#fff');
  assert.match(
    checkStories({ indexText: '', stories: new Map(), docs: hardcoded })[0],
    /does not read its values from tokens\.css/,
  );
});

test('the real package passes', () => {
  assert.deepEqual(checkPackage(process.cwd()), []);
});
