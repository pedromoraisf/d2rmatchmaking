import { describe, expect, it } from 'vitest';
import { BREAKPOINTS } from './breakpoints.ts';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { resolveToken, rootTokens, tokensCss } from './test-support/tokens.ts';

const tokens = rootTokens();
const names = [...tokens.keys()];

describe('tokens.css (DSY-01)', () => {
  it('holds the approved palette', () => {
    const palette: Record<string, string> = {
      '--color-ground': '#070504',
      '--color-panel': '#110d0a',
      '--color-bronze': '#6b5230',
      '--color-gold': '#e3b866',
      '--color-bone': '#efe6d2',
      '--color-blood': '#c8281e',
      '--color-ember': '#ff6a2b',
      '--color-verified': '#7bd88f',
    };
    for (const [name, value] of Object.entries(palette)) expect(tokens.get(name)).toBe(value);
  });

  it.each([
    'color',
    'font',
    'text',
    'weight',
    'leading',
    'space',
    'radius',
    'border',
    'duration',
    'easing',
    'z',
  ])('has a %s group', (group) => {
    expect(names.some((n) => n.startsWith(`--${group}-`))).toBe(true);
  });

  it('names the three font families, in one place', () => {
    expect(resolveToken('--font-display')).toContain("'Cinzel'");
    expect(resolveToken('--font-body')).toContain("'Alegreya Sans'");
    expect(resolveToken('--font-numeric')).toContain("'Saira Condensed'");
  });

  it('declares one dark theme', () => {
    expect(tokensCss()).toContain('color-scheme: dark');
    expect(tokensCss()).not.toMatch(/prefers-color-scheme/);
  });

  it('collapses every duration to zero under prefers-reduced-motion', () => {
    const reduced = /@media \(prefers-reduced-motion: reduce\)\s*\{\s*:root\s*\{([\s\S]*?)\}/.exec(
      tokensCss(),
    );
    expect(reduced).not.toBeNull();
    const body = reduced?.[1] ?? '';
    for (const name of names.filter((n) => n.startsWith('--duration-'))) {
      expect(body).toMatch(new RegExp(`${name}:\\s*0ms;`));
    }
  });

  it('keeps the breakpoint constants equal to the tokens', () => {
    expect(tokens.get('--breakpoint-phone')).toBe(BREAKPOINTS.phone);
    expect(tokens.get('--breakpoint-tablet')).toBe(BREAKPOINTS.tablet);
  });

  it('resolves every role token to a palette value', () => {
    for (const name of names.filter((n) => tokens.get(n)?.startsWith('var('))) {
      expect(resolveToken(name)).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it("uses only the two breakpoints in the components' media queries (DSY-09)", () => {
    const modules = (dir: string): string[] =>
      readdirSync(dir).flatMap((name) => {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) return modules(path);
        return name.endsWith('.module.css') ? [path] : [];
      });
    const allowed = [BREAKPOINTS.phone, BREAKPOINTS.tablet];
    for (const file of modules(import.meta.dirname)) {
      const widths = [
        ...readFileSync(file, 'utf8').matchAll(/@media[^{]*\((?:min|max)-width:\s*([^)]+)\)/g),
      ].map((m) => (m[1] ?? '').trim());
      for (const width of widths) expect(allowed, `${file} uses ${width}`).toContain(width);
    }
  });
});
