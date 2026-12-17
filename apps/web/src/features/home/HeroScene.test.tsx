// The hero scene (SHM-02, SHM-03): decorative, drawn in code, made of tokens, and still under reduced motion.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { HeroScene, MASCOT_SRC } from './HeroScene.tsx';

afterEach(cleanup);

const CSS = readFileSync(join(import.meta.dirname, 'HeroScene.module.css'), 'utf8');

describe('HeroScene', () => {
  it('is decorative: hidden from assistive technology, with no focusable element', () => {
    const { getByTestId } = render(<HeroScene />);
    const scene = getByTestId('hero-scene');
    expect(scene.getAttribute('aria-hidden')).toBe('true');
    expect(scene.querySelector('a, button, input, [tabindex]')).toBeNull();
  });

  it("shows the project's mascot from the site's own files, with an empty alternative text", () => {
    const { container } = render(<HeroScene />);
    const images = container.querySelectorAll('img');
    expect(images).toHaveLength(1);
    expect(images[0]?.getAttribute('src')).toBe(MASCOT_SRC);
    expect(MASCOT_SRC.startsWith('/brand/')).toBe(true);
    expect(images[0]?.getAttribute('alt')).toBe('');
  });

  it('is drawn with vector shapes only: no video, canvas, picture, external reference or inline colour', () => {
    const { container } = render(<HeroScene />);
    expect(container.querySelector('video, canvas, picture, image, use, foreignObject')).toBeNull();
    expect(container.innerHTML).not.toMatch(/https?:/u);
    expect(container.innerHTML).not.toMatch(/#[0-9a-f]{3,8}\b|rgb|hsl/iu);
  });
});

describe('the scene stylesheet', () => {
  const animated = [...CSS.matchAll(/\.([a-z]+)\s*\{[^}]*\banimation:(?!\s*none)[^;]+;/gu)].map((m) => m[1]);

  it('animates the ring, the halo and the embers', () => {
    expect(animated.sort()).toEqual(['ember', 'halo', 'ring']);
  });

  it('takes every animation duration from a motion token, which is 0 under reduced motion', () => {
    const durations = [...CSS.matchAll(/\banimation:\s*\w+\s+([^;]+?)\s+(?:linear|ease)/gu)].map((m) => m[1]);
    expect(durations).toHaveLength(3);
    for (const duration of durations) {
      expect(duration).toMatch(/^calc\(var\(--duration-(fast|base|slow)\)/u);
    }
  });

  it('switches every animation off by name under prefers-reduced-motion: reduce', () => {
    const reduced = CSS.slice(CSS.indexOf('@media (prefers-reduced-motion: reduce)'));
    expect(reduced).toMatch(/animation:\s*none/u);
    for (const name of animated) {
      expect(reduced, `.${name} in the reduced-motion block`).toContain(`.${name}`);
    }
  });

  it('moves only transform and opacity', () => {
    const frames = CSS.slice(CSS.indexOf('@keyframes breathe'), CSS.indexOf('/* Phone'));
    const properties = new Set([...frames.matchAll(/^\s+([a-z-]+):/gmu)].map((m) => m[1]));
    expect([...properties].sort()).toEqual(['opacity', 'transform']);
  });

  it('keeps the text column on solid ground', () => {
    expect(CSS).toMatch(/\.scrim\s*\{[^}]*var\(--color-ground\) 0%,\s*var\(--color-ground\)/u);
  });
});
