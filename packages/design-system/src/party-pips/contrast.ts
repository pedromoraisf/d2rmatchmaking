import type { ContrastManifest } from '../contrast.ts';

export const manifest: ContrastManifest = {
  component: 'PartyPips',
  pairs: [
    { fg: '--color-gold', bg: '--color-surface-page', kind: 'mark' },
    { fg: '--color-gold', bg: '--color-surface-panel', kind: 'mark' },
    { fg: '--color-border-control', bg: '--color-surface-page', kind: 'mark' },
    { fg: '--color-border-control', bg: '--color-surface-panel', kind: 'mark' },
  ],
};
