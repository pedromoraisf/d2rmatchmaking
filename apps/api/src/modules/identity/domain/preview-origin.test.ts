import { describe, expect, it } from 'vitest';
import { parseReturnOrigin } from './preview-origin.ts';

const DOMAIN = 'd2rmatchmaking.pages.dev';

describe('parseReturnOrigin', () => {
  it.each([
    'https://feat-f3-demo.d2rmatchmaking.pages.dev',
    'https://phase-preview.d2rmatchmaking.pages.dev',
    'https://staging.d2rmatchmaking.pages.dev',
    'https://a.d2rmatchmaking.pages.dev',
    `https://${'a'.repeat(63)}.d2rmatchmaking.pages.dev`,
    'https://0abc.d2rmatchmaking.pages.dev',
  ])('accepts %s', (text) => {
    expect(parseReturnOrigin(text, DOMAIN)).toEqual({ ok: true, value: text });
  });

  it.each([
    ['another site', 'https://evil.example'],
    ['the domain as a prefix of another', 'https://d2rmatchmaking.pages.dev.evil.example'],
    ['the domain as a label of another', 'https://x.d2rmatchmaking.pages.dev.evil.example'],
    ['two labels', 'https://a.b.d2rmatchmaking.pages.dev'],
    ['user information', 'https://user@feat-f3-demo.d2rmatchmaking.pages.dev'],
    ['user information hiding the host', 'https://feat-f3-demo.d2rmatchmaking.pages.dev@evil.example'],
    ['a port', 'https://feat-f3-demo.d2rmatchmaking.pages.dev:8443'],
    ['a path', 'https://feat-f3-demo.d2rmatchmaking.pages.dev/path'],
    ['a trailing slash', 'https://feat-f3-demo.d2rmatchmaking.pages.dev/'],
    ['a query', 'https://feat-f3-demo.d2rmatchmaking.pages.dev?x=1'],
    ['a fragment', 'https://feat-f3-demo.d2rmatchmaking.pages.dev#x'],
    ['a trailing dot', 'https://feat-f3-demo.d2rmatchmaking.pages.dev.'],
    ['http', 'http://feat-f3-demo.d2rmatchmaking.pages.dev'],
    ['a protocol-relative address', '//feat-f3-demo.d2rmatchmaking.pages.dev'],
    ['capitals', 'https://FEAT-F3-DEMO.d2rmatchmaking.pages.dev'],
    ['the apex', 'https://d2rmatchmaking.pages.dev'],
    ['an empty label', 'https://.d2rmatchmaking.pages.dev'],
    ['a trailing newline', 'https://feat-f3-demo.d2rmatchmaking.pages.dev\n'],
    ['a leading space', ' https://feat-f3-demo.d2rmatchmaking.pages.dev'],
    ['a tab', 'https://feat-f3-demo.d2rmatchmaking.pages.dev\t'],
    ['a look-alike label', 'https://fеat.d2rmatchmaking.pages.dev'],
    ['a 64 character label', `https://${'a'.repeat(64)}.d2rmatchmaking.pages.dev`],
    ['a leading hyphen', 'https://-abc.d2rmatchmaking.pages.dev'],
    ['a trailing hyphen', 'https://abc-.d2rmatchmaking.pages.dev'],
    ['an underscore', 'https://a_b.d2rmatchmaking.pages.dev'],
    ['a dot standing for a letter in the domain', 'https://abc.d2rmatchmakingXpages.dev'],
    ['the domain with a scheme', 'https://https://d2rmatchmaking.pages.dev'],
    ['an empty text', ''],
  ])('refuses %s', (_name, text) => {
    expect(parseReturnOrigin(text, DOMAIN)).toEqual({ ok: false, error: 'invalid' });
  });

  it('uses the allowed domain it is given', () => {
    expect(parseReturnOrigin('https://a.example.test', 'example.test').ok).toBe(true);
    expect(parseReturnOrigin('https://a.d2rmatchmaking.pages.dev', 'example.test').ok).toBe(false);
  });
});
