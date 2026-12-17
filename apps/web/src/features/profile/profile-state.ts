// What the profile shows for a character and for the agent, as pure functions (PRF-02, PRF-04, PRF-06). The components
// only render these answers, so the rules are tested apart from the rendering.
import type { AgentView, CharacterView } from '@d2rmm/contracts';
import { screenKey } from '../../shared/labels.ts';

export type CharacterState = 'ready' | 'undeclared';

/** The translation key of the reason an undeclared character cannot queue or join a room (PRF-04, PRF-05). */
export const UNDECLARED_REASON_KEY = 'profile.characters.undeclared';

/** A character is ready to queue once the player declared both its ladder and its era (FR-02). */
export function characterState(character: Pick<CharacterView, 'ladder' | 'era'>): CharacterState {
  return character.ladder === null || character.era === null ? 'undeclared' : 'ready';
}

export type AgentSectionState = 'none' | 'offline' | 'online';

export interface AgentSectionShown {
  state: AgentSectionState;
  /** The translation key of the one line that names the state. */
  key: string;
  /** The translation key of the screen the agent reports; only while the agent is online with the game open. */
  screen: string | null;
  /** When the agent was last heard, or null when it never was (or there is no agent). */
  lastSeenAt: string | null;
}

/** The state of the desktop agent section: no agent, offline, online with the game closed, online with the game open. */
export function agentSectionShown(agent: AgentView | null): AgentSectionShown {
  if (agent === null || agent.status === 'none') {
    return { state: 'none', key: 'profile.agent.none', screen: null, lastSeenAt: null };
  }
  if (!agent.online) {
    return { state: 'offline', key: 'profile.agent.offline', screen: null, lastSeenAt: agent.lastSeenAt };
  }
  return agent.gameRunning
    ? {
        state: 'online',
        key: 'profile.agent.gameOpen',
        screen: screenKey(agent.screen),
        lastSeenAt: agent.lastSeenAt,
      }
    : { state: 'online', key: 'profile.agent.gameClosed', screen: null, lastSeenAt: agent.lastSeenAt };
}
