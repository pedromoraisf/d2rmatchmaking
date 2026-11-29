// A story here is a plain CSF object (`render` plus a title on the default export): Storybook reads it as it is, and the
// agent needs no Storybook package until the design system's Storybook lists these files (design.md, last section).
// `stateGallery.test.tsx` renders every story, so a state cannot lose its story.
import type { ReactNode } from 'react';
import { en, ptBR } from './testSupport.ts';
import type { Translate } from '../shared/labels.ts';

export interface Story {
  render: () => ReactNode;
  // Storybook runs it in real Chromium after the render, and a throw fails the story (`test:stories`).
  play?: (context: { canvasElement: HTMLElement }) => Promise<void>;
}

// The first-run terms must show everything the agent reads and never does without scrolling (AGW-09, NFR-05): the scroll
// box of the short terms screen hides no pixel at 320 x 440, in English and pt-BR. Plain code, no Storybook import: the
// agent has no Storybook package, and a thrown error is what fails a story.
export const showsAllWithoutScrolling: NonNullable<Story['play']> = async ({ canvasElement }) => {
  await document.fonts.ready;
  const box = canvasElement.querySelector('[role="region"]');
  if (box === null) {
    throw new Error('the terms screen has no scroll box to measure');
  }
  const hidden = box.scrollHeight - box.clientHeight;
  if (hidden > 0) {
    throw new Error(
      `the short terms hide ${hidden}px behind the buttons: the player must see everything without scrolling`,
    );
  }
};

export const STORY_VERSION = '0.5.0';
export const noop = (): void => undefined;

// Both languages of one view: `<Name>` in English and `<Name>PtBR`.
export function inBothLanguages(
  draw: (translate: Translate) => ReactNode,
  play?: Story['play'],
): { en: Story; ptBR: Story } {
  const withPlay = play === undefined ? {} : { play };
  return {
    en: { render: () => draw(en), ...withPlay },
    ptBR: { render: () => draw(ptBR), ...withPlay },
  };
}
