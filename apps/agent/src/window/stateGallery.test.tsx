// AGW-01, AGW-16: every story of the window renders, in both languages, with a status line and the footer, and none shows
// a raw translation key. The stories are the state gallery until the design system's Storybook lists them.
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import * as states from './WindowStates.stories.tsx';
import type { Story } from './storyKit.ts';

afterEach(cleanup);

const stories = Object.entries(states).filter((entry): entry is [string, Story] => entry[0] !== 'default');
const KEY_SHAPE = /\b(window|pairing|room|consent|readyCheck|update|connectivity)\.[a-zA-Z.]+\b/;

describe('the window state gallery', () => {
  it('has a story in each language for every state it holds', () => {
    expect(stories.length).toBeGreaterThanOrEqual(2);
    expect(stories.length % 2).toBe(0);
  });

  it.each(stories)('%s renders with a status line and a footer, and shows no raw key', (_name, story) => {
    render(story.render());
    expect(screen.getByRole('status').textContent).not.toBe('');
    expect(screen.getByRole('contentinfo')).toBeTruthy();
    expect(document.body.textContent).not.toMatch(KEY_SHAPE);
  });
});
