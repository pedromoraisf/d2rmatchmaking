import type { ContrastManifest } from '../contrast.ts';

export const manifest: ContrastManifest = {
  component: 'Select',
  pairs: [
    { fg: '--color-text', bg: '--color-surface-page', kind: 'text' },
    { fg: '--color-text-muted', bg: '--color-surface-page', kind: 'text' },
    { fg: '--color-status-attention', bg: '--color-surface-page', kind: 'text' },
    { fg: '--color-border-control', bg: '--color-surface-page', kind: 'mark' },
    { fg: '--color-gold', bg: '--color-surface-page', kind: 'mark' },
    { fg: '--color-text-accent', bg: '--color-surface-page', kind: 'mark' },
    { fg: '--color-status-attention', bg: '--color-surface-page', kind: 'mark' },
    { fg: '--color-focus', bg: '--color-surface-page', kind: 'mark' },
  ],
  decorative: {
    '--color-border': 'the disabled select edge: a disabled control is exempt from WCAG contrast',
  },
};
