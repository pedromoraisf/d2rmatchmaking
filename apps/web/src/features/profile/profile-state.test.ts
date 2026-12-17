import { describe, expect, it } from 'vitest';
import type { AgentView } from '@d2rmm/contracts';
import { agentSectionShown, characterState } from './profile-state.ts';

const SEEN = '2026-11-29T12:00:00.000Z';
const paired = (patch: Partial<Extract<AgentView, { status: 'paired' }>>): AgentView => ({
  status: 'paired',
  agentId: 'agent-1',
  online: true,
  gameRunning: false,
  screen: 'UNKNOWN',
  lastSeenAt: SEEN,
  ...patch,
});

describe('characterState', () => {
  it.each([
    [null, null, 'undeclared'],
    ['ladder', null, 'undeclared'],
    [null, 'lod', 'undeclared'],
    ['ladder', 'lod', 'ready'],
    ['non-ladder', 'classic', 'ready'],
  ] as const)('ladder %s and era %s is %s', (ladder, era, expected) => {
    expect(characterState({ ladder, era })).toBe(expected);
  });
});

describe('agentSectionShown', () => {
  it('no agent, or a view that says none, is "none" with no time', () => {
    const none = { state: 'none', key: 'profile.agent.none', screen: null, lastSeenAt: null };
    expect(agentSectionShown(null)).toStrictEqual(none);
    expect(agentSectionShown({ status: 'none' })).toStrictEqual(none);
  });

  it('a paired agent that is not connected is offline, with its last time and no screen', () => {
    expect(agentSectionShown(paired({ online: false, gameRunning: true }))).toStrictEqual({
      state: 'offline',
      key: 'profile.agent.offline',
      screen: null,
      lastSeenAt: SEEN,
    });
  });

  it('keeps a null time when an offline agent was never heard', () => {
    expect(agentSectionShown(paired({ online: false, lastSeenAt: null })).lastSeenAt).toBeNull();
  });

  it('an online agent with the game closed names no screen', () => {
    expect(agentSectionShown(paired({}))).toStrictEqual({
      state: 'online',
      key: 'profile.agent.gameClosed',
      screen: null,
      lastSeenAt: SEEN,
    });
  });

  it('an online agent with the game open names the screen it reports', () => {
    expect(agentSectionShown(paired({ gameRunning: true, screen: 'CHARACTER_SELECT' }))).toStrictEqual({
      state: 'online',
      key: 'profile.agent.gameOpen',
      screen: 'presence.screen.CHARACTER_SELECT',
      lastSeenAt: SEEN,
    });
  });
});
