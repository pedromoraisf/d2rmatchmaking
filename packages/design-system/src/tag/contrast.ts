import type { ContrastManifest } from '../contrast.ts';

// A tag draws its border in its text colour, so one pair covers both; it sits on the page and on a panel.
export const manifest: ContrastManifest = {
  component: 'Tag',
  pairs: [
    { fg: '--color-text-muted', bg: '--color-surface-page', kind: 'text' },
    { fg: '--color-text-muted', bg: '--color-surface-panel', kind: 'text' },
    { fg: '--color-text-accent', bg: '--color-surface-page', kind: 'text' },
    { fg: '--color-text-accent', bg: '--color-surface-panel', kind: 'text' },
    { fg: '--color-status-online', bg: '--color-surface-page', kind: 'text' },
    { fg: '--color-status-online', bg: '--color-surface-panel', kind: 'text' },
    { fg: '--color-status-attention', bg: '--color-surface-page', kind: 'text' },
    { fg: '--color-status-attention', bg: '--color-surface-panel', kind: 'text' },
  ],
};
