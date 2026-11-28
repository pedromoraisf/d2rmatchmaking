import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FAMILIES } from '../scripts/sync-fonts.mjs';
import { tokensCss } from './test-support/tokens.ts';

const packageRoot = join(import.meta.dirname, '..');
const fontsDir = join(packageRoot, 'fonts');
const repoRoot = join(packageRoot, '..', '..');
const thirdParty =
  /fonts\.googleapis\.com|fonts\.gstatic\.com|use\.typekit|fonts\.adobe|cdn\.jsdelivr|unpkg\.com/;

describe('fonts (DSY-02)', () => {
  it('holds only the woff2 files and licences of the three families', () => {
    const expected = FAMILIES.flatMap(({ package: pkg, weights }) => [
      `${pkg}-OFL.txt`,
      ...weights.map((w) => `${pkg}-latin-${w}.woff2`),
    ]).sort();
    expect(readdirSync(fontsDir).sort()).toEqual(expected);
  });

  it('licenses every family under the SIL Open Font License', () => {
    for (const { package: pkg } of FAMILIES) {
      expect(readFileSync(join(fontsDir, `${pkg}-OFL.txt`), 'utf8')).toMatch(/SIL OPEN FONT LICENSE/i);
    }
  });

  it('keeps every file a Latin subset small enough to ship (under 40 kB)', () => {
    for (const name of readdirSync(fontsDir).filter((n) => n.endsWith('.woff2'))) {
      expect(statSync(join(fontsDir, name)).size).toBeLessThan(40_000);
    }
  });

  it('declares each file with @font-face, from a relative url that exists', () => {
    const css = tokensCss();
    const urls = [...css.matchAll(/url\('(\.\/fonts\/[^']+)'\)/g)].map((m) => m[1] ?? '');
    const files = readdirSync(fontsDir).filter((n) => n.endsWith('.woff2'));
    expect(urls.sort()).toEqual(files.map((f) => `./fonts/${f}`).sort());
    for (const url of urls) expect(existsSync(join(packageRoot, url))).toBe(true);
    for (const { family, weights } of FAMILIES) {
      for (const weight of weights) {
        expect(css).toMatch(
          new RegExp(`font-family: '${family}';\\s+font-style: normal;\\s+font-weight: ${weight};`),
        );
      }
    }
  });

  it('names no third-party font host in the package or the site entry', () => {
    const sources = [join(packageRoot, 'tokens.css'), join(repoRoot, 'apps', 'web', 'index.html')];
    for (const file of sources) expect(readFileSync(file, 'utf8')).not.toMatch(thirdParty);
  });
});
