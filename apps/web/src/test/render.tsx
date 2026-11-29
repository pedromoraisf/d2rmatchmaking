// Renders a component under a fresh i18n instance for the given browser languages (AD-040).
import { render, type RenderResult } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import { I18nextProvider } from 'react-i18next';
import { createI18n } from '../app/i18n.ts';

/** The element wrapped in a fresh i18n instance; for `rerender`, which would otherwise drop the provider. */
export function inLanguage(ui: ReactElement, languages: readonly string[] = ['en-US']): ReactElement {
  return <I18nextProvider i18n={createI18n(languages)}>{ui}</I18nextProvider>;
}

export function renderInLanguage(ui: ReactElement, languages: readonly string[] = ['en-US']): RenderResult {
  return render(inLanguage(ui, languages));
}

/** A wrapper that gives `renderHook` and `render` a fresh i18n instance for the given browser languages. */
export function i18nWrapper(languages: readonly string[] = ['en-US']) {
  const i18n = createI18n(languages);
  return function I18nWrapper({ children }: { children: ReactNode }) {
    return <I18nextProvider i18n={i18n}>{children}</I18nextProvider>;
  };
}
