import { describe, expect, it } from 'vitest';
import { FIT_REASONS, ROOM_ACTIVITIES } from '@d2rmm/contracts';
import en from './en.json';
import ptBR from './pt-BR.json';

// The strings of the room list screen (RLU-07): both languages carry each, with the same {{placeholders}}.
const leaves = (node: unknown, prefix: string): [string, string][] =>
  typeof node === 'string'
    ? [[prefix, node]]
    : Object.entries(node as Record<string, unknown>).flatMap(([key, child]) =>
        leaves(child, `${prefix}.${key}`),
      );

const placeholders = (text: string): string[] =>
  [...text.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1] ?? '').sort();

describe('room list strings (RLU-07)', () => {
  const list = (language: typeof en): Map<string, string> => new Map(leaves(language.roomList, 'roomList'));

  it('has every key in English and pt-BR with the same key paths', () => {
    const english = list(en);
    expect(english.size).toBeGreaterThan(40);
    expect([...list(ptBR).keys()].sort()).toStrictEqual([...english.keys()].sort());
  });

  it('uses the same placeholders in both languages', () => {
    const portuguese = list(ptBR);
    for (const [path, text] of list(en)) {
      expect(placeholders(portuguese.get(path) ?? ''), path).toStrictEqual(placeholders(text));
    }
  });

  it('has a text for every activity and every reason the contract can send', () => {
    for (const language of [en, ptBR]) {
      expect(Object.keys(language.roomList.activities).sort()).toStrictEqual([...ROOM_ACTIVITIES].sort());
      expect(Object.keys(language.roomList.reasons).sort()).toStrictEqual([...FIT_REASONS].sort());
    }
  });

  it('has no empty text and no text that is only a piece of a sentence', () => {
    for (const language of [en, ptBR]) {
      for (const [path, text] of list(language)) {
        expect(text.trim(), path).not.toBe('');
        expect(text, path).not.toMatch(/^[,.:;]|[,:;]$/);
      }
    }
  });

  it('translates what differs: the Portuguese heading is not the English one', () => {
    expect(ptBR.roomList.heading).not.toBe(en.roomList.heading);
    expect(ptBR.roomList.empty.create).not.toBe(en.roomList.empty.create);
  });

  it('says an undeclared character in the words of the profile card (PRF-05)', () => {
    expect(en.roomList.reasons['undeclared-character']).toBe(en.profile.characters.undeclared);
    expect(ptBR.roomList.reasons['undeclared-character']).toBe(ptBR.profile.characters.undeclared);
  });
});
