import type { ContrastManifest } from '../contrast.ts';

export const manifest: ContrastManifest = {
  component: 'Switch',
  pairs: [
    { fg: '--color-text', bg: '--color-surface-page', kind: 'text' },
    { fg: '--color-text-muted', bg: '--color-surface-page', kind: 'text' },
    // the track edge off, the thumb off and on
    { fg: '--color-border-control', bg: '--color-surface-page', kind: 'mark' },
    { fg: '--color-text-muted', bg: '--color-surface-page', kind: 'mark' },
    { fg: '--color-on-gold', bg: '--color-gold', kind: 'mark' },
    { fg: '--color-gold', bg: '--color-surface-page', kind: 'mark' },
    { fg: '--color-gold-bright', bg: '--color-surface-page', kind: 'mark' },
    { fg: '--color-focus', bg: '--color-surface-page', kind: 'mark' },
  ],
  decorative: {
    '--color-border':
      'the disabled track edge: a disabled control is exempt from WCAG contrast (1.4.3, 1.4.11)',
  },
};
