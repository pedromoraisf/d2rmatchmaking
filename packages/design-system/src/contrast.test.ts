/// <reference types="vite/client" />
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { failures, luminance, MINIMUM, ratio, uncoveredTokens, type ContrastManifest } from './contrast.ts';
import { resolveToken, rootTokens } from './test-support/tokens.ts';

const tokens = rootTokens();
const colourOf = (token: string): string => resolveToken(token, tokens);

const srcDir = import.meta.dirname;
const manifests = Object.entries(
  import.meta.glob<{ manifest: ContrastManifest }>('./*/contrast.ts', { eager: true }),
).map(([file, mod]) => ({ file, manifest: mod.manifest }));

function modules(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return modules(path);
    return name.endsWith('.module.css') ? [path] : [];
  });
}

describe('WCAG arithmetic', () => {
  it('measures black on white as 21:1 and a colour on itself as 1:1', () => {
    expect(ratio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(ratio('#efe6d2', '#efe6d2')).toBeCloseTo(1, 5);
    expect(luminance('#ffffff')).toBeCloseTo(1, 5);
  });

  it('uses 4.5 for text and 3 for large text and marks', () => {
    expect(MINIMUM).toEqual({ text: 4.5, 'large-text': 3, mark: 3 });
  });

  it('reports a pair below its minimum, and only that pair', () => {
    const colours: Record<string, string> = { '--a': '#777777', '--b': '#7a7a7a', '--c': '#000000' };
    const bad = failures(
      [
        { fg: '--a', bg: '--b', kind: 'mark' },
        { fg: '--a', bg: '--c', kind: 'text' },
      ],
      (t) => colours[t] ?? '#000000',
    );
    expect(bad).toHaveLength(1);
    expect(bad[0]?.pair.bg).toBe('--b');
  });
});

describe('every component manifest passes AA (DSY-04)', () => {
  it('has at least the foundations manifest', () => {
    expect(manifests.map((m) => m.manifest.component)).toContain('foundations');
  });

  it.each(manifests)('$manifest.component: every pair meets its minimum', ({ manifest }) => {
    const known = (token: string) => {
      expect(
        tokens.has(token),
        `${manifest.component} names ${token}, which tokens.css does not define`,
      ).toBe(true);
      return colourOf(token);
    };
    const bad = failures(manifest.pairs, known).map(
      (f) => `${f.pair.fg} on ${f.pair.bg} (${f.pair.kind}) is ${f.ratio.toFixed(2)}:1, needs ${f.minimum}:1`,
    );
    expect(bad).toEqual([]);
  });
});

describe("a component's CSS uses only colour tokens its manifest covers (DSY-04)", () => {
  const byFolder = new Map(
    manifests.map(({ file, manifest }) => [file.replace(/\/contrast\.ts$/, ''), manifest]),
  );

  it('finds the stylesheets it checks under src (none yet is fine; a stray folder without a manifest is not)', () => {
    const folders = modules(srcDir).map(
      (file) => `./${relative(srcDir, file).split('/').slice(0, -1).join('/')}`,
    );
    for (const folder of folders) expect(byFolder.has(folder), `${folder} has no contrast.ts`).toBe(true);
  });

  it.each(modules(srcDir).map((file) => ({ file, rel: relative(srcDir, file) })))('$rel', ({ file, rel }) => {
    const folder = `./${rel.split('/').slice(0, -1).join('/')}`;
    const manifest = byFolder.get(folder);
    expect(manifest, `${rel} has no contrast.ts beside it`).toBeDefined();
    const css = readFileSync(file, 'utf8');
    const missing = manifest === undefined ? [] : uncoveredTokens(css, manifest);
    expect(missing, `${rel} uses colour tokens its manifest does not cover`).toEqual([]);
  });
});

describe('the coverage check itself (DSY-04)', () => {
  const manifest: ContrastManifest = {
    component: 'Drawn',
    pairs: [{ fg: '--color-text', bg: '--color-surface-page', kind: 'text' }],
    decorative: { '--color-border': 'a frame' },
  };

  it('passes a stylesheet that uses only covered tokens, in a comment or not', () => {
    const css = `/* var(--color-bone) is only named here */ a { color: var(--color-text); background: var(--color-surface-page); border: 1px solid var(--color-border); }`;
    expect(uncoveredTokens(css, manifest)).toEqual([]);
  });

  it('fails a stylesheet that uses a colour token the manifest does not cover', () => {
    const css = 'a { color: var(--color-text); background: var(--color-gold); }';
    expect(uncoveredTokens(css, manifest)).toEqual(['--color-gold']);
  });

  it('reads a token that has a fallback, with or without spaces', () => {
    const css = 'a { color: var(--color-gold, red); background: var( --color-blood , #000); }';
    expect(uncoveredTokens(css, manifest)).toEqual(['--color-blood', '--color-gold']);
  });

  it('does not take a non-colour token for a colour', () => {
    expect(uncoveredTokens('a { padding: var(--space-3); }', manifest)).toEqual([]);
  });
});

describe('every decorative entry says why it needs no contrast (DSY-04)', () => {
  it.each(manifests.map(({ manifest }) => manifest))('$component', (manifest) => {
    for (const [token, reason] of Object.entries(manifest.decorative ?? {})) {
      expect(tokens.has(token), `${token} is a token of tokens.css`).toBe(true);
      expect(reason.trim().length, `${manifest.component}: ${token} needs a reason`).toBeGreaterThan(20);
    }
  });

  it('a token cannot be both a pair and decorative', () => {
    for (const { manifest } of manifests) {
      const pairs = new Set(manifest.pairs.flatMap((p) => [p.fg, p.bg]));
      for (const token of Object.keys(manifest.decorative ?? {})) {
        expect(pairs.has(token), `${manifest.component}: ${token}`).toBe(false);
      }
    }
  });
});
