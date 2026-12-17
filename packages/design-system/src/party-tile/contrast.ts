import type { ContrastManifest } from '../contrast.ts';

// The tile sits on a panel. Texts: the class and level, the presence word in the status colours. Marks: the class
// code's frame and the tile's own border (a boundary).
export const manifest: ContrastManifest = {
  component: 'PartyTile',
  pairs: [
    { fg: '--color-text', bg: '--color-surface-panel', kind: 'text' },
    { fg: '--color-text-muted', bg: '--color-surface-panel', kind: 'text' },
    { fg: '--color-text-accent', bg: '--color-surface-panel', kind: 'text' },
    { fg: '--color-status-attention', bg: '--color-surface-panel', kind: 'text' },
    { fg: '--color-status-online', bg: '--color-surface-panel', kind: 'text' },
    { fg: '--color-border-control', bg: '--color-surface-panel', kind: 'mark' },
  ],
  decorative: {
    '--color-border':
      'the tile outline repeats what the text says; the class code frame carries the 3:1 boundary',
  },
};
