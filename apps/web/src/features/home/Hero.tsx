// The landing's first screen (SHM-01, SHM-02): the headline, the line under it and the calls, over the hero scene.
import { useTranslation } from 'react-i18next';
import { Cta } from '../../shared/cta/Cta.tsx';
import { HeroScene } from './HeroScene.tsx';
import { GHOST, HOW_HREF } from './anchors.ts';
import styles from './Hero.module.css';

export interface HeroProps {
  /** Whether the API offers Battle.net sign-in; without it the sign-in call is not shown (SHM-05). */
  bnetSignIn: boolean;
  /** Where the Battle.net sign-in starts. */
  bnetLoginPath: string;
}

export function Hero({ bnetSignIn, bnetLoginPath }: HeroProps) {
  const { t } = useTranslation();
  return (
    <section className={styles['hero']} aria-labelledby="home-headline">
      <HeroScene />
      <div className={styles['copy']}>
        <p className={styles['eyebrow']}>{t('home.hero.eyebrow')}</p>
        <h1 id="home-headline" className={styles['headline']}>
          {t('home.hero.headline')}
        </h1>
        <p className={styles['line']}>{t('home.hero.line')}</p>
        <div className={styles['actions']}>
          {bnetSignIn ? <Cta href={bnetLoginPath}>{t('home.hero.browse')}</Cta> : null}
          <Cta href={HOW_HREF} variant={GHOST}>
            {t('home.hero.how')}
          </Cta>
        </div>
      </div>
    </section>
  );
}
