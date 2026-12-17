import { act, cleanup, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LANGUAGE_KEY } from '../../shared/language-choice.ts';
import { createApiClient } from '../../shared/api-client.ts';
import { renderInLanguage } from '../../test/render.tsx';
import { PreferencesSection } from './PreferencesSection.tsx';

const AMERICAS = 'americas';
const section = (
  <PreferencesSection
    region={AMERICAS}
    client={createApiClient(() => Promise.resolve(new Response(null, { status: 204 })))}
    onRegionChanged={() => undefined}
  />
);

beforeEach(() => window.localStorage.clear());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

const language = () => screen.getByRole('combobox', { name: /Language|Idioma/ }) as HTMLSelectElement;

describe('the language row (PRF-09)', () => {
  it('starts on the browser language and offers the two languages', () => {
    renderInLanguage(section);
    expect(language().value).toBe('en');
    expect([...language().options].map((option) => option.text)).toStrictEqual([
      'English',
      'Português (Brasil)',
    ]);
  });

  it('says the agent follows the Windows display language, and claims nothing more', () => {
    renderInLanguage(section);
    expect(
      screen.getByText('The language of this site. The agent follows the Windows display language.'),
    ).toBeTruthy();
  });

  it('switches every string at once and keeps the choice in this browser', async () => {
    renderInLanguage(section);
    await userEvent.setup().selectOptions(language(), 'pt-BR');
    expect(screen.getByRole('region', { name: 'Preferências' })).toBeTruthy();
    expect(language().value).toBe('pt-BR');
    expect(window.localStorage.getItem(LANGUAGE_KEY)).toBe('pt-BR');
  });

  it('a new page load starts on the stored choice, over the browser language', () => {
    window.localStorage.setItem(LANGUAGE_KEY, 'pt-BR');
    renderInLanguage(section, ['en-US']);
    expect(screen.getByRole('region', { name: 'Preferências' })).toBeTruthy();
    expect(language().value).toBe('pt-BR');
  });

  it('can go back to English', async () => {
    renderInLanguage(section, ['pt-BR']);
    await userEvent.setup().selectOptions(language(), 'en');
    expect(screen.getByRole('region', { name: 'Preferences' })).toBeTruthy();
    expect(window.localStorage.getItem(LANGUAGE_KEY)).toBe('en');
  });

  it('still switches when the browser refuses to store anything', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    renderInLanguage(section);
    await act(async () => {
      await userEvent.setup().selectOptions(language(), 'pt-BR');
    });
    expect(screen.getByRole('region', { name: 'Preferências' })).toBeTruthy();
  });

  it('a browser whose storage throws on read falls back to its preferred language', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    renderInLanguage(section, ['pt-BR']);
    expect(screen.getByRole('region', { name: 'Preferências' })).toBeTruthy();
  });
});
