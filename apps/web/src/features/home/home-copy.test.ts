// The landing's and the pairing steps' copy (SHM-10): the same keys in both languages, and nothing typed in capitals
// (display capitals come from the style, ADR 041 item 7).
import { describe, expect, it } from 'vitest';
import en from '../../shared/locales/en.json';
import ptBR from '../../shared/locales/pt-BR.json';

type Tree = { [key: string]: string | Tree };

function leaves(node: Tree, prefix: string): [string, string][] {
  return Object.entries(node).flatMap(([key, value]) =>
    typeof value === 'string'
      ? [[`${prefix}.${key}`, value] as [string, string]]
      : leaves(value, `${prefix}.${key}`),
  );
}

const SCOPES: [string, (locale: typeof en) => Tree][] = [
  ['home', (locale) => locale.home as Tree],
  ['pairing', (locale) => locale.pairing as Tree],
  ['nav', (locale) => locale.nav as Tree],
];

describe('the home copy', () => {
  it.each(SCOPES)('%s has the same keys in English and pt-BR', (name, pick) => {
    const keys = (locale: typeof en) =>
      leaves(pick(locale), name)
        .map(([key]) => key)
        .sort();
    expect(keys(ptBR as typeof en)).toEqual(keys(en));
  });

  it.each(['en', 'pt-BR'] as const)('no %s string of the landing is typed in capitals', (language) => {
    const locale = language === 'en' ? en : (ptBR as typeof en);
    for (const [name, pick] of SCOPES) {
      for (const [key, value] of leaves(pick(locale), name)) {
        const letters = value.replace(/[^\p{L}]/gu, '');
        expect(
          letters === letters.toUpperCase() && letters.length > 4,
          `${language} ${key}: "${value}"`,
        ).toBe(false);
      }
    }
  });

  it('says the headline in both languages', () => {
    expect(en.home.hero.headline).toBe('Find your party. Skip the lobby.');
    expect(ptBR.home.hero.headline).toBe('Encontre seu grupo. Pule o lobby.');
  });
});
