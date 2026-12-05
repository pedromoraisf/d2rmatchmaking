// The frame of every page (SHL-02, SHL-03, SHL-05, SHL-06, DSY-16): the design system's page shell, with its header (the
// brand, the Open rooms entry, the agent's state and the account or the sign-in controls), a main column, a status
// column with the agent panel and the agent download (AWS-17, AWS-38), and the footer with the non-affiliation notice.
import { Header, PageShell } from '@d2rmm/design-system';
import { useSyncExternalStore, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { currentTier, subscribeTier } from '../shared/telemetry-tier.ts';
import styles from './Layout.module.css';
import { CODE_SIGNING_PATH, REPOSITORY_URL } from './signing-policy.ts';

export const AGENT_DOWNLOAD_URL =
  'https://github.com/pedromoraisf/d2rmatchmaking/releases/latest/download/D2RMatchMaking-setup.exe';

export interface LayoutProps {
  /** The main column: the player's content. */
  children: ReactNode;
  /** The header's agent state; null when signed out. */
  agent?: ReactNode;
  /** The header's account, or the sign-in controls when signed out. */
  account?: ReactNode;
  /** The status column's agent panel; null when there is none to show. */
  status?: ReactNode;
  /** Whether the latest installer is code-signed, read once in main.tsx; the SmartScreen note shows only when it is not (AGR-09). */
  installerSigned?: boolean;
  /**
   * The landing page's frame (SHM-01, SHM-09): the brand is a link to `/` and not the page's `h1` (the page brings its own),
   * the navigation is the page's own anchors, and the content takes the full width with no status column.
   */
  landing?: boolean;
  /**
   * A page that takes the full width with no status column (the profile, PRF-01): the header keeps its usual brand and
   * navigation, and the content is the page's own.
   */
  bare?: boolean;
  /** The status column's pairing steps, which are a framed panel of their own and so need no wrapper (SHM-08). */
  pairing?: ReactNode;
  /**
   * The open rooms screen's frame (LYF-02): the content takes up to 1320 px and the status panels sit in a row above it,
   * not in a 320 px column beside it, so the room table has the width its five columns need.
   */
  wide?: boolean;
  /** Whether the status column carries the agent download (default true); the pairing steps carry it themselves (SHM-08). */
  showDownload?: boolean;
}

export function Layout({
  children,
  agent = null,
  account = null,
  status = null,
  pairing = null,
  installerSigned = false,
  landing = false,
  bare = false,
  wide = false,
  showDownload = true,
}: LayoutProps) {
  const { t } = useTranslation();
  const tier = useSyncExternalStore(subscribeTier, currentTier);
  // The one entry the site has until the room list brings Ranking's neighbours (Ranking joins in F5).
  const nav = landing
    ? [
        { key: 'how', label: t('nav.howItWorks'), href: '#how-it-works' },
        { key: 'agent', label: t('nav.theAgent'), href: '#agent' },
      ]
    : [{ key: 'rooms', label: t('nav.openRooms'), href: '/', current: true }];
  // The status panels: a column beside the content, or (wide) a row above it, ahead of it in reading order too.
  const statusColumn = (
    <aside className={wide ? styles['strip'] : 'side'} aria-label={t('status.label')}>
      {status !== null ? <section className="panel">{status}</section> : null}
      {pairing}
      {showDownload ? (
        <section className="panel">
          <p>
            <a href={AGENT_DOWNLOAD_URL}>{t('app.downloadAgent')}</a>{' '}
            {installerSigned ? null : <span className="muted">{t('app.smartScreenNote')}</span>}
          </p>
        </section>
      ) : null}
    </aside>
  );
  return (
    <>
      {tier === 'full' ? (
        <p className="recording-notice" role="note">
          {t('app.recordingNotice')}
        </p>
      ) : null}
      <PageShell
        flush={landing}
        skipLabel={t('nav.skip')}
        header={
          <Header
            brand={
              landing ? (
                <a href="/" className={styles['brand']}>
                  <img src="/brand/d2rmm-mascot-primary.svg" alt="" className={styles['mark']} />
                  <span className={styles['title']}>{t('app.title')}</span>
                </a>
              ) : (
                <div className={styles['brand']}>
                  <img src="/brand/d2rmm-mascot-primary.svg" alt="" className={styles['mark']} />
                  <h1 className={styles['title']}>{t('app.title')}</h1>
                </div>
              )
            }
            navLabel={t('nav.label')}
            nav={nav}
            agentStatus={agent}
            profile={account}
          />
        }
        footer={
          <div className={styles['footer']}>
            <p>{t('app.notice')}</p>
            <p>{t('app.trademark')}</p>
            <p>
              <a href={CODE_SIGNING_PATH}>{t('app.codeSigningLink')}</a> ·{' '}
              <a href={REPOSITORY_URL}>{t('app.sourceCode')}</a>
            </p>
          </div>
        }
      >
        {landing || bare ? (
          <div className={styles['landing']}>{children}</div>
        ) : (
          <div className={wide ? styles['wide'] : 'play'}>
            {wide ? statusColumn : null}
            <div className="stack">{children}</div>
            {wide ? null : statusColumn}
          </div>
        )}
      </PageShell>
    </>
  );
}
