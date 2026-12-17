// The harness check of the design system's documentation (ADR 041, DSY-10, DSY-11, DSY-14): every component the package
// exports has a stories file, each stories file covers every state or says why one does not apply, and every token group
// has a documentation page that reads its values from tokens.css.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';

export const PACKAGE = 'packages/design-system';
/** The documentation page of each token group: file under docs/, in the order of the Storybook sidebar. */
export const TOKEN_PAGES = ['colour.mdx', 'type.mdx', 'spacing-radius.mdx', 'border-motion.mdx'];
/** The states every component's stories cover (DSY-11), as story export names. */
export const STATES = ['Default', 'Hover', 'Focus', 'Disabled', 'Loading', 'Empty', 'LongText', 'PtBr'];

/** Runtime exports of src/index.ts that name a component (capitalised, not `export type`). */
export function exportedComponents(indexText) {
  const text = indexText.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  const names = new Set();
  const errors = [];
  if (/export\s+\*/.test(text))
    errors.push('src/index.ts uses `export *`; name each export so the stories check can see it.');
  for (const m of text.matchAll(/export\s+(?!type\b)\{([^}]*)\}/g)) {
    for (const part of m[1].split(',')) {
      const spec = part.trim();
      if (!spec || /^type\s/.test(spec)) continue;
      const name = spec
        .split(/\s+as\s+/)
        .pop()
        .trim();
      if (/^[A-Z]\w*[a-z]/.test(name)) names.add(name);
    }
  }
  for (const m of text.matchAll(/export\s+(?:const|function|class)\s+([A-Z]\w*[a-z]\w*)/g)) names.add(m[1]);
  return { names: [...names].sort(), errors };
}

/**
 * @param {{ indexText: string, stories: Map<string, string>, docs: Map<string, string> }} input
 *   stories: `<Name>.stories.tsx` file name → text; docs: file name under docs/ → text
 * @returns {string[]} errors
 */
export function checkStories({ indexText, stories, docs }) {
  const { names, errors } = exportedComponents(indexText);
  for (const name of names) {
    const file = `${name}.stories.tsx`;
    const text = stories.get(file);
    if (text === undefined) {
      errors.push(`${name} is exported from the package but ${file} does not exist.`);
      continue;
    }
    if (!/export\s+default\b/.test(text)) errors.push(`${file} has no default export (the Storybook meta).`);
    for (const state of STATES) {
      const story = new RegExp(`export\\s+const\\s+${state}\\b`).test(text);
      const skipped = new RegExp(`//\\s*not-applicable:\\s*${state}\\s*[—-]\\s*\\S`).test(text);
      if (!story && !skipped) {
        errors.push(`${file} has no ${state} story and no "// not-applicable: ${state} — <reason>" line.`);
      }
    }
  }
  for (const page of TOKEN_PAGES) {
    const text = docs.get(page);
    if (text === undefined) errors.push(`token documentation page docs/${page} does not exist.`);
    else if (!text.includes('<TokenTable'))
      errors.push(`docs/${page} does not read its values from tokens.css (<TokenTable>).`);
  }
  return errors;
}

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) yield* walk(full);
    else yield full;
  }
}

/** Reads the package from disk and checks it. */
export function checkPackage(root) {
  const base = path.join(root, PACKAGE);
  const stories = new Map();
  const srcDir = path.join(base, 'src');
  if (existsSync(srcDir)) {
    for (const file of walk(srcDir)) {
      if (file.endsWith('.stories.tsx')) stories.set(path.basename(file), readFileSync(file, 'utf8'));
    }
  }
  const docs = new Map();
  const docsDir = path.join(base, 'docs');
  if (existsSync(docsDir))
    for (const name of readdirSync(docsDir)) docs.set(name, readFileSync(path.join(docsDir, name), 'utf8'));
  const indexFile = path.join(srcDir, 'index.ts');
  return checkStories({
    indexText: existsSync(indexFile) ? readFileSync(indexFile, 'utf8') : '',
    stories,
    docs,
  });
}
