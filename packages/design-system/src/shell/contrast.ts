import type { ContrastManifest } from '../contrast.ts';

export const manifest: ContrastManifest = {
  component: 'Shell',
  pairs: [
    // header links: muted, hovered, current (accent) and the underline mark of the current page
    { fg: '--color-text-muted', bg: '--color-surface-page', kind: 'text' },
    { fg: '--color-text', bg: '--color-surface-page', kind: 'text' },
    { fg: '--color-text-accent', bg: '--color-surface-page', kind: 'text' },
    { fg: '--color-gold', bg: '--color-surface-page', kind: 'mark' },
    { fg: '--color-focus', bg: '--color-surface-page', kind: 'mark' },
    // profile chip: text on the page and on its hover tint, the avatar, the chip edge
    { fg: '--color-text', bg: '--color-surface-raised', kind: 'text' },
    { fg: '--color-on-gold', bg: '--color-gold', kind: 'text' },
    { fg: '--color-border-control', bg: '--color-surface-page', kind: 'mark' },
    // skip link
    { fg: '--color-on-gold', bg: '--color-gold', kind: 'mark' },
  ],
  decorative: {
    '--color-border':
      'the hairline under the header and above the footer: it separates regions, the landmarks name them',
  },
};
