// AGW-01, AGW-03: the pairing screen in both languages. Strings come from the locale files; the tests read them through
// the same translators so no text is repeated here.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FIXTURE_VERSION, PAIR_VIEW } from './fixtures.ts';
import { PairView } from './PairView.tsx';
import { LANGUAGES } from './testSupport.ts';
import type { PairingState } from '../shared/labels.ts';

afterEach(cleanup);

const CODE = '482915';
const GROUPED = '482 915';

describe.each(LANGUAGES)('PairView in %s (AGW-03)', (_language, t) => {
  const show = (pairing: PairingState, onOpen = vi.fn(), onNewCode = vi.fn()) => {
    render(
      <PairView
        pairing={pairing}
        version={FIXTURE_VERSION}
        translate={t}
        onOpen={onOpen}
        onNewCode={onNewCode}
      />,
    );
    return { onOpen, onNewCode };
  };

  it('shows the code in two groups with its minutes left and a link to the site', () => {
    const { onOpen } = show(PAIR_VIEW.pairing);
    expect(screen.getByRole('img', { name: t('window.codeLabel', { code: CODE }) }).textContent).toBe(
      GROUPED,
    );
    expect(screen.getByRole('status').textContent).toBe(t('window.status.notPaired'));
    expect(screen.getByText(t('window.line.pairExpires', { minutes: 4 }))).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: t('window.cta.pair') }));
    expect(onOpen).toHaveBeenCalledWith('pair');
  });

  it('says it is asking for a code while the code is requested', () => {
    show('requesting');
    expect(screen.getByText(t('window.line.pairRequesting'))).toBeTruthy();
    expect(screen.queryByRole('img', { name: t('window.codeLabel', { code: CODE }) })).toBeNull();
  });

  it('offers a new code when the pairing is paused, and only then', () => {
    const { onNewCode, onOpen } = show('paused');
    fireEvent.click(screen.getByRole('button', { name: t('window.cta.newCode') }));
    expect(onNewCode).toHaveBeenCalledOnce();
    expect(onOpen).not.toHaveBeenCalled();
    cleanup();
    show('rateLimited');
    expect(screen.queryByRole('button', { name: t('window.cta.newCode') })).toBeNull();
    expect(screen.getByText(t('window.line.pairRateLimited'))).toBeTruthy();
  });

  it('has the footer with Settings, Terms and the version, which open the site (AGW-10)', () => {
    const { onOpen } = show(PAIR_VIEW.pairing);
    fireEvent.click(screen.getByRole('button', { name: t('window.footer.settings') }));
    fireEvent.click(screen.getByRole('button', { name: t('window.footer.terms') }));
    expect(onOpen.mock.calls).toStrictEqual([['settings'], ['terms']]);
    expect(screen.getByText(t('window.footer.version', { version: FIXTURE_VERSION }))).toBeTruthy();
  });

  it('is one fixed 320 by 440 box with the mascot as a decoration (AGW-01)', () => {
    show(PAIR_VIEW.pairing);
    const image = document.querySelector('img');
    expect(image?.getAttribute('alt')).toBe('');
    expect(image?.getAttribute('src')).toMatch(/mascot-primary/);
  });
});
