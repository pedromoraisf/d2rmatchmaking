import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** The text of tokens.css, the one file that holds design values (test support, not exported). */
export const tokensCssPath = join(import.meta.dirname, '..', '..', 'tokens.css');
export const tokensCss = (): string => readFileSync(tokensCssPath, 'utf8');

/** Custom properties declared in the first `:root` block (outside media queries), in file order. */
export function rootTokens(css: string = tokensCss()): Map<string, string> {
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const block = /^:root\s*\{([\s\S]*?)^\}/m.exec(withoutComments);
  const map = new Map<string, string>();
  for (const m of (block?.[1] ?? '').matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g))
    map.set(m[1] ?? '', (m[2] ?? '').trim());
  return map;
}

/** A token's value with `var(--other)` references resolved. */
export function resolveToken(name: string, tokens: Map<string, string> = rootTokens()): string {
  const value = tokens.get(name);
  if (value === undefined) throw new Error(`unknown token ${name}`);
  const ref = /^var\((--[\w-]+)\)$/.exec(value);
  return ref ? resolveToken(ref[1] ?? '', tokens) : value;
}
