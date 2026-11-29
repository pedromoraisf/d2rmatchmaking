// The agent's download (SHM-07, FR-29): one link to the latest release, the SmartScreen note beside it while the installer
// is not code-signed (AGR-09), the signing policy and the source.
import { Panel } from '@d2rmm/design-system';
import { useTranslation } from 'react-i18next';
import { Cta } from '../../shared/cta/Cta.tsx';
import { DOWNLOAD_ID, DOWNLOAD_LABEL_ID } from './anchors.ts';
import styles from './Home.module.css';

export interface DownloadSectionProps {
  downloadUrl: string;
  policyPath: string;
  sourceUrl: string;
  /** Whether the latest installer is code-signed; the note shows only when it is not (AGR-09). */
  installerSigned: boolean;
}

export function DownloadSection({
  downloadUrl,
  policyPath,
  sourceUrl,
  installerSigned,
}: DownloadSectionProps) {
  const { t } = useTranslation();
  return (
    <div id={DOWNLOAD_ID} tabIndex={-1} className={styles['section']}>
      <div className={styles['inner']}>
        <Panel
          heading={<span id={DOWNLOAD_LABEL_ID}>{t('home.download.title')}</span>}
          headingLevel={2}
          aria-labelledby={DOWNLOAD_LABEL_ID}
        >
          <div className={styles['copy']}>
            <p>{t('home.download.text')}</p>
            {/* The link and the note share this paragraph: the note is "next to" the link (AGS-30). */}
            <p className={styles['actions']}>
              <Cta href={downloadUrl}>{t('app.downloadAgent')}</Cta>
              {installerSigned ? null : <span className={styles['note']}>{t('app.smartScreenNote')}</span>}
            </p>
            <p className={styles['links']}>
              <a href={policyPath}>{t('app.codeSigningLink')}</a>
              <a href={sourceUrl}>{t('app.sourceCode')}</a>
            </p>
          </div>
        </Panel>
      </div>
    </div>
  );
}
