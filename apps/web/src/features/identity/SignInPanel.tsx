// Sign-in: the Battle.net link (IDB-01, offered only when the API has the credentials, IDB-06), the test sign-in on staging
// (AD-029), the message after a refused Battle.net sign-in (IDB-04), and sign-out (IDB-05).
import { type FormEvent, useState } from 'react';
import type { MeResponse } from '@d2rmm/contracts';
import { Button, ButtonLink, ProfileChip } from '@d2rmm/design-system';
import { useTranslation } from 'react-i18next';
import type { ApiClient, ApiFailure } from '../../shared/api-client.ts';
import { bnetLoginHref } from '../../shared/preview-sign-in.ts';
import { PROFILE_PATH } from '../../shared/profile-path.ts';
import styles from './SignInPanel.module.css';

const SIGNED_IN_CLASS = `${styles['panel']} ${styles['signedIn']}`;
const GHOST = 'ghost';
/** `sign-in` carries no style: it is the structural mark the journeys' steps find the signed-out controls by. */
const SIGNED_OUT_CLASS = `sign-in ${styles['panel']}`;

export { BNET_LOGIN_PATH } from '../../shared/preview-sign-in.ts';

export interface SignInPanelProps {
  client: ApiClient;
  staging: boolean;
  bnetSignIn: boolean;
  /** The callback left `?signin=failed` in the address: the last Battle.net sign-in did not finish. */
  bnetFailed: boolean;
  session: MeResponse | null;
  onSignedIn: (session: MeResponse) => void;
  onSignedOut: () => void;
}

export function SignInPanel({
  client,
  staging,
  bnetSignIn,
  bnetFailed,
  session,
  onSignedIn,
  onSignedOut,
}: SignInPanelProps) {
  const { t } = useTranslation();
  const [playerName, setPlayerName] = useState('');
  const [failure, setFailure] = useState<ApiFailure | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [signOutFailed, setSignOutFailed] = useState(false);

  async function signOut() {
    setSigningOut(true);
    const result = await client.signOut();
    setSigningOut(false);
    // A 401 means the session is already gone: the site is signed out either way.
    if (result.ok || result.failure === 'unauthenticated') {
      setSignOutFailed(false);
      onSignedOut();
    } else {
      setSignOutFailed(true);
    }
  }

  if (session !== null) {
    return (
      <section className={SIGNED_IN_CLASS}>
        {/* The chip leads to the profile (PRF-01). */}
        <ProfileChip
          href={PROFILE_PATH}
          initial={(Array.from(session.displayName)[0] ?? '').toUpperCase()}
          name={t('signIn.signedInAs', { name: session.displayName })}
        />
        {/* A refused Battle.net callback leaves the earlier session in place: the player still sees why (IDB-04). */}
        {bnetFailed ? (
          <p role="alert" className={styles['alert']}>
            {t('signIn.bnetFailed')}
          </p>
        ) : null}
        <Button variant={GHOST} loading={signingOut} onClick={() => void signOut()}>
          {t('signIn.signOut')}
        </Button>
        {signOutFailed ? (
          <p role="alert" className={styles['alert']}>
            {t('app.error')}
          </p>
        ) : null}
      </section>
    );
  }
  if (!staging && !bnetSignIn && !bnetFailed) {
    return null;
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    const login = await client.testLogin(playerName);
    if (!login.ok) {
      setSubmitting(false);
      setFailure(login.failure);
      return;
    }
    const me = await client.me();
    setSubmitting(false);
    if (me.ok) {
      setFailure(null);
      onSignedIn(me.value);
    } else {
      setFailure(me.failure);
    }
  }

  return (
    <section className={SIGNED_OUT_CLASS}>
      {bnetSignIn ? (
        <ButtonLink href={bnetLoginHref(window.location.origin)}>{t('signIn.bnetLink')}</ButtonLink>
      ) : null}
      {bnetFailed ? (
        <p role="alert" className={styles['alert']}>
          {t('signIn.bnetFailed')}
        </p>
      ) : null}
      {staging ? (
        <div className={styles['test']}>
          <p className={styles['caption']}>{t('signIn.heading')}</p>
          <form className={styles['form']} onSubmit={(event) => void submit(event)}>
            <label className={styles['field']}>
              {t('signIn.playerName')}
              <input
                className={styles['input']}
                name="playerName"
                value={playerName}
                onChange={(event) => setPlayerName(event.target.value)}
              />
            </label>
            <Button type="submit" loading={submitting}>
              {t('signIn.submit')}
            </Button>
          </form>
          {failure !== null ? (
            <p role="alert" className={styles['alert']}>
              {failure === 'invalid' ? t('signIn.invalidName') : t('app.error')}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
