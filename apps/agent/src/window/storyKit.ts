// A story here is a plain CSF object (`render` plus a title on the default export): Storybook reads it as it is, and the
// agent needs no Storybook package until the design system's Storybook lists these files (design.md, last section).
// `stateGallery.test.tsx` renders every story, so a state cannot lose its story.
import type { ReactNode } from 'react';
import { en, ptBR } from './testSupport.ts';
import type { Translate } from '../shared/labels.ts';

export interface Story {
  render: () => ReactNode;
}

export const STORY_VERSION = '0.5.0';
export const noop = (): void => undefined;

// Both languages of one view: `<Name>` in English and `<Name>PtBR`.
export function inBothLanguages(draw: (translate: Translate) => ReactNode): { en: Story; ptBR: Story } {
  return { en: { render: () => draw(en) }, ptBR: { render: () => draw(ptBR) } };
}
