// SHM-11: every text and mark pair the landing, the pairing steps, the header's sign-in controls and the policy page draw
// meets WCAG AA (4.5:1 text, 3:1 large text and marks), computed from the design system's tokens.css. A colour token a
// stylesheet of this feature uses that is in no pair and not listed as decoration fails (the design system's own rule).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '..', '..', '..', '..', '..');
const TOKENS = readFileSync(join(ROOT, 'packages', 'design-system', 'tokens.css'), 'utf8');

const declared = new Map<string, string>();
for (const match of TOKENS.matchAll(/^\s*(--[a-z0-9-]+):\s*([^;]+);/gmu)) {
  declared.set(match[1] ?? '', (match[2] ?? '').trim());
}

/** A token's `#rrggbb`, following `var(--other)` aliases. */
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
  // the hero's words sit on the scrim's solid ground, never on the art
  {
    fg: '--color-text',
    bg: '--color-surface-page',
    kind: 'text',
    where: 'headline, line, body on the ground',
  },
  {
    fg: '--color-text-accent',
    bg: '--color-surface-page',
    kind: 'text',
    where: 'eyebrow, ghost call, links',
  },
  { fg: '--color-text-muted', bg: '--color-surface-page', kind: 'text', where: 'lead and notes' },
  // the alternate sections and the panels
  { fg: '--color-text', bg: '--color-surface-panel', kind: 'text', where: 'section titles, list items' },
  { fg: '--color-text-accent', bg: '--color-surface-panel', kind: 'text', where: 'panel headings, links' },
  { fg: '--color-text-muted', bg: '--color-surface-panel', kind: 'text', where: 'card text, step help' },
  { fg: '--color-text', bg: '--color-surface-raised', kind: 'text', where: 'a disabled or raised control' },
  // the primary call: dark text on the three stops of the gold gradient
  { fg: '--color-on-gold', bg: '--color-gold-bright', kind: 'text', where: 'primary call, lightest stop' },
  { fg: '--color-on-gold', bg: '--color-gold', kind: 'text', where: 'primary call, middle' },
  { fg: '--color-on-gold', bg: '--color-gold-deep', kind: 'text', where: 'primary call, darkest stop' },
  // marks: control boundaries, focus rings, list and alert marks
  {
    fg: '--color-border-control',
    bg: '--color-surface-page',
    kind: 'mark',
    where: 'ghost call and input boundary',
  },
  {
    fg: '--color-border-control',
    bg: '--color-surface-panel',
    kind: 'mark',
    where: 'input boundary in a panel',
  },
  { fg: '--color-focus', bg: '--color-surface-page', kind: 'mark', where: 'focus ring' },
  { fg: '--color-focus', bg: '--color-surface-panel', kind: 'mark', where: 'focus ring in a panel' },
  { fg: '--color-on-gold', bg: '--color-gold', kind: 'mark', where: 'focus ring inside the primary call' },
  {
    fg: '--color-status-error',
    bg: '--color-surface-page',
    kind: 'mark',
    where: 'alert bar, never-list mark',
  },
  {
    fg: '--color-status-error',
    bg: '--color-surface-panel',
    kind: 'mark',
    where: 'never-list mark in a panel',
  },
  {
    fg: '--color-status-online',
    bg: '--color-surface-panel',
    kind: 'mark',
    where: 'does-list mark, paired mark',
  },
  { fg: '--color-text-accent', bg: '--color-surface-panel', kind: 'mark', where: 'open-source list mark' },
];

// Colour tokens the feature's stylesheets use only to draw (art, frames, gradients' other stops).
const DECORATIVE = new Set([
  '--color-ground',
  '--color-blood-dark',
  '--color-blood-deep',
  '--color-ember',
  '--color-bronze',
  '--color-bronze-bright',
  '--color-border',
  '--color-gold-bright',
  '--color-gold',
]);

const STYLESHEETS = [
  'apps/web/src/features/home/Home.module.css',
  'apps/web/src/features/home/Hero.module.css',
  'apps/web/src/features/home/HeroScene.module.css',
  'apps/web/src/shared/cta/Cta.module.css',
  'apps/web/src/features/identity/SignInPanel.module.css',
  'apps/web/src/features/agents/PairingSteps.module.css',
  'apps/web/src/app/CodeSigningPage.module.css',
  'apps/web/src/app/Layout.module.css',
];

describe('the landing, the pairing steps and the sign-in controls (SHM-11, NFR-13)', () => {
  it.each(PAIRS)('$where: $fg on $bg is at least AA', ({ fg, bg, kind }) => {
    expect(ratio(colourOf(fg), colourOf(bg))).toBeGreaterThanOrEqual(MINIMUM[kind]);
  });

  it('covers every colour token the feature stylesheets read, or lists it as decoration', () => {
    const covered = new Set(PAIRS.flatMap((pair) => [pair.fg, pair.bg]));
    const uncovered = new Set<string>();
    for (const file of STYLESHEETS) {
      const css = readFileSync(join(ROOT, file), 'utf8');
      for (const match of css.matchAll(/var\((--color-[a-z-]+)\)/gu)) {
        const token = match[1] ?? '';
        if (!covered.has(token) && !DECORATIVE.has(token)) uncovered.add(`${token} (${file})`);
      }
    }
    expect([...uncovered]).toEqual([]);
  });
});
