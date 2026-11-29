import type { ContrastManifest } from '../contrast.ts';

export const manifest: ContrastManifest = {
  component: 'Panel',
  pairs: [
    { fg: '--color-text', bg: '--color-surface-panel', kind: 'text' },
    { fg: '--color-text-accent', bg: '--color-surface-panel', kind: 'large-text' },
    { fg: '--color-text-accent', bg: '--color-surface-panel', kind: 'text' },
  ],
  decorative: ['--color-border'],
};
