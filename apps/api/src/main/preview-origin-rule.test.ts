import { describe, expect, it } from 'vitest';
import { previewOriginRule } from './preview-origin-rule.ts';

const DOMAIN = 'd2rmatchmaking.pages.dev';

describe('previewOriginRule', () => {
  it('is no rule when the mode is off', () => {
    expect(previewOriginRule(undefined)).toBeUndefined();
  });

  it('accepts one label under the domain and nothing else', () => {
    const rule = previewOriginRule(DOMAIN);
    expect(rule?.('https://feat-f3-demo.d2rmatchmaking.pages.dev')).toBe(true);
    for (const origin of [
      'https://d2rmatchmaking.pages.dev',
      'https://a.b.d2rmatchmaking.pages.dev',
      'http://a.d2rmatchmaking.pages.dev',
      'https://a.d2rmatchmaking.pages.dev:8443',
      'https://evil.example',
      '',
    ]) {
      expect(rule?.(origin), origin).toBe(false);
    }
  });

  it('follows the domain it is given', () => {
    expect(previewOriginRule('example.test')?.('https://a.example.test')).toBe(true);
    expect(previewOriginRule('example.test')?.('https://a.d2rmatchmaking.pages.dev')).toBe(false);
  });
});
