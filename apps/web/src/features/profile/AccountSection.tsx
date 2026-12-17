// The account: the Battle.net name, how the player signed in and Sign out (PRF-01).
import type { MeResponse } from '@d2rmm/contracts';
import { Button, Panel } from '@d2rmm/design-system';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ApiClient } from '../../shared/api-client.ts';
import styles from './profile.module.css';

const GHOST = 'ghost';

export interface AccountSectionProps {
  session: MeResponse;
  client: ApiClient;
  onSignedOut: () => void;
}

export function AccountSection({ session, client, onSignedOut }: AccountSectionProps) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function signOut() {
    setBusy(true);
    const result = await client.signOut();
    setBusy(false);
    // A 401 means the session is already gone: the site is signed out either way (IDB-05).
    if (result.ok || result.failure === 'unauthenticated') {
      setFailed(false);
      onSignedOut();
    } else {
      setFailed(true);
    }
  }

  return (
    <Panel heading={t('profile.account.heading')} aria-label={t('profile.account.heading')} headingLevel={2}>
      <p className={styles['name']}>{session.displayName}</p>
      <p className={styles['muted']}>{t('profile.account.signedInWith')}</p>
      <div className={styles['actions']}>
        <Button variant={GHOST} loading={busy} onClick={() => void signOut()}>
          {t('profile.account.signOut')}
        </Button>
      </div>
      {failed ? (
        <p role="alert" className={styles['alert']}>
          {t('profile.account.failed')}
        </p>
      ) : null}
    </Panel>
  );
}
