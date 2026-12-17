// PRF-14: every text and mark pair the profile draws meets WCAG AA (4.5:1 text, 3:1 marks), computed from the design
// system's tokens.css. A colour token the profile's stylesheet reads that is in no pair and not listed as decoration
// fails, so a new colour cannot slip in unchecked.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '..', '..', '..', '..', '..');
const TOKENS = readFileSync(join(ROOT, 'packages', 'design-system', 'tokens.css'), 'utf8');

const declared = new Map<string, string>();
for (const match of TOKENS.matchAll(/^\s*(--[a-z0-9-]+):\s*([^;]+);/gmu)) {
  declared.set(match[1] ?? '', (match[2] ?? '').trim());
}

function colourOf(token: string): string {
  let value = declared.get(token);
  for (let hop = 0; value !== undefined && hop < 8; hop += 1) {
    const alias = /^var\((--[a-z0-9-]+)\)$/u.exec(value);
    if (alias === null) break;
    value = declared.get(alias[1] ?? '');
  }
  if (value === undefined || !/^#[0-9a-f]{6}$/iu.test(value)) throw new Error(`${token} is not a colour`);
  return value;
}

function luminance(hex: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function ratio(a: string, b: string): number {
  const [hi = 0, lo = 0] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

type Kind = 'text' | 'mark';
const MINIMUM: Record<Kind, number> = { text: 4.5, mark: 3 };

const PAIRS: readonly { fg: string; bg: string; kind: Kind; where: string }[] = [
  { fg: '--color-text', bg: '--color-surface-panel', kind: 'text', where: 'name, title, labels in a panel' },
  { fg: '--color-text-muted', bg: '--color-surface-panel', kind: 'text', where: 'help lines in a panel' },
  { fg: '--color-text', bg: '--color-surface-raised', kind: 'text', where: 'character name and declaration' },
  { fg: '--color-text-muted', bg: '--color-surface-raised', kind: 'text', where: 'card lines' },
  { fg: '--color-text-accent', bg: '--color-surface-raised', kind: 'text', where: 'class mark' },
  {
    fg: '--color-status-attention',
    bg: '--color-surface-raised',
    kind: 'text',
    where: 'the reason a character cannot queue',
  },
  {
    fg: '--color-status-error',
    bg: '--color-surface-panel',
    kind: 'mark',
    where: 'the bar beside an error line',
  },
  { fg: '--color-text', bg: '--color-surface-page', kind: 'text', where: 'the page title on the ground' },
  { fg: '--color-focus', bg: '--color-surface-panel', kind: 'mark', where: 'focus ring in a panel' },
  { fg: '--color-focus', bg: '--color-surface-raised', kind: 'mark', where: 'focus ring in a card' },
  { fg: '--color-bronze-bright', bg: '--color-surface-raised', kind: 'mark', where: 'class mark ring' },
  {
    fg: '--color-border-control',
    bg: '--color-surface-raised',
    kind: 'mark',
    where: 'radio boundary in a card',
  },
];

// Frames and rules drawn only to separate: the text beside them carries the meaning.
const DECORATIVE = new Set(['--color-border', '--color-line']);

describe('the profile (PRF-14, NFR-13)', () => {
  it.each(PAIRS)('$where: $fg on $bg is at least AA', ({ fg, bg, kind }) => {
    expect(ratio(colourOf(fg), colourOf(bg))).toBeGreaterThanOrEqual(MINIMUM[kind]);
  });

  it('covers every colour token the stylesheet reads, or lists it as decoration', () => {
    const css = readFileSync(join(import.meta.dirname, 'profile.module.css'), 'utf8');
    const covered = new Set(PAIRS.flatMap((pair) => [pair.fg, pair.bg]));
    const uncovered = new Set<string>();
    for (const match of css.matchAll(/var\((--color-[a-z-]+)\)/gu)) {
      const token = match[1] ?? '';
      if (!covered.has(token) && !DECORATIVE.has(token)) uncovered.add(token);
    }
    expect([...uncovered]).toStrictEqual([]);
  });
});
