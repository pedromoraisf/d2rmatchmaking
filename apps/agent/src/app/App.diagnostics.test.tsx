// AGW-13, AGW-14: in a build that has the diagnostics panel (preview, staging) the window shows it, open by default; the
// default test build is production (no D2RMM_CHANNEL), which App.test.tsx and the build test cover. Here the build constant
// is replaced by the loader of a preview build.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { createAgentI18n, translatorFor } from '../shared/i18n.ts';
import type { AgentView } from '../shared/labels.ts';
import { App } from './App.tsx';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async () => undefined) }));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn(async () => () => undefined) }));
vi.mock('../window/panelLoader.ts', () => ({
  loadPanel: () => import('../diagnostics/DiagnosticsPanel.tsx'),
}));

const en = translatorFor(createAgentI18n('en'));

const view: AgentView = {
  pairing: 'paired',
  connectivity: 'connected',
  room: null,
  update: 'idle',
  readyCheckOpen: false,
  hotkey: 'Ctrl+Shift+A',
  diagnostics: {
    screen: 'inGame',
    frameWidth: 1920,
    frameHeight: 1080,
    cardsRead: 0,
    cardsSettled: 0,
    popupOptionsFound: 0,
    rejected: [],
    post: 'ok',
  },
  configVersion: 3,
};

beforeEach(() => {
  vi.mocked(invoke).mockImplementation(async (command: string) =>
    command === 'get_consent' ? true : undefined,
  );
});
afterEach(cleanup);

describe('the window of a build with the diagnostics panel', () => {
  it('shows the panel open, with what the agent reads, and lets the player fold it', async () => {
    render(<App translate={en} />);
    await screen.findByRole('status');
    const handler = vi
      .mocked(listen)
      .mock.calls.find((call) => call[0] === 'agent-state')?.[1] as unknown as (event: {
      payload: AgentView;
    }) => void;
    act(() => handler({ payload: view }));

    expect(await screen.findByText('Screen: In game')).toBeTruthy();
    expect(screen.getByText('Configuration: version 3')).toBeTruthy();
    const toggle = screen.getByRole('button', { name: 'Hide' });
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(toggle);
    expect(screen.getByRole('button', { name: 'Show' }).getAttribute('aria-expanded')).toBe('false');
  });
});
