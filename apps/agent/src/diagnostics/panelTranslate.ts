// The panel's own translator (AGW-15): its strings live in `locales/`, which only the panel module reads, so a production
// build that never builds the panel holds none of them (AGW-14).
import i18next from 'i18next';
import type { Translate } from '../shared/labels.ts';
import type { AgentLanguage } from '../shared/language.ts';
import en from './locales/en.json';
import ptBR from './locales/pt-BR.json';

export function panelTranslator(language: AgentLanguage): Translate {
  const instance = i18next.createInstance();
  void instance.init({
    lng: language,
    fallbackLng: 'en',
    resources: { en: { translation: en }, 'pt-BR': { translation: ptBR } },
    interpolation: { escapeValue: false },
    initAsync: false,
  });
  return (key, values) => String(instance.t(key, values ?? {}));
}
