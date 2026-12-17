import type { ContrastManifest } from '../contrast.ts';

export const manifest: ContrastManifest = {
  component: 'Chip',
  pairs: [
    { fg: '--color-text', bg: '--color-surface-page', kind: 'text' },
    { fg: '--color-text', bg: '--color-surface-raised', kind: 'text' },
    { fg: '--color-text-muted', bg: '--color-surface-page', kind: 'text' },
    { fg: '--color-border-control', bg: '--color-surface-page', kind: 'mark' },
    // selected: dark text on the gold fill, and on its hover tint
    { fg: '--color-on-gold', bg: '--color-gold', kind: 'text' },
    { fg: '--color-on-gold', bg: '--color-gold-bright', kind: 'text' },
    { fg: '--color-focus', bg: '--color-surface-page', kind: 'mark' },
  ],
  decorative: { '--color-border': 'the disabled chip edge: a disabled control is exempt from WCAG contrast' },
};
