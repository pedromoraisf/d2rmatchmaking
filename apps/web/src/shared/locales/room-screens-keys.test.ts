import { describe, expect, it } from 'vitest';
import en from './en.json';
import ptBR from './pt-BR.json';

// The strings of the room screens (RSC-24): both languages carry each, with the same {{placeholders}} (a missing one
// would print the braces or drop the run, the name or the time).
const SCREEN_KEYS = [
  'context',
  'activities',
  'level',
  'screenLabel',
  'headline',
  'stateLabels',
  'gameNameCard',
  'countdown',
  'stepsHost',
  'stepsMember',
  'party',
  'closeDialog',
  'inGame',
  'announce',
  'hostSteps',
  'ending',
  'history',
] as const;

const leaves = (node: unknown, prefix: string): [string, string][] =>
  typeof node === 'string'
    ? [[prefix, node]]
    : Object.entries(node as Record<string, unknown>).flatMap(([key, child]) =>
        leaves(child, `${prefix}.${key}`),
      );

const placeholders = (text: string): string[] =>
  [...text.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1] ?? '').sort();

describe('room screen strings (RSC-24)', () => {
  const room = (language: typeof en): Map<string, string> =>
    new Map(SCREEN_KEYS.flatMap((key) => leaves(language.room[key], `room.${key}`)));

  it('has every screen key in English and pt-BR with the same key paths', () => {
    const english = room(en);
    const portuguese = room(ptBR);
    expect(english.size).toBeGreaterThan(60);
    expect([...portuguese.keys()].sort()).toStrictEqual([...english.keys()].sort());
  });

  it('uses the same placeholders in both languages', () => {
    const portuguese = room(ptBR);
    for (const [path, text] of room(en)) {
      expect(placeholders(portuguese.get(path) ?? ''), path).toStrictEqual(placeholders(text));
    }
  });

  it('types no capitals: display capitals are the style, not the text', () => {
    for (const [path, text] of room(en)) {
      expect(text, path).not.toMatch(/^[^a-z]*[A-Z]{4,}[^a-z]*$/);
    }
  });

  it('keeps the strings apart: no key names a piece of a sentence', () => {
    for (const [path, text] of room(en)) {
      expect(text.trim(), path).not.toBe('');
      expect(text, path).not.toMatch(/^[,.:;]|[,:;]$/);
    }
  });
});
