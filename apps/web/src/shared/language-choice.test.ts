import { describe, expect, it } from 'vitest';
import { chosenLanguage, LANGUAGE_KEY, readLanguageChoice, writeLanguageChoice } from './language-choice.ts';

const throwing = {
  getItem: () => {
    throw new Error('blocked');
  },
  setItem: () => {
    throw new Error('blocked');
  },
};

describe('language choice', () => {
  it('reads what was stored', () => {
    expect(readLanguageChoice({ getItem: () => 'pt-BR' })).toBe('pt-BR');
    expect(readLanguageChoice({ getItem: () => 'en' })).toBe('en');
  });

  it.each([null, '', 'fr', 'pt', 'EN'])('treats %j as no choice', (value) => {
    expect(readLanguageChoice({ getItem: () => value })).toBeNull();
  });

  it('treats a storage that throws or is missing as no choice', () => {
    expect(readLanguageChoice(throwing)).toBeNull();
    expect(readLanguageChoice({ getItem: () => null })).toBeNull();
  });

  it('writes under one key and says whether it worked', () => {
    const written: [string, string][] = [];
    expect(writeLanguageChoice('pt-BR', { setItem: (k, v) => void written.push([k, v]) })).toBe(true);
    expect(written).toStrictEqual([[LANGUAGE_KEY, 'pt-BR']]);
    expect(writeLanguageChoice('en', throwing)).toBe(false);
  });

  it('the stored choice wins over the browser, and the browser decides without one', () => {
    expect(chosenLanguage(['en-US'], 'pt-BR')).toBe('pt-BR');
    expect(chosenLanguage(['pt-BR'], 'en')).toBe('en');
    expect(chosenLanguage(['pt-PT'], null)).toBe('pt-BR');
    expect(chosenLanguage(['en-US'], null)).toBe('en');
    expect(chosenLanguage(undefined, null)).toBe('en');
  });
});
