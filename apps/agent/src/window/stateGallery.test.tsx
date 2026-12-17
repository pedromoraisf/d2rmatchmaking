// AGW-01, AGW-16: every story of the window renders, in both languages, with a status line and the footer, and none shows
// a raw translation key. The stories are the state gallery until the design system's Storybook lists them.
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import en from '../shared/locales/en.json';
import * as states from './WindowStates.stories.tsx';
import type { Story } from './storyKit.ts';

afterEach(cleanup);

const stories = Object.entries(states).filter((entry): entry is [string, Story] => entry[0] !== 'default');
// A raw key would show as its full dotted path; the paths come from the locale file itself.
const keyPaths = (node: unknown, prefix = ''): string[] =>
  typeof node === 'object' && node !== null
    ? Object.entries(node).flatMap(([key, child]) =>
        keyPaths(child, prefix === '' ? key : `${prefix}.${key}`),
      )
    : [prefix];
const KEYS = keyPaths(en).filter((path) => path.startsWith('window.'));

describe('the window state gallery', () => {
  it('has a story in each language for every state it holds', () => {
    expect(stories.length).toBeGreaterThanOrEqual(2);
    expect(stories.length % 2).toBe(0);
  });

  it.each(stories)(
    '%s renders with its status line and footer (or its heading), and shows no raw key',
    (_name, story) => {
      render(story.render());
      // A state has a status line and the footer; the terms screens have a heading and no footer (AGW-09).
      const isState = screen.queryByRole('status') !== null;
      expect(isState || screen.queryByRole('heading', { level: 1 }) !== null).toBe(true);
      expect(!isState || screen.queryByRole('contentinfo') !== null).toBe(true);
      const shown = document.body.textContent ?? '';
      expect(KEYS.filter((key) => shown.includes(key))).toStrictEqual([]);
    },
  );

  it.each(stories)(
    '%s is operable by keyboard: every control is focusable and has a name (NFR-13)',
    (_name, story) => {
      render(story.render());
      const controls = [
        ...document.querySelectorAll<HTMLElement>('button, input, select, textarea, a[href]'),
      ];
      expect(controls.length).toBeGreaterThan(0);
      for (const control of controls) {
        expect(control.tabIndex, 'in the tab order').toBeGreaterThanOrEqual(0);
        expect(control.hasAttribute('disabled')).toBe(false);
        const name =
          control.getAttribute('aria-label') ||
          control.textContent ||
          control.closest('label')?.textContent ||
          '';
        expect(name.trim(), 'a name').not.toBe('');
      }
    },
  );

  it.each(stories)(
    '%s has no status carried by a mark alone: each mark has its words beside it',
    (_name, story) => {
      render(story.render());
      for (const mark of screen.queryAllByRole('img')) {
        const label = mark.getAttribute('aria-label') ?? '';
        // A code (`role=img`) or a status dot: both carry their text alternative.
        expect(label.trim(), 'a text alternative').not.toBe('');
      }
    },
  );
});
