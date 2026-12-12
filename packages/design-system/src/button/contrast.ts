import type { ContrastManifest } from '../contrast.ts';

// ButtonLink (the link form) draws with this module's classes, so the pairs below cover it too.
export const manifest: ContrastManifest = {
  component: 'Button and ButtonLink',
  pairs: [
    // primary: the dark text on the lightest and the darkest stop of the gold gradient
    { fg: '--color-on-gold', bg: '--color-gold-bright', kind: 'text' },
    { fg: '--color-on-gold', bg: '--color-gold', kind: 'text' },
    { fg: '--color-on-gold', bg: '--color-gold-deep', kind: 'text' },
    // accept: bone text on both stops of the blood gradient
    { fg: '--color-text', bg: '--color-blood-mid', kind: 'text' },
    { fg: '--color-text', bg: '--color-blood-deep', kind: 'text' },
    // ghost and disabled
    { fg: '--color-text-accent', bg: '--color-surface-page', kind: 'text' },
    { fg: '--color-text-accent', bg: '--color-surface-raised', kind: 'text' },
    { fg: '--color-border-control', bg: '--color-surface-page', kind: 'mark' },
    { fg: '--color-text-muted', bg: '--color-surface-raised', kind: 'text' },
    // the focus rings: inside the gold and the blood shapes, outside the ghost
    { fg: '--color-on-gold', bg: '--color-gold', kind: 'mark' },
    { fg: '--color-text', bg: '--color-blood-mid', kind: 'mark' },
    { fg: '--color-focus', bg: '--color-surface-page', kind: 'mark' },
  ],
  decorative: {
    '--color-border': 'the disabled button edge: a disabled control is exempt from WCAG contrast',
  },
};
