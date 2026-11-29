// The closing call (SHM-05, SHM-07): sign in, or get the agent first. The sign-in call is shown only when the API offers it.
import { useTranslation } from 'react-i18next';
import { Cta } from '../../shared/cta/Cta.tsx';
import { DOWNLOAD_HREF, GHOST } from './anchors.ts';
import styles from './Home.module.css';

export interface FinalCallProps {
  bnetSignIn: boolean;
  bnetLoginPath: string;
}

export function FinalCall({ bnetSignIn, bnetLoginPath }: FinalCallProps) {
  const { t } = useTranslation();
  return (
    <section className={`${styles['section']} ${styles['final']}`} aria-labelledby="home-final">
      <div className={styles['inner']}>
        <img src="/brand/d2rmm-mascot-wink.svg" alt="" width={96} height={96} />
        <h2 id="home-final" className={styles['title']}>
          {t('home.final.title')}
        </h2>
        <p className={styles['lead']}>{t('home.final.text')}</p>
        <div className={styles['actions']}>
          {bnetSignIn ? <Cta href={bnetLoginPath}>{t('home.final.signIn')}</Cta> : null}
          <Cta href={DOWNLOAD_HREF} variant={GHOST}>
            {t('home.final.getAgent')}
          </Cta>
        </div>
      </div>
    </section>
  );
}
