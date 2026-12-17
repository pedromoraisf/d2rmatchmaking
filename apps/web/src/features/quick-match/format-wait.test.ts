import { describe, expect, it } from 'vitest';
import { formatWait } from './format-wait.ts';

describe('formatWait', () => {
  it.each([
    [0, '0:00'],
    [5, '0:05'],
    [59, '0:59'],
    [60, '1:00'],
    [65, '1:05'],
    [600, '10:00'],
    [59.9, '0:59'],
    [-3, '0:00'],
  ])('%s seconds read as %s', (seconds, text) => {
    expect(formatWait(seconds)).toBe(text);
  });
});
