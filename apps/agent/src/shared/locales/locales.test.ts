import { describe, expect, it } from 'vitest';
import en from './en.json';
import ptBR from './pt-BR.json';

// Every key path of a translation file, with nested objects flattened to dotted paths.
const keyPaths = (node: unknown, prefix = ''): string[] => {
  if (typeof node !== 'object' || node === null) {
    return [prefix];
  }
  return Object.entries(node).flatMap(([key, child]) =>
    keyPaths(child, prefix === '' ? key : `${prefix}.${key}`),
  );
};

describe('agent translation files', () => {
  it('agent en and pt-BR hold the same keys', () => {
    expect(keyPaths(ptBR).sort()).toStrictEqual(keyPaths(en).sort());
  });

  // AGW-15: no empty value in either file, and the window's own keys have the same placeholders in both languages.
  it('has no empty value, and the same {{placeholders}} in both languages (AGW-15)', () => {
    const values = (node: unknown): string[] =>
      typeof node === 'string'
        ? [node]
        : typeof node === 'object' && node !== null
          ? Object.values(node).flatMap(values)
          : [];
    for (const file of [en, ptBR]) {
      expect(values(file).filter((value) => value.trim() === '')).toStrictEqual([]);
    }
    const placeholders = (text: string) => (text.match(/\{\{\w+\}\}/g) ?? []).sort().join();
    const read = (file: unknown, path: string): string =>
      path.split('.').reduce<unknown>((node, key) => (node as Record<string, unknown>)[key], file) as string;
    for (const path of keyPaths(en)) {
      expect(placeholders(read(ptBR, path)), path).toBe(placeholders(read(en, path)));
    }
  });
});
