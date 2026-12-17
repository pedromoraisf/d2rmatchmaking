import type { ContrastManifest } from '../contrast.ts';

// Step labels are text on the page and on a panel; the marks are marks (3:1). The top rule of a step repeats what the
// mark and the word say, so it is decoration.
export const manifest: ContrastManifest = {
  component: 'Stepper',
  pairs: [
    { fg: '--color-text-muted', bg: '--color-surface-page', kind: 'text' },
    { fg: '--color-text-muted', bg: '--color-surface-panel', kind: 'text' },
    { fg: '--color-text-accent', bg: '--color-surface-page', kind: 'text' },
    { fg: '--color-text-accent', bg: '--color-surface-panel', kind: 'text' },
    { fg: '--color-text-muted', bg: '--color-surface-panel', kind: 'mark' },
    { fg: '--color-text-accent', bg: '--color-surface-panel', kind: 'mark' },
  ],
  decorative: {
    '--color-border': 'the rule above a reached step repeats the filled mark and the state word',
    '--color-line': 'the rule above an upcoming step repeats the dashed mark and the state word',
  },
};
