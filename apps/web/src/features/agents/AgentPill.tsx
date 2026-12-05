// The agent's state in the header (SHL-02): no agent paired, offline, online with the game closed, or online with the
// game open. The state is a pure mapping of the agent view (tested apart from the rendering).
import type { AgentView } from '@d2rmm/contracts';
import { StatusDot, type Status } from '@d2rmm/design-system';
import { useTranslation } from 'react-i18next';

export type AgentPillState = 'none' | 'offline' | 'online';

export interface AgentPillShown {
  state: AgentPillState;
  /** The translation key of the label the header shows. */
  key: string;
}

export function agentPillShown(agent: AgentView | null): AgentPillShown {
  if (agent === null || agent.status === 'none') {
    return { state: 'none', key: 'header.agent.none' };
  }
  if (!agent.online) {
    return { state: 'offline', key: 'header.agent.offline' };
  }
  return agent.gameRunning
    ? { state: 'online', key: 'header.agent.gameOpen' }
    : { state: 'online', key: 'header.agent.gameClosed' };
}

// The mark of each state: a paired and connected agent is online, a paired one that is not connected needs attention, and
// no agent is neutral. The text beside it says the same, so the colour and shape never carry the state alone.
const MARK: Record<AgentPillState, Status> = { online: 'online', offline: 'attention', none: 'offline' };

/** The agent's state in the header: a status mark and its text. The header (the design system's) places it. */
export function AgentPill({ agent }: { agent: AgentView | null }) {
  const { t } = useTranslation();
  const shown = agentPillShown(agent);
  const label = t(shown.key);
  return (
    <>
      <StatusDot status={MARK[shown.state]} label={label} />
      <span data-state={shown.state}>{label}</span>
    </>
  );
}
