import { cleanup, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AgentView } from '@d2rmm/contracts';
import { createApiClient, type Fetcher } from '../../shared/api-client.ts';
import { inLanguage, renderInLanguage } from '../../test/render.tsx';
import { AgentSection } from './AgentSection.tsx';

afterEach(cleanup);

const STEPS = 'pairing steps';
const ENGLISH = ['en-US'];

const SEEN = '2026-11-29T12:00:00.000Z';
const paired = (patch: Partial<Extract<AgentView, { status: 'paired' }>> = {}): AgentView => ({
  status: 'paired',
  agentId: 'agent-1',
  online: true,
  gameRunning: false,
  screen: 'UNKNOWN',
  lastSeenAt: SEEN,
  ...patch,
});

function renderSection(
  agent: AgentView | null,
  options: { status?: number; languages?: readonly string[] } = {},
) {
  const requests: string[] = [];
  const fetcher: Fetcher = (url, init) => {
    requests.push(`${init.method ?? 'GET'} ${url}`);
    return Promise.resolve(new Response(null, { status: options.status ?? 204 }));
  };
  const onRevoked = vi.fn();
  const view = (next: AgentView | null) => (
    <AgentSection
      agent={next}
      client={createApiClient(fetcher)}
      pairing={<p>{STEPS}</p>}
      onRevoked={onRevoked}
    />
  );
  const rendered = renderInLanguage(view(agent), options.languages);
  return {
    requests,
    onRevoked,
    change: (next: AgentView | null) =>
      rendered.rerender(inLanguage(view(next), options.languages ?? ENGLISH)),
  };
}

describe('AgentSection states (PRF-06)', () => {
  it.each([
    ['online with the game closed', paired(), 'Online · game closed'],
    [
      'online with the game open',
      paired({ gameRunning: true, screen: 'CHARACTER_SELECT' }),
      'Online · game open',
    ],
    ['offline', paired({ online: false }), 'Offline'],
  ])('%s', (_name, agent, text) => {
    renderSection(agent);
    expect(screen.getByText(text)).toBeTruthy();
    expect(screen.getByText('Read-only. The agent only looks at the game window.')).toBeTruthy();
    expect(screen.getByText(/^Last seen /)).toBeTruthy();
  });

  it('names the screen only while the game is open', () => {
    renderSection(paired({ gameRunning: true, screen: 'CHARACTER_SELECT' }));
    expect(screen.getByText('Screen: Character selection')).toBeTruthy();
  });

  it('says so when the agent was never heard', () => {
    renderSection(paired({ online: false, lastSeenAt: null }));
    expect(screen.getByText('Not seen yet')).toBeTruthy();
  });

  it('with no agent shows the pairing steps and no agent controls', () => {
    renderSection({ status: 'none' });
    expect(screen.getByText('No agent paired')).toBeTruthy();
    expect(screen.getByText('pairing steps')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('speaks Portuguese (PRF-13)', () => {
    renderSection(paired({ gameRunning: true }), { languages: ['pt-BR'] });
    expect(screen.getByRole('region', { name: 'Agente de desktop' })).toBeTruthy();
    expect(screen.getByText('Online · jogo aberto')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Revogar agente' })).toBeTruthy();
  });
});

describe('revoking the agent (PRF-07)', () => {
  it('asks first, names the consequence, and revokes only on confirm', async () => {
    const { requests, onRevoked } = renderSection(paired());
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Revoke agent' }));
    const dialog = screen.getByRole('dialog', { name: 'Revoke this agent?' });
    expect(within(dialog).getByText('This PC stops confirming your presence.')).toBeTruthy();
    expect(requests).toStrictEqual([]);
    await user.click(within(dialog).getByRole('button', { name: 'Revoke' }));
    await vi.waitFor(() => expect(onRevoked).toHaveBeenCalledOnce());
    expect(requests).toStrictEqual(['DELETE /api/v1/agents/agent-1']);
  });

  it('Escape cancels, changes nothing and returns focus to the control that opened it', async () => {
    const { requests, onRevoked } = renderSection(paired());
    const user = userEvent.setup();
    const opener = screen.getByRole('button', { name: 'Revoke agent' });
    await user.click(opener);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
    expect(requests).toStrictEqual([]);
    expect(onRevoked).not.toHaveBeenCalled();
  });

  it('Cancel does the same', async () => {
    const { requests } = renderSection(paired());
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Revoke agent' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(requests).toStrictEqual([]);
  });

  it('reads again when the agent is no longer the player (404)', async () => {
    const { onRevoked } = renderSection(paired(), { status: 404 });
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Revoke agent' }));
    await user.click(screen.getByRole('button', { name: 'Revoke' }));
    await vi.waitFor(() => expect(onRevoked).toHaveBeenCalledOnce());
  });

  it('keeps the dialog and says so when the revoke fails', async () => {
    const { onRevoked } = renderSection(paired(), { status: 500 });
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Revoke agent' }));
    await user.click(screen.getByRole('button', { name: 'Revoke' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Something went wrong. Try again.');
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(onRevoked).not.toHaveBeenCalled();
  });
});

describe('pairing another PC (PRF-08)', () => {
  it('shows the steps with a note that the new PC takes the place of the current one', async () => {
    renderSection(paired());
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Pair another PC' }));
    expect(screen.getByText(/^The new PC takes the place of the current one/)).toBeTruthy();
    expect(screen.getByText('pairing steps')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Revoke agent' })).toBeNull();
  });

  it('"Keep this PC" goes back and the agent stays', async () => {
    renderSection(paired());
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Pair another PC' }));
    await user.click(screen.getByRole('button', { name: 'Keep this PC' }));
    expect(screen.queryByText('pairing steps')).toBeNull();
    expect(screen.getByText('Online · game closed')).toBeTruthy();
  });

  it('shows the new agent and closes the steps once the site reads a different agent', async () => {
    const { change } = renderSection(paired());
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Pair another PC' }));
    change(paired({ agentId: 'agent-2', gameRunning: true }));
    expect(screen.queryByText('pairing steps')).toBeNull();
    expect(screen.getByText('Online · game open')).toBeTruthy();
  });
});
