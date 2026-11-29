// The Preferences section (PRF-09 to PRF-12): a list of rows. The accept hotkey is described in words, never shown as the
// player's key and never set here: it lives on the PC, the player can change it in the agent's options, and the site
// sends the agent data only (rule 5, maintainer 2026-11-29). The sightings switch of F4 becomes one more row.
import type { Region } from '@d2rmm/contracts';
import { Panel } from '@d2rmm/design-system';
import { useTranslation } from 'react-i18next';
import { AGENT_HOTKEY } from '../../shared/agent-hotkey.ts';
import { LanguageRow } from './LanguageRow.tsx';
import type { ApiClient } from '../../shared/api-client.ts';
import { PreferenceRow } from './PreferenceRow.tsx';
import { RegionRow } from './RegionRow.tsx';
import styles from './profile.module.css';

export interface PreferencesSectionProps {
  region: Region;
  client: ApiClient;
  onRegionChanged: (region: Region) => void;
}

export function PreferencesSection({ region, client, onRegionChanged }: PreferencesSectionProps) {
  const { t } = useTranslation();
  return (
    <Panel
      heading={t('profile.preferences.heading')}
      aria-label={t('profile.preferences.heading')}
      headingLevel={2}
    >
      <ul className={styles['rows']}>
        <LanguageRow />
        <RegionRow region={region} client={client} onChanged={onRegionChanged} />
        <PreferenceRow
          label={t('profile.preferences.hotkey.label')}
          help={t('profile.preferences.hotkey.help', { hotkey: AGENT_HOTKEY })}
        >
          {() => null}
        </PreferenceRow>
      </ul>
    </Panel>
  );
}
