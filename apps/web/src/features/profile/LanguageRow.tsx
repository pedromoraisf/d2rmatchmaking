// The site language (PRF-09): English or Portuguese (Brazil), changed at once and kept in this browser. The agent follows
// the Windows display language and the site cannot command it (rule 5), so the help line says so and nothing more.
import { Select } from '@d2rmm/design-system';
import { useTranslation } from 'react-i18next';
import { writeLanguageChoice } from '../../shared/language-choice.ts';
import type { SiteLanguage } from '../../shared/language.ts';
import { PreferenceRow } from './PreferenceRow.tsx';

const OPTIONS: readonly { value: SiteLanguage; key: string }[] = [
  { value: 'en', key: 'profile.preferences.language.en' },
  { value: 'pt-BR', key: 'profile.preferences.language.ptBR' },
];

const DEFAULT: SiteLanguage = OPTIONS[0]?.value ?? 'en';

export function LanguageRow() {
  const { t, i18n } = useTranslation();
  const current: SiteLanguage = i18n.language.toLowerCase().startsWith('pt') ? 'pt-BR' : 'en';
  return (
    <PreferenceRow help={t('profile.preferences.language.help')}>
      {(helpId) => (
        <Select
          label={t('profile.preferences.language.label')}
          aria-describedby={helpId}
          value={current}
          onChange={(event) => {
            const next = OPTIONS.find((option) => option.value === event.target.value)?.value ?? DEFAULT;
            void i18n.changeLanguage(next);
            // A browser that keeps nothing still shows the new language; it just forgets it on the next visit.
            writeLanguageChoice(next);
          }}
        >
          {OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {t(option.key)}
            </option>
          ))}
        </Select>
      )}
    </PreferenceRow>
  );
}
