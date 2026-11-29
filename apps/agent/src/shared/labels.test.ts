import { describe, expect, it } from 'vitest';
import en from './locales/en.json';
import ptBR from './locales/pt-BR.json';
import { revealLabel, type Label } from './labels.ts';

const room = (overrides: { needsReveal?: boolean; matched?: boolean } = {}) => ({
  gameName: 'mmbaalh-12',
  needsReveal: false,
  matched: false,
  ...overrides,
});

// Every key path of a translation file, with nested objects flattened to dotted paths.
const keyPaths = (node: unknown, prefix = ''): string[] => {
  if (typeof node !== 'object' || node === null) {
    return [prefix];
  }
  return Object.entries(node).flatMap(([key, child]) =>
    keyPaths(child, prefix === '' ? key : `${prefix}.${key}`),
  );
};

describe('agent labels', () => {
  it('shows the reveal hint only while the masked name is unmatched (AGN-04)', () => {
    expect(revealLabel(null)).toBeNull();
    expect(revealLabel(room())).toBeNull();
    expect(revealLabel(room({ needsReveal: true }))).toStrictEqual({ key: 'room.revealHint' });
    expect(revealLabel(room({ needsReveal: true, matched: true }))).toBeNull();
  });

  it('uses only keys both translation files define', () => {
    const labels: (Label | null)[] = [revealLabel(room({ needsReveal: true }))];
    for (const label of labels) {
      expect(keyPaths(en)).toContain(label?.key);
      expect(keyPaths(ptBR)).toContain(label?.key);
    }
  });
});
