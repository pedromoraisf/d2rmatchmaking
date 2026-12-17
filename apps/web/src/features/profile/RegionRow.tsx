// The player's region (PRF-11): Americas, Europe or Asia. The room list and quick match use it from the next read; a
// ticket or a room the player already holds keeps its own region, so changing it never cancels anything (profile D-04).
import type { Region } from '@d2rmm/contracts';
import { Select } from '@d2rmm/design-system';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ApiClient } from '../../shared/api-client.ts';
import { PreferenceRow } from './PreferenceRow.tsx';
import styles from './profile.module.css';

const OPTIONS: readonly { value: Region; key: string }[] = [
  { value: 'americas', key: 'profile.preferences.region.americas' },
  { value: 'europe', key: 'profile.preferences.region.europe' },
  { value: 'asia', key: 'profile.preferences.region.asia' },
];

export interface RegionRowProps {
  /** The region the account holds now. */
  region: Region;
  client: ApiClient;
  /** Called with the region after it was stored, so the site's session carries it. */
  onChanged: (region: Region) => void;
}

export function RegionRow({ region, client, onChanged }: RegionRowProps) {
  const { t } = useTranslation();
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  async function choose(next: Region) {
    setSaving(true);
    const stored = await client.setRegion(next);
    setSaving(false);
    // A failed save keeps the old region on screen: the select shows the account's region, not the attempt.
    setFailed(!stored.ok);
    if (stored.ok) {
      onChanged(next);
    }
  }

  return (
    <PreferenceRow help={t('profile.preferences.region.help')}>
      {(helpId) => (
        <>
          <Select
            label={t('profile.preferences.region.label')}
            aria-describedby={helpId}
            value={region}
            disabled={saving}
            onChange={(event) => {
              const picked = OPTIONS.find((option) => option.value === event.target.value);
              if (picked !== undefined && picked.value !== region) {
                void choose(picked.value);
              }
            }}
          >
            {OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {t(option.key)}
              </option>
            ))}
          </Select>
          {failed ? (
            <p role="alert" className={styles['alert']}>
              {t('profile.preferences.region.failed')}
            </p>
          ) : null}
        </>
      )}
    </PreferenceRow>
  );
}
