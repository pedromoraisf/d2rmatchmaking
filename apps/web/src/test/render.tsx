// Renders a component under a fresh i18n instance for the given browser languages (AD-040).
import { render, type RenderResult } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import { I18nextProvider } from 'react-i18next';
import { createI18n } from '../app/i18n.ts';

export function renderInLanguage(ui: ReactElement, languages: readonly string[] = ['en-US']): RenderResult {
  return render(<I18nextProvider i18n={createI18n(languages)}>{ui}</I18nextProvider>);
}

/** A wrapper that gives `renderHook` and `render` a fresh i18n instance for the given browser languages. */
export function i18nWrapper(languages: readonly string[] = ['en-US']) {
  const i18n = createI18n(languages);
  return function I18nWrapper({ children }: { children: ReactNode }) {
    return <I18nextProvider i18n={i18n}>{children}</I18nextProvider>;
  };
}
