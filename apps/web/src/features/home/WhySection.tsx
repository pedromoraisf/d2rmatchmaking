// Why the in-game lobby falls short, and what the filters are (SHM-06). Labels only: no sample rooms, no counts.
import { Panel, Tag } from '@d2rmm/design-system';
import { useTranslation } from 'react-i18next';
import { ACCENT } from './anchors.ts';
import styles from './Home.module.css';

export function WhySection() {
  const { t } = useTranslation();
  return (
    <section className={styles['section']} aria-labelledby="home-why">
      <div className={`${styles['inner']} ${styles['split']}`}>
        <div className={styles['copy']}>
          <h2 id="home-why" className={styles['title']}>
            {t('home.why.title')}
          </h2>
          <p>{t('home.why.p1')}</p>
          <p>{t('home.why.p2')}</p>
        </div>
        <Panel heading={t('home.why.filtersLabel')} headingLevel={3}>
          <dl className={styles['filters']}>
            <div>
              <dt>{t('home.why.activity')}</dt>
              <dd>{t('home.why.activityValue')}</dd>
            </div>
            <div>
              <dt>{t('home.why.difficulty')}</dt>
              <dd>
                <Tag>{t('home.why.normal')}</Tag>
                <Tag>{t('home.why.nightmare')}</Tag>
                <Tag>{t('home.why.hell')}</Tag>
              </dd>
            </div>
            <div>
              <dt>{t('home.why.mode')}</dt>
              <dd>
                <Tag>{t('home.why.ladder')}</Tag>
                <Tag>{t('home.why.nonLadder')}</Tag>
                <Tag>{t('home.why.softcore')}</Tag>
                <Tag>{t('home.why.hardcore')}</Tag>
              </dd>
            </div>
            <div>
              <dd>
                <Tag tone={ACCENT}>{t('home.why.match')}</Tag>
                <Tag tone={ACCENT}>{t('home.why.freeSlot')}</Tag>
              </dd>
            </div>
          </dl>
        </Panel>
      </div>
    </section>
  );
}
