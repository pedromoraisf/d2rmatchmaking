import type { ContrastManifest } from '../contrast.ts';

// Body text, the muted column headings, the hover and current row tints, and the focus ring of the scroll area.
export const manifest: ContrastManifest = {
  component: 'Table',
  pairs: [
    { fg: '--color-text', bg: '--color-surface-panel', kind: 'text' },
    { fg: '--color-text', bg: '--color-surface-raised', kind: 'text' },
    { fg: '--color-text-muted', bg: '--color-surface-panel', kind: 'text' },
    { fg: '--color-text-muted', bg: '--color-surface-raised', kind: 'text' },
    { fg: '--color-gold', bg: '--color-surface-raised', kind: 'mark' },
    { fg: '--color-gold', bg: '--color-surface-panel', kind: 'mark' },
    { fg: '--color-focus', bg: '--color-surface-panel', kind: 'mark' },
  ],
  decorative: {
    '--color-border':
      'the frame of the scroll area: the labelled region names it, the focus ring is a covered mark',
    '--color-line':
      'the hairline between rows: the rows are separated by their own padding and the headings by scope, not by the line',
  },
};
