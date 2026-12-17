// Pairing, in three steps (FR-03, J4, SHM-08): download and install the agent, read the 6-digit code it shows after the
// capture terms, and type the code here. The panel becomes "Agent paired" once the API binds the agent (AWS-06, AWS-08);
// rate limits and bad codes have their own messages (AWS-07, AWS-08).
import { normalizePairingCode } from '@d2rmm/contracts';
import { Button, ButtonLink, Panel, StatusDot, Tag } from '@d2rmm/design-system';
import { type FormEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ApiClient, ApiFailure } from '../../shared/api-client.ts';
import styles from './PairingSteps.module.css';

const ONLINE = 'online';
const ACCENT = 'accent';
/** `pairing` carries no style: it is the structural mark the journeys' steps find the pairing screen by. */
const PAIRING_CLASS = 'pairing';

export interface PairingStepsProps {
  client: ApiClient;
  paired: boolean;
  onPaired: () => void;
  /** The latest installer (FR-29); the page's only download link while the steps show. */
  downloadUrl: string;
  /** Whether the installer is code-signed; the SmartScreen note shows only when it is not (AGR-09). */
  installerSigned: boolean;
}

export function PairingSteps({ client, paired, onPaired, downloadUrl, installerSigned }: PairingStepsProps) {
  const { t } = useTranslation();
  const [code, setCode] = useState('');
  const [failure, setFailure] = useState<ApiFailure | null>(null);
  const [pairing, setPairing] = useState(false);

  if (paired) {
    return (
      <p role="status" className={styles['paired']}>
        <StatusDot status={ONLINE} label={t('pairing.paired')} />
        <span>{t('pairing.paired')}</span>
      </p>
    );
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPairing(true);
    // PCF-02: send the code as stored (digits only); a text with no six digits goes as typed and the API refuses it.
    const result = await client.pair(normalizePairingCode(code) ?? code);
    setPairing(false);
    if (result.ok) {
      setFailure(null);
      onPaired();
    } else {
      setFailure(result.failure);
    }
  }

  return (
    <Panel className={PAIRING_CLASS} heading={t('pairing.title')} headingLevel={2}>
      <ol className={styles['steps']}>
        <li className={styles['step']}>
          <Tag tone={ACCENT}>1</Tag>
          <h3 className={styles['title']}>{t('pairing.steps.install.title')}</h3>
          <p className={styles['help']}>{t('pairing.steps.install.help')}</p>
          {/* The link and the note share this paragraph: the note is "next to" the link (AGS-30). */}
          <p className={styles['download']}>
            <ButtonLink href={downloadUrl}>{t('app.downloadAgent')}</ButtonLink>
            {installerSigned ? null : <span className={styles['note']}>{t('app.smartScreenNote')}</span>}
          </p>
        </li>
        <li className={styles['step']}>
          <Tag tone={ACCENT}>2</Tag>
          <h3 className={styles['title']}>{t('pairing.steps.code.title')}</h3>
          <p className={styles['help']}>{t('pairing.steps.code.help')}</p>
        </li>
        <li className={styles['step']}>
          <Tag tone={ACCENT}>3</Tag>
          <h3 className={styles['title']}>{t('pairing.steps.type.title')}</h3>
          <p className={styles['help']}>{t('pairing.steps.type.help')}</p>
          <form className={styles['form']} onSubmit={(event) => void submit(event)}>
            <label className={styles['field']}>
              {t('pairing.codeLabel')}
              <input
                className={styles['input']}
                name="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                value={code}
                onChange={(event) => setCode(event.target.value)}
              />
            </label>
            <Button type="submit" loading={pairing}>
              {t('pairing.submit')}
            </Button>
          </form>
          {failure !== null ? (
            <p role="alert" className={styles['alert']}>
              {pairingMessage(failure, t)}
            </p>
          ) : null}
        </li>
      </ol>
    </Panel>
  );
}

function pairingMessage(failure: ApiFailure, t: (key: string) => string): string {
  switch (failure) {
    case 'invalid':
      return t('pairing.invalidCode');
    case 'rate-limited':
      return t('pairing.tooManyAttempts');
    default:
      return t('app.error');
  }
}
