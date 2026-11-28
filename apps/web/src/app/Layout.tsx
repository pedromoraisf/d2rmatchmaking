// The frame of every page (SHL-02, SHL-03, SHL-05, SHL-06, DSY-16): the design system's page shell, with its header (the
// brand, the Open rooms entry, the agent's state and the account or the sign-in controls), a main column, a status
// column with the agent panel and the agent download (AWS-17, AWS-38), and the footer with the non-affiliation notice.
import { Header, PageShell } from '@d2rmm/design-system';
import { useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { currentTier, subscribeTier } from '../shared/telemetry-tier.ts';
import { CODE_SIGNING_PATH } from './signing-policy.ts';

export const AGENT_DOWNLOAD_URL =
  'https://github.com/pedromoraisf/d2rmatchmaking/releases/latest/download/D2RMatchMaking-setup.exe';

// The mark beside the title, drawn with the design system's colours (the real mascot arrives with site-home).
const MARK_FRAME: CSSProperties = { stroke: 'var(--color-gold)' };
const MARK_FILL: CSSProperties = { fill: 'var(--color-blood-deep)', stroke: 'var(--color-gold)' };
const MARK_CROSS: CSSProperties = { stroke: 'var(--color-gold-bright)' };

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
}

export function Layout({
  children,
  agent = null,
  account = null,
  status = null,
  installerSigned = false,
}: LayoutProps) {
  const { t } = useTranslation();
  const tier = useSyncExternalStore(subscribeTier, currentTier);
  // The one entry the site has until the room list brings Ranking's neighbours (Ranking joins in F5).
  const nav = [{ key: 'rooms', label: t('nav.openRooms'), href: '/', current: true }];
  return (
    <>
      {tier === 'full' ? (
        <p className="recording-notice" role="note">
          {t('app.recordingNotice')}
        </p>
      ) : null}
      <PageShell
        skipLabel={t('nav.skip')}
        header={
          <Header
            brand={
              <div className="brand">
                <svg width="34" height="34" viewBox="0 0 40 40" aria-hidden="true" focusable="false">
                  <path d="M20 2 L36 20 L20 38 L4 20 Z" fill="none" style={MARK_FRAME} strokeWidth="1.4" />
                  <path d="M20 9 L29 20 L20 31 L11 20 Z" style={MARK_FILL} strokeWidth="1" />
                  <path d="M20 13 V27 M14.5 20 H25.5" style={MARK_CROSS} strokeWidth="1.4" />
                </svg>
                <h1>{t('app.title')}</h1>
              </div>
            }
            navLabel={t('nav.label')}
            nav={nav}
            agentStatus={agent}
            profile={account}
          />
        }
        footer={
          <>
            <p>{t('app.notice')}</p>
            <p>
              <a href={CODE_SIGNING_PATH}>{t('app.codeSigningLink')}</a>
            </p>
          </>
        }
      >
        <div className="play">
          <div className="stack">{children}</div>
          <aside className="side" aria-label={t('status.label')}>
            {status !== null ? <section className="panel">{status}</section> : null}
            <section className="panel">
              <p>
                <a href={AGENT_DOWNLOAD_URL}>{t('app.downloadAgent')}</a>{' '}
                {installerSigned ? null : <span className="muted">{t('app.smartScreenNote')}</span>}
              </p>
            </section>
          </aside>
        </div>
      </PageShell>
    </>
  );
}
