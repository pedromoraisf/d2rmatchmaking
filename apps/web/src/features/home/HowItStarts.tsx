// The four steps from the landing to the first room (SHM-07, J4): what comes after signing in, before the visitor does it.
import { Tag } from '@d2rmm/design-system';
import { useTranslation } from 'react-i18next';
import { ACCENT, HOW_ID } from './anchors.ts';
import styles from './Home.module.css';

const STEPS = ['signIn', 'install', 'terms', 'code'] as const;

export function HowItStarts() {
  const { t } = useTranslation();
  return (
    <section id={HOW_ID} tabIndex={-1} className={styles['section']} aria-labelledby="home-how">
      <div className={styles['inner']}>
        <h2 id="home-how" className={styles['title']}>
          {t('home.how.title')}
        </h2>
        <p className={styles['lead']}>{t('home.how.intro')}</p>
        <ol className={styles['steps']}>
          {STEPS.map((step, index) => (
            <li key={step} className={styles['step']}>
              <Tag tone={ACCENT}>{index + 1}</Tag>
              <h3 className={styles['stepTitle']}>{t(`home.how.${step}.title`)}</h3>
              <p className={styles['help']}>{t(`home.how.${step}.help`)}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
