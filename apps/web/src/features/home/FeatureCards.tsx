// The five things the product does, as static cards (SHM-06). No rating or season claim: Ranking is F5.
import { Panel } from '@d2rmm/design-system';
import { useTranslation } from 'react-i18next';
import styles from './Home.module.css';

const FEATURES = ['openRooms', 'quickMatch', 'presence', 'names', 'languages'] as const;

export function FeatureCards() {
  const { t } = useTranslation();
  return (
    <section className={`${styles['section']} ${styles['alt']}`} aria-labelledby="home-features">
      <div className={styles['inner']}>
        <h2 id="home-features" className={styles['title']}>
          {t('home.features.title')}
        </h2>
        <p className={styles['lead']}>{t('home.features.intro')}</p>
        <ul className={styles['cards']}>
          {FEATURES.map((feature) => (
            <li key={feature}>
              <Panel heading={t(`home.features.${feature}.title`)} headingLevel={3}>
                <p className={styles['cardText']}>{t(`home.features.${feature}.text`)}</p>
              </Panel>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
