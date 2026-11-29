// The Profile screen (PRF-01, artboard 07): the account, the desktop agent, the characters and Preferences, in that
// order. It takes what the site already reads and changes nothing about how it is read.
import type { MeResponse } from '@d2rmm/contracts';
import { useTranslation } from 'react-i18next';
import type { ApiClient } from '../../shared/api-client.ts';
import { AccountSection } from './AccountSection.tsx';
import { PreferencesSection } from './PreferencesSection.tsx';
import styles from './profile.module.css';

export interface ProfilePageProps {
  session: MeResponse;
  client: ApiClient;
  onSignedOut: () => void;
}

export function ProfilePage({ session, client, onSignedOut }: ProfilePageProps) {
  const { t } = useTranslation();
  return (
    <div className={styles['page']}>
      <h2 className={styles['title']}>{t('profile.title')}</h2>
      <AccountSection session={session} client={client} onSignedOut={onSignedOut} />
      <PreferencesSection />
    </div>
  );
}
