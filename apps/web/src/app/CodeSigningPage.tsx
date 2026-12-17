// The code signing policy (AGR-08): the page SignPath Foundation asks a project to publish. It needs no sign-in and no API.
import { Panel } from '@d2rmm/design-system';
import { useTranslation } from 'react-i18next';
import styles from './CodeSigningPage.module.css';
import { REPOSITORY_URL, SIGNING_ROLES } from './signing-policy.ts';

const TITLE_ID = 'signing-title';

export function CodeSigningPage() {
  const { t } = useTranslation();
  return (
    <Panel className={styles['page']} aria-labelledby={TITLE_ID}>
      <h2 id={TITLE_ID} className={styles['title']}>
        {t('signing.title')}
      </h2>
      <p>{t('signing.project')}</p>
      <p>{t('signing.provider')}</p>

      <section className={styles['section']} aria-labelledby="signing-roles">
        <h3 className={styles['heading']} id="signing-roles">
          {t('signing.rolesTitle')}
        </h3>
        <p>{t('signing.rolesIntro')}</p>
        <ul>
          {SIGNING_ROLES.map(({ role, handle }) => (
            <li key={role}>
              {t(`signing.roles.${role}`)}: <a href={`https://github.com/${handle}`}>@{handle}</a>
            </li>
          ))}
        </ul>
      </section>

      <section className={styles['section']} aria-labelledby="signing-program">
        <h3 className={styles['heading']} id="signing-program">
          {t('signing.programTitle')}
        </h3>
        <p>{t('signing.program')}</p>
      </section>

      <section className={styles['section']} aria-labelledby="signing-privacy">
        <h3 className={styles['heading']} id="signing-privacy">
          {t('signing.privacyTitle')}
        </h3>
        <p>{t('signing.privacyRule')}</p>
        <p>{t('signing.privacyData')}</p>
      </section>

      <p>
        <a href={REPOSITORY_URL}>{t('signing.source')}</a> ·{' '}
        <a href={`${REPOSITORY_URL}/issues`}>{t('signing.contact')}</a>
      </p>
    </Panel>
  );
}
