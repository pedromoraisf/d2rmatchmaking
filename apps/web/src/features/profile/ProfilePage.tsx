// The Profile screen (PRF-01, artboard 07): the account, the desktop agent, the characters and Preferences, in that
// order. It takes what the site already reads and changes nothing about how it is read.
import type { CharacterView, MeResponse } from '@d2rmm/contracts';
import { useTranslation } from 'react-i18next';
import type { ApiClient } from '../../shared/api-client.ts';
import { AccountSection } from './AccountSection.tsx';
import { CharactersSection } from './CharactersSection.tsx';
import { PreferencesSection } from './PreferencesSection.tsx';
import styles from './profile.module.css';

export interface ProfilePageProps {
  session: MeResponse;
  client: ApiClient;
  characters: readonly CharacterView[];
  /** Called after a declaration is saved, so the characters are read again. */
  onDeclared: () => void;
  onSignedOut: () => void;
}

export function ProfilePage({ session, client, characters, onDeclared, onSignedOut }: ProfilePageProps) {
  const { t } = useTranslation();
  return (
    <div className={styles['page']}>
      <h2 className={styles['title']}>{t('profile.title')}</h2>
      <AccountSection session={session} client={client} onSignedOut={onSignedOut} />
      <CharactersSection characters={characters} client={client} onDeclared={onDeclared} />
      <PreferencesSection />
    </div>
  );
}
