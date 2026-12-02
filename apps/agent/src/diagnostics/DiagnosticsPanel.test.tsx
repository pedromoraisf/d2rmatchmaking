// The diagnostics panel's lines, in English and pt-BR (AGW-13, AGW-15). Migrated one to one from the old DiagnosticsView
// tests: the same fixtures and assertions, now over the panel and its own locale files.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { CaptureDiagnostics, Diagnostics, HotkeyPress } from '../shared/labels.ts';
import { DiagnosticsPanel } from './DiagnosticsPanel.tsx';
import { panelTranslator } from './panelTranslate.ts';

const en = panelTranslator('en');
const ptBR = panelTranslator('pt-BR');
const NONE_YET = 'none';
const ACCEPT_PRESS: HotkeyPress = 'accept';
const PRESSES: HotkeyPress[] = ['accept', 'unmatched'];

afterEach(() => {
  cleanup();
});

describe('the last hotkey press (AST-08)', () => {
  it('says in the diagnostics which hotkey press came last, or that none came', () => {
    const seen = new Set<string>();
    const { container, unmount } = render(
      <DiagnosticsPanel diagnostics={null} lastPress={NONE_YET} translate={en} />,
    );
    expect(container.textContent).toContain('none since the agent started');
    unmount();
    for (const press of PRESSES) {
      const view = render(<DiagnosticsPanel diagnostics={null} lastPress={press} translate={en} />);
      const text = view.container.textContent ?? '';
      expect(seen.has(text), `${press} has its own line`).toBe(false);
      seen.add(text);
      view.unmount();
    }
    render(<DiagnosticsPanel diagnostics={null} lastPress={ACCEPT_PRESS} translate={ptBR} />);
    expect(screen.getByText(/Último atalho pressionado: o de aceitar/)).toBeTruthy();
  });
});

describe('diagnostics view', () => {
  const diagnostics: Diagnostics = {
    screen: 'characterSelect',
    frameWidth: 1920,
    frameHeight: 1080,
    cardsRead: 2,
    cardsSettled: 1,
    popupOptionsFound: 2,
    rejected: [{ slot: 1, reason: 'name-disagree' }],
    post: 'not-sent',
  };

  it('shows nothing before the first look', () => {
    const { container } = render(<DiagnosticsPanel diagnostics={null} translate={en} />);

    expect(container.innerHTML).toBe('');
  });

  it('shows the screen, the frame size, the counts, each reason code and the last send', () => {
    render(<DiagnosticsPanel diagnostics={diagnostics} translate={en} />);

    expect(screen.getByText('Diagnostics')).toBeTruthy();
    expect(screen.getByText('Screen: Character selection')).toBeTruthy();
    expect(screen.getByText('Frame: 1920×1080')).toBeTruthy();
    expect(screen.getByText('Cards read: 2, settled: 1')).toBeTruthy();
    expect(screen.getByText('Popup options found: 2')).toBeTruthy();
    expect(screen.getByText('Card 2 not settled: name-disagree')).toBeTruthy();
    expect(screen.getByText('Last send: nothing sent yet')).toBeTruthy();
  });

  it('says which configuration version the agent runs, 0 being the built-in defaults (RCF-08)', () => {
    const { rerender } = render(<DiagnosticsPanel diagnostics={diagnostics} translate={en} />);
    expect(screen.getByText('Configuration: version 0')).toBeTruthy();

    rerender(<DiagnosticsPanel diagnostics={diagnostics} configVersion={7} translate={en} />);
    expect(screen.getByText('Configuration: version 7')).toBeTruthy();

    rerender(<DiagnosticsPanel diagnostics={diagnostics} configVersion={7} translate={ptBR} />);
    expect(screen.getByText('Configuração: versão 7')).toBeTruthy();
  });

  it('is translated to pt-BR', () => {
    render(<DiagnosticsPanel diagnostics={diagnostics} translate={ptBR} />);

    expect(screen.getByText('Diagnóstico')).toBeTruthy();
    expect(screen.getByText('Tela: Seleção de personagem')).toBeTruthy();
    expect(screen.getByText('Último envio: nada enviado ainda')).toBeTruthy();
  });
});

describe('capture diagnostics', () => {
  const diagnostics: Diagnostics = {
    screen: 'unknown',
    frameWidth: 1920,
    frameHeight: 1056,
    cardsRead: 0,
    cardsSettled: 0,
    popupOptionsFound: 0,
    rejected: [],
    post: 'ok',
  };
  const capture: CaptureDiagnostics = {
    brightness: 87,
    blank: false,
    windowWidth: 1936,
    windowHeight: 1095,
    party: { panelOpen: true, field: 'masked', matched: false },
    method: 'print-window',
    readRatePercent: 97,
  };
  const renderCapture = (overrides: Partial<CaptureDiagnostics> = {}, translate = en) =>
    render(
      <DiagnosticsPanel
        diagnostics={diagnostics}
        capture={{ ...capture, ...overrides }}
        translate={translate}
      />,
    );

  it('shows the window size beside the frame size, the brightness and the Party panel state', () => {
    renderCapture();

    expect(screen.getByText('Frame: 1920×1056')).toBeTruthy();
    expect(screen.getByText('Window (with borders): 1936×1095')).toBeTruthy();
    expect(screen.getByText('Frame content: brightness 87')).toBeTruthy();
    expect(screen.getByText('Party panel: open, name field masked')).toBeTruthy();
  });

  it('says a blank frame is blank', () => {
    renderCapture({ blank: true, brightness: 0 });

    expect(screen.getByText('Frame content: blank (brightness 0)')).toBeTruthy();
  });

  it('leaves the window line out when the size is unknown', () => {
    renderCapture({ windowWidth: null, windowHeight: null });

    expect(screen.queryByText(/Window \(with borders\)/)).toBeNull();
  });

  it.each([
    [null, 'Party panel: not looked at yet'],
    [{ panelOpen: false, field: 'notRead', matched: false }, 'Party panel: not open'],
    [{ panelOpen: true, field: 'notRead', matched: false }, 'Party panel: open, name field not read'],
    [{ panelOpen: true, field: 'empty', matched: false }, 'Party panel: open, name field empty'],
    [{ panelOpen: true, field: 'text', matched: false }, 'Party panel: open, name field shows another name'],
    [{ panelOpen: true, field: 'text', matched: true }, 'Party panel: open, name matched'],
  ] as const)('shows the Party look %j as "%s"', (party, text) => {
    renderCapture({ party });

    expect(screen.getByText(text)).toBeTruthy();
  });

  it.each([
    ['label', 'Party field: read under the label (3 variants read)'],
    ['labelLine', 'Party field: read on the label line (3 variants read)'],
    ['layoutBox', 'Party field: read in the layout box, label not found (3 variants read)'],
  ] as const)('says the Party field was read from %s', (source, text) => {
    renderCapture({
      party: { panelOpen: true, field: 'text', matched: false, detail: { source, variants: 3, diff: null } },
    });

    expect(screen.getByText(text)).toBeTruthy();
    expect(screen.queryByText(/closest reading/)).toBeNull();
  });

  it.each([
    ['sub(l>9)@9,ins(-)@7', 'Party field, closest reading: sub(l>9)@9,ins(-)@7'],
    ['far', 'Party field, closest reading: far'],
    ['same', 'Party field, closest reading: same after normalising'],
  ] as const)('shows the closest reading of another name as %s', (diff, text) => {
    renderCapture({
      party: {
        panelOpen: true,
        field: 'text',
        matched: false,
        detail: { source: 'labelLine', variants: 4, diff },
      },
    });

    expect(screen.getByText('Party panel: open, name field shows another name')).toBeTruthy();
    expect(screen.getByText(text)).toBeTruthy();
  });

  it('shows no read detail while the panel is closed', () => {
    renderCapture({
      party: { panelOpen: false, field: 'notRead', matched: false, detail: null },
    });

    expect(screen.queryByText(/Party field/)).toBeNull();
  });

  it('translates the read detail to pt-BR', () => {
    renderCapture(
      {
        party: {
          panelOpen: true,
          field: 'text',
          matched: false,
          detail: { source: 'labelLine', variants: 4, diff: 'sub(l>9)@9' },
        },
      },
      ptBR,
    );

    expect(screen.getByText('Campo do grupo: lido na linha do rótulo (4 variantes lidas)')).toBeTruthy();
    expect(screen.getByText('Campo do grupo, leitura mais próxima: sub(l>9)@9')).toBeTruthy();
  });

  it('shows the capture method and the usable share', () => {
    renderCapture({ method: 'graphics-capture', readRatePercent: 88 });

    expect(screen.getByText('Capture method: Graphics capture')).toBeTruthy();
    expect(screen.getByText('Usable frames: 88%')).toBeTruthy();
  });

  it('names each method and says None when no method gave a frame', () => {
    renderCapture({ method: 'screen-crop' });
    expect(screen.getByText('Capture method: Screen crop')).toBeTruthy();
    cleanup();
    renderCapture({ method: 'none' });
    expect(screen.getByText('Capture method: None')).toBeTruthy();
    expect(screen.queryByText(/Usable frames/)).toBeNull();
  });

  it('says the capture shows nothing, even before any frame was read', () => {
    const seen: CaptureDiagnostics = {
      ...capture,
      method: 'none',
      readRatePercent: 0,
      blank: true,
      reason: 'nothing',
    };
    render(<DiagnosticsPanel diagnostics={null} capture={seen} translate={en} />);

    expect(screen.getByText('The capture shows nothing: no capture method gave a usable frame')).toBeTruthy();
    expect(screen.getByText('Capture method: None')).toBeTruthy();
  });

  it('shows nothing without diagnostics and without a capture', () => {
    const { container } = render(<DiagnosticsPanel diagnostics={null} translate={en} />);
    expect(container.innerHTML).toBe('');
  });

  it('shows no capture lines before the first frame', () => {
    render(<DiagnosticsPanel diagnostics={diagnostics} translate={en} />);

    expect(screen.queryByText(/Party panel/)).toBeNull();
  });

  it('is translated to pt-BR', () => {
    renderCapture({ blank: true, method: 'graphics-capture' }, ptBR);

    expect(screen.getByText('Método de captura: Captura gráfica')).toBeTruthy();

    expect(screen.getByText('Janela (com bordas): 1936×1095')).toBeTruthy();
    expect(screen.getByText('Conteúdo do quadro: vazio (brilho 87)')).toBeTruthy();
    expect(screen.getByText('Painel do grupo: aberto, campo do nome oculto')).toBeTruthy();
  });
});
