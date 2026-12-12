// The desktop agent (PRF-06 to PRF-08, FR-04, FR-05): its state and what it reports, revoking it behind a confirmation,
// and pairing another PC in place of the current one. The agent only reads the game window; the section says so.
import type { AgentView } from '@d2rmm/contracts';
import { Button, Dialog, Panel, StatusDot, type Status } from '@d2rmm/design-system';
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { ApiClient } from '../../shared/api-client.ts';
import { agentSectionShown, type AgentSectionState } from './profile-state.ts';
import styles from './profile.module.css';

const GHOST = 'ghost';

// The mark of each state: a connected agent is online, a paired one that is not connected needs attention, and no agent is
// neutral. The text beside it says the same, so the colour never carries the state alone.
const MARK: Record<AgentSectionState, Status> = { online: 'online', offline: 'attention', none: 'offline' };

export interface AgentSectionProps {
  agent: AgentView | null;
  client: ApiClient;
  /** The pairing steps (the agents feature's own component, composed by the app); `paired` is always false here. */
  pairing: ReactNode;
  /** Called after the agent was revoked, so the site reads the agent again. */
  onRevoked: () => void;
}

export function AgentSection({ agent, client, pairing, onRevoked }: AgentSectionProps) {
  const { t, i18n } = useTranslation();
  const shown = agentSectionShown(agent);
  const agentId = agent?.status === 'paired' ? agent.agentId : null;
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [pairingAnother, setPairingAnother] = useState(false);

  // A new agent in place of this one (or none) ends the pairing step and any open confirmation.
  useEffect(() => {
    setPairingAnother(false);
    setConfirming(false);
    setFailed(false);
  }, [agentId]);

  async function revoke() {
    if (agentId === null) {
      return;
    }
    setBusy(true);
    const result = await client.revokeAgent(agentId);
    setBusy(false);
    // A 404 means the agent is no longer this player's: the site reads again rather than keep a stale view (IDB-09).
    if (result.ok || result.failure === 'not-found') {
      setConfirming(false);
      setFailed(false);
      onRevoked();
    } else {
      setFailed(true);
    }
  }

  const label = t(shown.key);
  const heading = t('profile.agent.heading');
  return (
    <Panel heading={heading} aria-label={heading} headingLevel={2}>
      <p className={styles['state']}>
        <StatusDot status={MARK[shown.state]} label={label} />
        <span data-state={shown.state}>{label}</span>
      </p>
      {shown.state === 'none' ? (
        pairing
      ) : (
        <>
          {shown.screen === null ? null : <p className={styles['muted']}>{t(shown.screen)}</p>}
          <p className={styles['muted']}>
            {shown.lastSeenAt === null
              ? t('profile.agent.neverSeen')
              : t('profile.agent.lastSeen', {
                  time: new Date(shown.lastSeenAt).toLocaleString(i18n.language),
                })}
          </p>
          <p className={styles['muted']}>{t('profile.agent.readOnly')}</p>
          {pairingAnother ? (
            <div className={styles['pairAnother']}>
              <p>{t('profile.agent.pairNote')}</p>
              {pairing}
              <div className={styles['actions']}>
                <Button variant={GHOST} onClick={() => setPairingAnother(false)}>
                  {t('profile.agent.pairCancel')}
                </Button>
              </div>
            </div>
          ) : (
            <div className={styles['actions']}>
              <Button variant={GHOST} onClick={() => setPairingAnother(true)}>
                {t('profile.agent.pairAnother')}
              </Button>
              <Button variant={GHOST} onClick={() => setConfirming(true)}>
                {t('profile.agent.revoke.button')}
              </Button>
            </div>
          )}
        </>
      )}
      <Dialog
        open={confirming}
        onClose={() => setConfirming(false)}
        title={t('profile.agent.revoke.title')}
        footer={
          <>
            <Button variant={GHOST} disabled={busy} onClick={() => setConfirming(false)}>
              {t('profile.agent.revoke.cancel')}
            </Button>
            <Button loading={busy} onClick={() => void revoke()}>
              {t('profile.agent.revoke.confirm')}
            </Button>
          </>
        }
      >
        <p>{t('profile.agent.revoke.body')}</p>
        {failed ? (
          <p role="alert" className={styles['alert']}>
            {t('app.error')}
          </p>
        ) : null}
      </Dialog>
    </Panel>
  );
}
