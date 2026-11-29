import type { ContrastManifest } from '../contrast.ts';

// The pairs every component builds on: text and marks on the two page surfaces.
export const manifest: ContrastManifest = {
  component: 'foundations',
  pairs: [
    { fg: '--color-text', bg: '--color-surface-page', kind: 'text' },
    { fg: '--color-text-muted', bg: '--color-surface-page', kind: 'text' },
    { fg: '--color-text-accent', bg: '--color-surface-page', kind: 'text' },
    { fg: '--color-text', bg: '--color-surface-panel', kind: 'text' },
    { fg: '--color-text-muted', bg: '--color-surface-panel', kind: 'text' },
    { fg: '--color-text-accent', bg: '--color-surface-panel', kind: 'text' },
    { fg: '--color-text', bg: '--color-surface-raised', kind: 'text' },
    { fg: '--color-text-muted', bg: '--color-surface-raised', kind: 'text' },
    { fg: '--color-focus', bg: '--color-surface-page', kind: 'mark' },
    { fg: '--color-focus', bg: '--color-surface-panel', kind: 'mark' },
    { fg: '--color-border-control', bg: '--color-surface-page', kind: 'mark' },
    { fg: '--color-border-control', bg: '--color-surface-panel', kind: 'mark' },
    { fg: '--color-status-online', bg: '--color-surface-page', kind: 'mark' },
    { fg: '--color-status-attention', bg: '--color-surface-page', kind: 'mark' },
    { fg: '--color-status-error', bg: '--color-surface-page', kind: 'mark' },
    { fg: '--color-status-offline', bg: '--color-surface-page', kind: 'mark' },
  ],
  decorative: {
    '--color-border':
      'decorative frames and hairlines; the boundary of a control is --color-border-control, which is covered',
  },
};
