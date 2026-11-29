// The Profile screen (PRF-01, artboard 07): the account, the desktop agent, the characters and Preferences, in that
// order. It takes what the site already reads and changes nothing about how it is read.
import type { AgentView, CharacterView, MeResponse, Region } from '@d2rmm/contracts';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { ApiClient } from '../../shared/api-client.ts';
import { AccountSection } from './AccountSection.tsx';
import { AgentSection } from './AgentSection.tsx';
import { CharactersSection } from './CharactersSection.tsx';
import { PreferencesSection } from './PreferencesSection.tsx';
import styles from './profile.module.css';

export interface ProfilePageProps {
  session: MeResponse;
  client: ApiClient;
  agent: AgentView | null;
  /** The pairing steps, composed by the app from the agents feature. */
  pairing: ReactNode;
  /** Called after the agent was revoked, so the site reads the agent again. */
  onRevoked: () => void;
  characters: readonly CharacterView[];
  /** Called after a declaration is saved, so the characters are read again. */
  onDeclared: () => void;
  /** Called with the region after it was stored, so the site's session carries it. */
  onRegionChanged: (region: Region) => void;
  onSignedOut: () => void;
}

export function ProfilePage({
  session,
  client,
  agent,
  pairing,
  onRevoked,
  characters,
  onDeclared,
  onRegionChanged,
  onSignedOut,
}: ProfilePageProps) {
  const { t } = useTranslation();
  return (
    <div className={styles['page']}>
      <h2 className={styles['title']}>{t('profile.title')}</h2>
      <AccountSection session={session} client={client} onSignedOut={onSignedOut} />
      <AgentSection agent={agent} client={client} pairing={pairing} onRevoked={onRevoked} />
      <CharactersSection characters={characters} client={client} onDeclared={onDeclared} />
      <PreferencesSection region={session.region} client={client} onRegionChanged={onRegionChanged} />
    </div>
  );
}
