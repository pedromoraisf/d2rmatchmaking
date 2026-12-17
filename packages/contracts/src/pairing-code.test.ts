import { describe, expect, it } from 'vitest';
import { formatPairingCode, normalizePairingCode } from './pairing-code.ts';

describe('normalizePairingCode', () => {
  it('returns six digits unchanged', () => {
    expect(normalizePairingCode('123456')).toBe('123456');
  });

  it.each([
    ['a space', '123 456'],
    ['a hyphen', '123-456'],
    ['spaces before, inside and after', '  123 456  '],
    ['a tab', '123\t456'],
  ])('drops %s', (_name, raw) => {
    expect(normalizePairingCode(raw)).toBe('123456');
  });

  it('keeps a leading zero', () => {
    expect(normalizePairingCode('012 345')).toBe('012345');
  });

  it.each([
    ['five digits', '12345'],
    ['seven digits', '1234567'],
    ['empty', ''],
    ['only separators', ' - '],
    ['letters', 'abcdef'],
  ])('refuses %s', (_name, raw) => {
    expect(normalizePairingCode(raw)).toBeNull();
  });

  it('ignores letters mixed with six digits', () => {
    expect(normalizePairingCode('12a3456')).toBe('123456');
  });
});

describe('formatPairingCode', () => {
  it('groups the code in two groups of three', () => {
    expect(formatPairingCode('123456')).toBe('123 456');
  });

  it('keeps a leading zero', () => {
    expect(formatPairingCode('012345')).toBe('012 345');
  });

  it('is undone by normalizePairingCode', () => {
    expect(normalizePairingCode(formatPairingCode('987654'))).toBe('987654');
  });
});
