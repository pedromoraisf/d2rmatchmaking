import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { createAgentI18n, translatorFor } from '../shared/i18n.ts';
import type { AgentView } from '../shared/labels.ts';
import { App } from './App.tsx';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async () => undefined) }));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn(async () => () => undefined) }));

const en = translatorFor(createAgentI18n('en'));

const view = (overrides: Partial<AgentView> = {}): AgentView => ({
  pairing: 'paired',
  connectivity: 'connected',
  room: null,
  update: 'idle',
  readyCheckOpen: false,
  hotkey: 'Ctrl+Shift+A',
  diagnostics: null,
  ...overrides,
});

// The handler the window registered for an event: the test plays the core's publishing and the tray's menu.
const handlerOf = (event: string) =>
  vi.mocked(listen).mock.calls.find((call) => call[0] === event)?.[1] as unknown as (arg: {
    payload: unknown;
  }) => void;
const publish = (state: AgentView) => {
  act(() => {
    handlerOf('agent-state')({ payload: state });
  });
};
const openOptions = () => {
  act(() => {
    handlerOf('show-options')({ payload: null });
  });
};

type Answers = Partial<Record<string, unknown | (() => never)>>;
// What the app's commands answer. A function that throws makes the command reject.
const store = (answers: Answers) => {
  vi.mocked(invoke).mockImplementation(async (command: string) => {
    const answer = answers[command];
    if (typeof answer === 'function') {
      return (answer as () => never)();
    }
    return answer;
  });
};
const refuse = () => {
  throw new Error('refused');
};
const AGREED: Answers = { get_consent: true };

beforeEach(() => {
  vi.mocked(listen).mockClear();
  vi.mocked(invoke).mockClear();
  store({});
});

afterEach(() => {
  cleanup();
});

describe('App', () => {
  it('listens to agent-state and renders the state the core publishes', async () => {
    store(AGREED);
    render(<App translate={en} />);
    await screen.findByRole('status');
    expect(vi.mocked(listen).mock.calls.map((call) => call[0])).toContain('agent-state');

    publish(view({ pairing: { showingCode: { code: '123456', minutesLeft: 4 } } }));

    expect(screen.getByRole('img', { name: 'Pairing code 123456' }).textContent).toBe('123 456');
    expect(screen.getByText('The code expires in 4 min.')).toBeTruthy();
  });

  it('shows the last state at once on load, without any agent-state event (PCF-04)', async () => {
    store({
      ...AGREED,
      get_agent_state: view({ pairing: { showingCode: { code: '123456', minutesLeft: 4 } } }),
    });
    render(<App translate={en} />);

    expect((await screen.findByRole('img', { name: 'Pairing code 123456' })).textContent).toBe('123 456');
    expect(invoke).toHaveBeenCalledWith('get_agent_state');
  });

  it('keeps waiting for the first event when the core has published no view yet (PCF-04)', async () => {
    store({ ...AGREED, get_agent_state: null });
    render(<App translate={en} />);
    await screen.findByRole('status');

    expect(screen.getByText('Requesting a pairing code…')).toBeTruthy();
    publish(view({ pairing: { showingCode: { code: '654321', minutesLeft: 5 } } }));
    expect(screen.getByRole('img', { name: 'Pairing code 654321' }).textContent).toBe('654 321');
  });

  it('never lets the answer overwrite an event that arrived before it (PCF-04)', async () => {
    let answer: (last: AgentView) => void = () => undefined;
    vi.mocked(invoke).mockImplementation(async (command: string) => {
      if (command === 'get_agent_state') {
        return new Promise<AgentView>((resolve) => {
          answer = resolve;
        });
      }
      return command === 'get_consent' ? true : undefined;
    });
    render(<App translate={en} />);
    await screen.findByRole('status');

    publish(view({ pairing: { showingCode: { code: '222222', minutesLeft: 5 } } }));
    await act(async () => {
      answer(view({ pairing: { showingCode: { code: '111111', minutesLeft: 1 } } }));
      await Promise.resolve();
    });

    expect(screen.getByRole('img', { name: 'Pairing code 222222' })).toBeTruthy();
    expect(screen.queryByRole('img', { name: 'Pairing code 111111' })).toBeNull();
  });

  it('shows the capture terms first, with no state, until the player agrees (AGW-09, CHR-01)', async () => {
    store({ get_consent: false, set_consent: true });
    render(<App translate={en} />);

    fireEvent.click(await screen.findByRole('button', { name: 'I agree' }));

    expect(invoke).toHaveBeenCalledWith('set_consent', { consent: true });
    expect(await screen.findByRole('status')).toBeTruthy();
  });

  it('shows the terms when the store does not answer true, never the state', async () => {
    store({});
    render(<App translate={en} />);

    expect(await screen.findByRole('button', { name: 'I agree' })).toBeTruthy();
    publish(view());
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('shows nothing of the agent before the store answers (never flashes the terms at an agreed player)', () => {
    vi.mocked(invoke).mockImplementation(() => new Promise(() => undefined));
    const { container } = render(<App translate={en} />);
    expect(container.textContent).toBe('');
  });

  it('opens the full terms before agreeing, and comes back', async () => {
    store({});
    render(<App translate={en} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Read the full capture terms' }));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Capture terms');
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByRole('button', { name: 'I agree' })).toBeTruthy();
  });

  it('asks the site by name, never by address, from the footer and from the link (AGW-10)', async () => {
    store(AGREED);
    render(<App translate={en} />);
    await screen.findByRole('status');
    publish(view());

    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    fireEvent.click(screen.getByRole('button', { name: 'Open rooms' }));

    expect(invoke).toHaveBeenCalledWith('open_site', { target: 'settings' });
    expect(invoke).toHaveBeenCalledWith('open_site', { target: 'rooms' });
    const sent = vi.mocked(invoke).mock.calls.filter((call) => call[0] === 'open_site');
    expect(JSON.stringify(sent)).not.toMatch(/https?:/);
  });

  it('opens nothing by itself when a ready check opens (rule 5)', async () => {
    store(AGREED);
    render(<App translate={en} />);
    await screen.findByRole('status');

    publish(view({ readyCheckOpen: true }));

    expect(screen.getByRole('button', { name: 'Answer now' })).toBeTruthy();
    expect(invoke).not.toHaveBeenCalledWith('open_site', expect.anything());
  });

  it('hands the tray the three translated menu texts (AGW-11)', async () => {
    store(AGREED);
    render(<App translate={en} />);
    await screen.findByRole('status');
    expect(invoke).toHaveBeenCalledWith('set_tray_menu', {
      openWindow: 'Open window',
      options: 'Agent options…',
      quit: 'Quit',
    });
  });

  it('shows the options screen on the tray event, and goes back (AGW-12)', async () => {
    store(AGREED);
    render(<App translate={en} />);
    await screen.findByRole('status');

    openOptions();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('On this PC');
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));

    expect(screen.getByRole('status')).toBeTruthy();
  });

  it('sends a changed hotkey through the set_hotkey command (AST-01)', async () => {
    store(AGREED);
    render(<App translate={en} />);
    await screen.findByRole('status');
    publish(view());
    openOptions();

    fireEvent.change(screen.getByLabelText('Accept a ready check'), { target: { value: 'Alt+Q' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(invoke).toHaveBeenCalledWith('set_hotkey', { combination: 'Alt+Q' });
  });

  it('paused view requests a new code through the get_new_code command', async () => {
    store(AGREED);
    render(<App translate={en} />);
    await screen.findByRole('status');
    publish(view({ pairing: 'paused' }));

    fireEvent.click(screen.getByRole('button', { name: 'Get a new code' }));

    expect(invoke).toHaveBeenCalledWith('get_new_code');
  });

  it('withdraws the consent from the options and returns to the terms', async () => {
    store({ get_consent: true, set_consent: false });
    render(<App translate={en} />);
    await screen.findByRole('status');
    openOptions();

    fireEvent.click(screen.getByRole('button', { name: 'Withdraw consent' }));

    expect(invoke).toHaveBeenCalledWith('set_consent', { consent: false });
    expect(await screen.findByRole('button', { name: 'I agree' })).toBeTruthy();
  });

  it('shows the diagnostics the store holds and asks the store to change them on a press', async () => {
    store({ ...AGREED, get_diagnostics: { enabled: true, tier: 'production' }, set_diagnostics: false });
    render(<App translate={en} />);
    await screen.findByRole('status');
    openOptions();

    const control = screen.getByRole('switch', { name: 'Send diagnostics' });
    expect(control.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(control);

    expect(invoke).toHaveBeenCalledWith('set_diagnostics', { enabled: false });
    expect(await screen.findByText('Diagnostics are off. The agent sends none.')).toBeTruthy();
  });

  it('keeps the switch, as on, with an error line when the store does not answer', async () => {
    store(AGREED);
    render(<App translate={en} />);
    await screen.findByRole('status');
    openOptions();

    const control = await screen.findByRole('switch', { name: 'Send diagnostics' });
    expect(control.getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('alert').textContent).toContain('Could not read your diagnostics setting');
  });

  it('keeps the switch, as on, when get_diagnostics is rejected', async () => {
    store({ ...AGREED, get_diagnostics: refuse });
    render(<App translate={en} />);
    await screen.findByRole('status');
    openOptions();

    const control = await screen.findByRole('switch', { name: 'Send diagnostics' });
    expect(control.getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('alert').textContent).toContain('Could not read your diagnostics setting');
  });

  it('says the choice was not saved when set_diagnostics is rejected, and keeps the switch as it was', async () => {
    store({ ...AGREED, get_diagnostics: { enabled: true, tier: 'production' }, set_diagnostics: refuse });
    render(<App translate={en} />);
    await screen.findByRole('status');
    openOptions();

    fireEvent.click(await screen.findByRole('switch', { name: 'Send diagnostics' }));

    expect(await screen.findByText('Could not save your choice. Try again.')).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Send diagnostics' }).getAttribute('aria-checked')).toBe(
      'true',
    );
  });

  it('has no diagnostics panel in this build, which is production (AGW-14)', async () => {
    store(AGREED);
    render(<App translate={en} />);
    await screen.findByRole('status');
    publish(
      view({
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
      }),
    );
    expect(screen.queryByText('Screen: In game')).toBeNull();
    expect(document.querySelector('[data-diagnostics-panel]')).toBeNull();
  });
});
