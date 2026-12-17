import type { ContrastManifest } from '../contrast.ts';

// Text on the panel, the title in the accent colour, and the edge of the dialog against the page it covers.
export const manifest: ContrastManifest = {
  component: 'Dialog',
  pairs: [
    { fg: '--color-text', bg: '--color-surface-panel', kind: 'text' },
    { fg: '--color-text-accent', bg: '--color-surface-panel', kind: 'text' },
    { fg: '--color-border-control', bg: '--color-surface-panel', kind: 'mark' },
    { fg: '--color-border-control', bg: '--color-surface-page', kind: 'mark' },
  ],
};
