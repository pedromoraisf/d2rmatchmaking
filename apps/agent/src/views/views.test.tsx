import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createAgentI18n, translatorFor } from '../shared/i18n.ts';
import type { AgentView, HotkeyFailure, PairingState } from '../shared/labels.ts';
import { HotkeysView } from './HotkeysView.tsx';
import { PairingView } from './PairingView.tsx';
import { StatusView } from './StatusView.tsx';

const en = translatorFor(createAgentI18n('en'));
const ptBR = translatorFor(createAgentI18n('pt-BR'));

const DEFAULT_KEY = 'Ctrl+Shift+A';
const REFUSED: HotkeyFailure = 'refused';
const NO_MANAGER: HotkeyFailure = 'no-manager';
const REASONS: HotkeyFailure[] = ['no-manager', 'refused', 'unmapped', 'dispatch'];

const view = (overrides: Partial<AgentView> = {}): AgentView => ({
  pairing: 'paired',
  connectivity: 'connected',
  room: null,
  update: 'idle',
  readyCheckOpen: false,
  hotkey: DEFAULT_KEY,
  diagnostics: null,
  ...overrides,
});

// The views are rendered through these helpers so the state names stay out of JSX (i18next/no-literal-string).
const renderPairing = (pairing: PairingState, onNewCode = vi.fn(), translate = en) =>
  render(<PairingView pairing={pairing} translate={translate} onNewCode={onNewCode} />);

const renderStatus = (overrides: Partial<AgentView> = {}) =>
  render(<StatusView view={view(overrides)} translate={en} />);

afterEach(() => {
  cleanup();
});

describe('pairing view', () => {
  it('pairing view shows the code and the minutes left', () => {
    renderPairing({ showingCode: { code: '123456', minutesLeft: 3 } });

    expect(screen.getByText('123456')).toBeTruthy();
    expect(screen.getByText('Pairing code')).toBeTruthy();
    expect(screen.getByText('Type this code on the site')).toBeTruthy();
    expect(screen.getByText('Expires in 3 min')).toBeTruthy();
  });

  it('paused view offers a new code and calls back once per press', () => {
    const onNewCode = vi.fn();
    renderPairing('paused', onNewCode);

    expect(screen.getByText('Pairing paused')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Get a new code' }));

    expect(onNewCode).toHaveBeenCalledTimes(1);
  });

  it('rate limited view shows the wait and offers no new code', () => {
    renderPairing('rateLimited');

    expect(screen.getByText('Too many codes requested. Try again later.')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('paired view shows Paired', () => {
    renderPairing('paired');

    expect(screen.getByText('Paired')).toBeTruthy();
  });

  it('unreachable pairing shows the server message', () => {
    renderPairing('unreachable');

    expect(screen.getByText("Can't reach the server")).toBeTruthy();
  });

  it('save failure shows the retry message', () => {
    renderPairing('saveFailed');

    expect(screen.getByText('Could not save the pairing. Try again.')).toBeTruthy();
  });

  it('pairing view in pt-BR', () => {
    renderPairing({ showingCode: { code: '654321', minutesLeft: 1 } }, vi.fn(), ptBR);

    expect(screen.getByText('Código de pareamento')).toBeTruthy();
    expect(screen.getByText('Expira em 1 min')).toBeTruthy();
  });
});

describe('status view', () => {
  it('shows Connected once paired and the server message when a heartbeat fails', () => {
    const { unmount } = renderStatus();
    expect(screen.getByText('Connected')).toBeTruthy();
    unmount();

    renderStatus({ connectivity: 'unreachable' });
    expect(screen.getByText("Can't reach the server")).toBeTruthy();
  });

  it('shows the room line with the game name', () => {
    renderStatus({ room: { gameName: 'mmbaalh-12', needsReveal: false, matched: false } });

    expect(screen.getByText('Room mmbaalh-12 — waiting for the game')).toBeTruthy();
  });

  it('shows the room line as presence confirmed once the API accepted the observation (ARL-03)', () => {
    renderStatus({
      room: { gameName: 'mmbaalh-12', needsReveal: false, matched: true, confirmed: true },
    });

    expect(screen.getByText('Room mmbaalh-12 — presence confirmed')).toBeTruthy();
    expect(screen.queryByText('Room mmbaalh-12 — waiting for the game')).toBeNull();
  });

  it('shows presence confirmed in pt-BR (ARL-03)', () => {
    const confirmed = view({
      room: { gameName: 'mmbaalh-12', needsReveal: false, matched: true, confirmed: true },
    });
    render(<StatusView view={confirmed} translate={ptBR} />);

    expect(screen.getByText('Sala mmbaalh-12 — presença confirmada')).toBeTruthy();
  });

  it('says the player is in another game, without naming it, and keeps presence confirmed otherwise (ARL-08)', () => {
    const { unmount } = renderStatus({
      room: { gameName: 'mmbaalh-28', needsReveal: false, matched: true, confirmed: true, elsewhere: true },
    });
    expect(screen.getByText('You are in another game (not mmbaalh-28)')).toBeTruthy();
    expect(screen.queryByText('Room mmbaalh-28 — presence confirmed')).toBeNull();
    unmount();

    renderStatus({
      room: { gameName: 'mmbaalh-28', needsReveal: false, matched: true, confirmed: true },
    });
    expect(screen.getByText('Room mmbaalh-28 — presence confirmed')).toBeTruthy();
  });

  it('says the player is in another game in pt-BR (ARL-08)', () => {
    const away = view({
      room: { gameName: 'mmbaalh-28', needsReveal: false, matched: true, confirmed: true, elsewhere: true },
    });
    render(<StatusView view={away} translate={ptBR} />);

    expect(screen.getByText('Você está em outro jogo (não mmbaalh-28)')).toBeTruthy();
  });

  it('tells the player to reveal the game name while it is masked (AGN-04)', () => {
    const { unmount } = renderStatus({
      room: { gameName: 'mmbaalh-12', needsReveal: true, matched: false },
    });
    expect(
      screen.getByText('Open the Party panel (P) and click the eye to show the game name.'),
    ).toBeTruthy();
    unmount();

    renderStatus({ room: { gameName: 'mmbaalh-12', needsReveal: true, matched: true } });
    expect(
      screen.queryByText('Open the Party panel (P) and click the eye to show the game name.'),
    ).toBeNull();
  });

  it('shows the reveal hint in pt-BR', () => {
    const masked = view({ room: { gameName: 'mmbaalh-12', needsReveal: true, matched: false } });
    render(<StatusView view={masked} translate={ptBR} />);

    expect(
      screen.getByText('Abra o painel Party (P) e clique no olho para mostrar o nome do jogo.'),
    ).toBeTruthy();
  });

  it('shows the update failure and the update requirement', () => {
    const { unmount } = renderStatus({ update: 'failed' });
    expect(screen.getByText('Update failed — will retry')).toBeTruthy();
    unmount();

    renderStatus({ update: 'required' });
    expect(screen.getByText('Update required')).toBeTruthy();
  });

  it('shows no connection line before pairing and nothing for an idle update', () => {
    const { container } = renderStatus({ pairing: 'requesting' });

    expect(container.querySelectorAll('li')).toHaveLength(0);
  });

  it('shows the hotkey line while a ready check is open, in English and Portuguese (RDY-07)', () => {
    const { unmount } = renderStatus({ readyCheckOpen: true });
    expect(screen.getByText('A ready check is open: press Ctrl+Shift+A to accept it.')).toBeTruthy();
    unmount();

    render(<StatusView view={view({ readyCheckOpen: true })} translate={ptBR} />);
    expect(
      screen.getByText('Há uma confirmação de partida: pressione Ctrl+Shift+A para aceitar.'),
    ).toBeTruthy();
  });

  it('shows no hotkey line once the check is over', () => {
    renderStatus({ readyCheckOpen: false });
    expect(screen.queryByText('A ready check is open: press Ctrl+Shift+A to accept it.')).toBeNull();
  });
});

describe('hotkey status and settings (AST-01, AST-08)', () => {
  it('names a changed accept hotkey in the ready-check line', () => {
    renderStatus({ readyCheckOpen: true, hotkey: 'Alt+Q' });
    expect(screen.getByText('A ready check is open: press Alt+Q to accept it.')).toBeTruthy();
  });

  it('shows no hotkey line while no ready check is open and nothing failed', () => {
    const { container } = renderStatus({ pairing: 'requesting', room: null });
    expect(container.querySelectorAll('li')).toHaveLength(0);
  });

  it('says the hotkey could not be registered, in English and Portuguese, and says nothing otherwise', () => {
    const { container, unmount } = renderStatus({ hotkeyUnavailable: REFUSED });
    expect(
      screen.getByText(
        /The accept hotkey \(Ctrl\+Shift\+A\) could not be registered.*Choose another combination.*\(reason: refused\)/,
      ),
    ).toBeTruthy();
    unmount();
    render(<StatusView view={view({ hotkeyUnavailable: NO_MANAGER })} translate={ptBR} />);
    expect(
      screen.getByText(
        /atalho de aceitar \(Ctrl\+Shift\+A\).*Escolha outra combinação.*\(motivo: no-manager\)/,
      ),
    ).toBeTruthy();
    expect(container.textContent).not.toMatch(/could not be registered/);
  });

  it('shows each registration failure reason as its own code', () => {
    for (const reason of REASONS) {
      const { container, unmount } = renderStatus({ hotkeyUnavailable: reason });
      expect(container.textContent, reason).toContain(`(reason: ${reason})`);
      unmount();
    }
  });

  it('saves a hotkey through the callback and shows the saved line', async () => {
    const onChange = vi.fn(async () => undefined);
    render(<HotkeysView hotkey={DEFAULT_KEY} translate={en} onChange={onChange} />);
    const field = screen.getByLabelText('Accept a ready check');
    fireEvent.change(field, { target: { value: 'Alt+G' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onChange).toHaveBeenCalledWith('Alt+G');
    expect(await screen.findByText('Hotkey saved.')).toBeTruthy();
  });

  it('shows the reason the core refused a hotkey, and a generic line for an unknown failure', async () => {
    const reasons = new Map([
      ['no-modifier', 'Use Ctrl or Alt with the key.'],
      ['needs-ctrl-or-alt', 'Use Ctrl or Alt with the key; Shift alone is not enough.'],
      [
        'reserved',
        'That combination is already used by Windows or every program (such as Ctrl+C, Alt+F4 or the Windows key). Pick another.',
      ],
      ['confirming-key', 'Enter, Tab, Space, Escape and Backspace cannot be hotkeys.'],
      ['unsupported-key', 'Use a letter, a digit or F1 to F12 (for example Ctrl+Shift+F).'],
      ['boom', 'Could not save the hotkey. Try again.'],
    ]);
    for (const [reason, text] of reasons) {
      const onChange = vi.fn(async () => {
        throw reason;
      });
      const { unmount } = render(<HotkeysView hotkey={DEFAULT_KEY} translate={en} onChange={onChange} />);
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      expect((await screen.findByRole('alert')).textContent, reason).toBe(text);
      unmount();
    }
  });
});
