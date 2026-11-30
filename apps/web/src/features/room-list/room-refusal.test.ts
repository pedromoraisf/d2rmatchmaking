import { ROOM_REFUSALS } from '@d2rmm/contracts';
import { describe, expect, it } from 'vitest';
import en from '../../shared/locales/en.json';
import ptBR from '../../shared/locales/pt-BR.json';
import { refusalKey, refusalKeys } from './room-refusal.ts';

type Tree = { [key: string]: string | Tree };

function textOf(tree: Tree, key: string): unknown {
  return key.split('.').reduce<unknown>((node, part) => (node as Tree | undefined)?.[part], tree);
}

describe('room refusals', () => {
  it.each(ROOM_REFUSALS)('has a message for %s in English and Portuguese', (error) => {
    for (const locale of [en, ptBR] as Tree[]) {
      const text = textOf(locale, refusalKey(error));
      expect(typeof text).toBe('string');
      expect(String(text).length).toBeGreaterThan(0);
    }
  });

  it('gives a code its own message', () => {
    expect(refusalKeys({ error: 'room-full' })).toStrictEqual(['roomEntry.refusals.room-full']);
  });

  it('lists every fit reason of a not-fit refusal', () => {
    expect(refusalKeys({ error: 'not-fit', reasons: ['ladder-mismatch', 'era-mismatch'] })).toStrictEqual([
      'roomList.reasons.ladder-mismatch',
      'roomList.reasons.era-mismatch',
    ]);
  });

  it('falls back to the code message for a not-fit without reasons', () => {
    expect(refusalKeys({ error: 'not-fit' })).toStrictEqual(['roomEntry.refusals.not-fit']);
  });

  it('words every fit reason the list words', () => {
    for (const reason of [
      'undeclared-character',
      'difficulty-locked',
      'below-floor',
      'ladder-mismatch',
      'era-mismatch',
    ]) {
      for (const locale of [en, ptBR] as Tree[]) {
        expect(typeof textOf(locale, `roomList.reasons.${reason}`)).toBe('string');
      }
    }
  });
});
