// What the read-only agent does, never does, and that it is open source (SHM-06; AGENTS.md rule 5).
import { Panel } from '@d2rmm/design-system';
import { useTranslation } from 'react-i18next';
import { AGENT_ID } from './anchors.ts';
import styles from './Home.module.css';

const DOES = ['does1', 'does2', 'does3'] as const;
const NEVER = ['never1', 'never2', 'never3', 'never4', 'never5'] as const;
const OPEN = ['open1', 'open2'] as const;

export function AgentSection() {
  const { t } = useTranslation();
  const lists = [
    { title: 'doesTitle', items: DOES, tone: 'does' },
    { title: 'neverTitle', items: NEVER, tone: 'never' },
    { title: 'openTitle', items: OPEN, tone: 'open' },
  ] as const;
  return (
    <section
      id={AGENT_ID}
      tabIndex={-1}
      className={`${styles['section']} ${styles['alt']}`}
      aria-labelledby="home-agent"
    >
      <div className={styles['inner']}>
        <h2 id="home-agent" className={styles['title']}>
          {t('home.agent.title')}
        </h2>
        <p className={styles['lead']}>{t('home.agent.intro')}</p>
        <div className={styles['lists']}>
          {lists.map((list) => (
            <Panel key={list.title} heading={t(`home.agent.${list.title}`)} headingLevel={3}>
              <ul className={[styles['list'], styles[list.tone]].filter(Boolean).join(' ')}>
                {list.items.map((item) => (
                  <li key={item}>{t(`home.agent.${item}`)}</li>
                ))}
              </ul>
            </Panel>
          ))}
        </div>
      </div>
    </section>
  );
}
