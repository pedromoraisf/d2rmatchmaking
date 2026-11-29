import type { ContrastManifest } from '../contrast.ts';

// The bar and the track edge are marks against the surface the bar sits on.
export const manifest: ContrastManifest = {
  component: 'Progress',
  pairs: [
    { fg: '--color-gold', bg: '--color-surface-page', kind: 'mark' },
    { fg: '--color-gold-deep', bg: '--color-surface-page', kind: 'mark' },
    { fg: '--color-border-control', bg: '--color-surface-page', kind: 'mark' },
    { fg: '--color-border-control', bg: '--color-surface-panel', kind: 'mark' },
  ],
};
