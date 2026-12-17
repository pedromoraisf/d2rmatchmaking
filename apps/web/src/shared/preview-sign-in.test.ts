import { describe, expect, it } from 'vitest';
import {
  bnetLoginHref,
  BNET_LOGIN_PATH,
  codeToExchange,
  isPreviewOrigin,
  takeSignInCode,
} from './preview-sign-in.ts';

const CODE = 'A'.repeat(43);

function pageAt(url: string) {
  const target = new URL(url);
  const replaced: string[] = [];
  const location = { hash: target.hash, pathname: target.pathname, search: target.search } as Location;
  const history = {
    state: { kept: true },
    replaceState: (_state: unknown, _title: string, next: string) => {
      replaced.push(next);
    },
  } as unknown as History;
  return { location, history, replaced };
}

describe('isPreviewOrigin', () => {
  it.each([
    'https://feat-f3-demo.d2rmatchmaking.pages.dev',
    'https://phase-preview.d2rmatchmaking.pages.dev',
    'https://staging.d2rmatchmaking.pages.dev',
  ])('accepts %s', (origin) => {
    expect(isPreviewOrigin(origin)).toBe(true);
  });

  it.each([
    'https://d2rmatchmaking.pages.dev',
    'https://a.b.d2rmatchmaking.pages.dev',
    'http://feat.d2rmatchmaking.pages.dev',
    'https://feat.d2rmatchmaking.pages.dev:8443',
    'https://feat.d2rmatchmaking.pages.dev/',
    'https://d2rmatchmaking.pages.dev.evil.example',
    'https://evil.example',
    'http://127.0.0.1:8788',
    'https://-a.d2rmatchmaking.pages.dev',
  ])('refuses %s', (origin) => {
    expect(isPreviewOrigin(origin)).toBe(false);
  });
});

describe('bnetLoginHref', () => {
  it('names the preview as the return address', () => {
    expect(bnetLoginHref('https://feat-f3-demo.d2rmatchmaking.pages.dev')).toBe(
      `${BNET_LOGIN_PATH}?return=https%3A%2F%2Ffeat-f3-demo.d2rmatchmaking.pages.dev`,
    );
  });

  it('names nothing on the production site, the apex, or any other address', () => {
    for (const origin of [
      'https://d2rmatchmaking.pages.dev',
      'http://127.0.0.1:8788',
      'https://evil.example',
    ]) {
      expect(bnetLoginHref(origin)).toBe(BNET_LOGIN_PATH);
    }
  });
});

describe('takeSignInCode', () => {
  it('returns the code and removes the fragment, keeping the path and the query', () => {
    const page = pageAt(`https://x.d2rmatchmaking.pages.dev/profile?a=1#preview-sign-in=${CODE}`);

    expect(takeSignInCode(page.location, page.history)).toBe(CODE);
    expect(page.replaced).toEqual(['/profile?a=1']);
  });

  it.each(['short', `${CODE}x`, `${'!'.repeat(43)}`, ''])(
    'removes a malformed code %j and returns none',
    (bad) => {
      const page = pageAt(`https://x.d2rmatchmaking.pages.dev/#preview-sign-in=${bad}`);

      expect(takeSignInCode(page.location, page.history)).toBeNull();
      expect(page.replaced).toEqual(['/']);
    },
  );

  it('leaves another fragment alone', () => {
    const page = pageAt('https://x.d2rmatchmaking.pages.dev/#section');

    expect(takeSignInCode(page.location, page.history)).toBeNull();
    expect(page.replaced).toEqual([]);
  });

  it('does nothing with no fragment', () => {
    const page = pageAt('https://x.d2rmatchmaking.pages.dev/');
    expect(takeSignInCode(page.location, page.history)).toBeNull();
    expect(page.replaced).toEqual([]);
  });
});

describe('codeToExchange', () => {
  it('sends the code only from a preview', () => {
    expect(codeToExchange('https://feat.d2rmatchmaking.pages.dev', CODE)).toBe(CODE);
    expect(codeToExchange('https://d2rmatchmaking.pages.dev', CODE)).toBeNull();
    expect(codeToExchange('http://127.0.0.1:8788', CODE)).toBeNull();
    expect(codeToExchange('https://feat.d2rmatchmaking.pages.dev', null)).toBeNull();
  });
});
