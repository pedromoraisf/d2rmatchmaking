// The window root (AGS-05, AGS-34, AGW-02): listens to the one `agent-state` event the app publishes, picks the screen with
// `windowState`, and sends the commands the window may send: "Get a new code" (design.md § State to UI), the player's consent
// to capture (CHR-01, CHR-02), the accept hotkey (AST-01), the diagnostics choice (OBT-15) and "open this place on the site",
// by name (AGW-10). It is the only file that imports the Tauri API; every view takes props.
import { lazy, Suspense, useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { AgentView, PairingState, Translate } from '../shared/labels.ts';
import type { TelemetryTier } from '../views/TelemetryView.tsx';
import { OptionsView } from '../window/OptionsView.tsx';
import type { SiteTarget } from '../window/siteTargets.ts';
import {
  AttentionView,
  ConfirmedView,
  ConnectedView,
  JoiningView,
  ReadyCheckView,
} from '../window/StateViews.tsx';
import { FullTermsView, TermsView } from '../window/TermsViews.tsx';
import { PairView } from '../window/PairView.tsx';
import { windowState } from '../window/windowState.ts';
import { loadPanel, type PanelLoader } from '../window/panelLoader.ts';

const AGENT_STATE_EVENT = 'agent-state';
const SHOW_OPTIONS_EVENT = 'show-options';
const GET_AGENT_STATE_COMMAND = 'get_agent_state';
const GET_NEW_CODE_COMMAND = 'get_new_code';
const GET_CONSENT_COMMAND = 'get_consent';
const SET_CONSENT_COMMAND = 'set_consent';
const SET_HOTKEY_COMMAND = 'set_hotkey';
const GET_DIAGNOSTICS_COMMAND = 'get_diagnostics';
const SET_DIAGNOSTICS_COMMAND = 'set_diagnostics';
const OPEN_SITE_COMMAND = 'open_site';
const SET_TRAY_MENU_COMMAND = 'set_tray_menu';
// Shown until the core publishes its first state: the window is asking for a code.
const PAIRING_BEFORE_FIRST_STATE: PairingState = 'requesting';
const DIAGNOSTICS_UNREADABLE: DiagnosticsAnswer = { enabled: true, tier: null };
const VERSION = __APP_VERSION__;

// The diagnostics panel exists only in the builds that have it (AGW-14): `loadPanel` is `null` in production.
const DiagnosticsSlot = lazyPanel(loadPanel);

function lazyPanel(loader: PanelLoader | null) {
  return loader === null ? null : lazy(() => loader().then((module) => ({ default: module.PanelSlot })));
}

type Screen = 'main' | 'fullTerms' | 'options';
const MAIN: Screen = 'main';
const FULL_TERMS: Screen = 'fullTerms';
const OPTIONS: Screen = 'options';

interface DiagnosticsAnswer {
  enabled: boolean;
  // `null`: the window could not read the setting, so it shows the switch as on (the default) with an error line.
  tier: TelemetryTier | null;
}

// The answer is used only when it has the expected shape; anything else shows the switch as on, with an error line.
function isDiagnosticsAnswer(value: unknown): value is DiagnosticsAnswer {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const { enabled, tier } = value as Record<string, unknown>;
  return typeof enabled === 'boolean' && (tier === 'full' || tier === 'production');
}

interface AppProps {
  translate: Translate;
}

export function App({ translate }: AppProps) {
  const [view, setView] = useState<AgentView | null>(null);
  // Unknown until the store answers: the window shows nothing of the agent's state before it knows (CHR-01), and never
  // flashes the terms at a player who already agreed.
  const [consent, setConsent] = useState<boolean | null>(null);
  const [consentFailed, setConsentFailed] = useState(false);
  const [diagnostics, setDiagnostics] = useState<DiagnosticsAnswer | null>(null);
  const [diagnosticsFailed, setDiagnosticsFailed] = useState(false);
  const [screen, setScreen] = useState<Screen>('main');

  useEffect(() => {
    let disposed = false;
    let stopListening: (() => void) | undefined;
    // An event that arrives before the answer wins: the answer is the last view at the time of the question, so it never
    // replaces a view an event already brought (PCF-04).
    let eventSeen = false;
    void listen<AgentView>(AGENT_STATE_EVENT, (event) => {
      eventSeen = true;
      setView(event.payload);
    }).then((stop) => {
      if (disposed) {
        stop();
        return;
      }
      stopListening = stop;
      // A window that loads or reloads shows the agent's state at once, without waiting for the next event. Before the
      // first view the core answers null: the window keeps waiting for the event.
      invoke<AgentView | null>(GET_AGENT_STATE_COMMAND).then(
        (last) => {
          if (!disposed && !eventSeen && typeof last === 'object' && last !== null) {
            setView(last);
          }
        },
        () => undefined,
      );
    });
    return () => {
      disposed = true;
      stopListening?.();
    };
  }, []);

  // The tray's "Agent options…" (AGW-11, AGW-12).
  useEffect(() => {
    let disposed = false;
    let stopListening: (() => void) | undefined;
    void listen(SHOW_OPTIONS_EVENT, () => {
      setScreen(OPTIONS);
    }).then((stop) => {
      if (disposed) {
        stop();
      } else {
        stopListening = stop;
      }
    });
    return () => {
      disposed = true;
      stopListening?.();
    };
  }, []);

  // The three texts of the tray menu, translated here once; the items and what they do are fixed in Rust (AGW-11).
  const trayOpenWindow = translate('window.tray.openWindow');
  const trayOptions = translate('window.tray.options');
  const trayQuit = translate('window.tray.quit');
  useEffect(() => {
    void invoke(SET_TRAY_MENU_COMMAND, { openWindow: trayOpenWindow, options: trayOptions, quit: trayQuit });
  }, [trayOpenWindow, trayOptions, trayQuit]);

  useEffect(() => {
    let disposed = false;
    void invoke<boolean>(GET_CONSENT_COMMAND).then((stored) => {
      if (!disposed) {
        setConsent(stored === true);
      }
    });
    return () => {
      disposed = true;
    };
  }, []);

  useEffect(() => {
    let disposed = false;
    // The opt-out never disappears: a failed or unexpected answer leaves the switch on screen (OBT-14, OBT-15).
    invoke<unknown>(GET_DIAGNOSTICS_COMMAND).then(
      (stored) => {
        if (!disposed) {
          setDiagnostics(isDiagnosticsAnswer(stored) ? stored : DIAGNOSTICS_UNREADABLE);
        }
      },
      () => {
        if (!disposed) {
          setDiagnostics(DIAGNOSTICS_UNREADABLE);
        }
      },
    );
    return () => {
      disposed = true;
    };
  }, []);

  const requestNewCode = () => {
    void invoke(GET_NEW_CODE_COMMAND);
  };
  // The window passes a name from a closed list; the app turns it into an address (AGW-10).
  const openSite = (target: SiteTarget) => {
    void invoke(OPEN_SITE_COMMAND, { target });
  };
  const changeConsent = (next: boolean) => {
    setConsentFailed(false);
    invoke<boolean>(SET_CONSENT_COMMAND, { consent: next }).then(
      (stored) => {
        setConsent(stored === true);
        // Withdrawing returns to the terms; agreeing returns to the state.
        setScreen(MAIN);
      },
      () => setConsentFailed(true),
    );
  };

  const changeDiagnostics = (enabled: boolean) => {
    setDiagnosticsFailed(false);
    invoke<boolean>(SET_DIAGNOSTICS_COMMAND, { enabled }).then(
      (stored) =>
        setDiagnostics((current) => (current === null ? current : { ...current, enabled: stored === true })),
      () => setDiagnosticsFailed(true),
    );
  };

  // The core stores the combination or refuses it with a reason code, which the view shows (AST-01).
  const changeHotkey = async (combination: string) => {
    await invoke(SET_HOTKEY_COMMAND, { combination });
  };

  const goMain = () => setScreen(MAIN);
  const goFullTerms = () => setScreen(FULL_TERMS);
  const goOptions = () => setScreen(OPTIONS);
  if (consent === null) {
    return null;
  }
  const panel =
    DiagnosticsSlot === null || view === null ? undefined : (
      <Suspense fallback={null}>
        <DiagnosticsSlot view={view} />
      </Suspense>
    );
  const common = { version: VERSION, translate, onOpen: openSite, panel };

  if (!consent) {
    return screen === FULL_TERMS ? (
      <FullTermsView
        translate={translate}
        consent={false}
        failed={consentFailed}
        onBack={goMain}
        onAgree={() => changeConsent(true)}
        onWithdraw={() => changeConsent(false)}
      />
    ) : (
      <TermsView
        translate={translate}
        failed={consentFailed}
        onAgree={() => changeConsent(true)}
        onReadFull={goFullTerms}
      />
    );
  }
  if (screen === FULL_TERMS) {
    return (
      <FullTermsView
        translate={translate}
        consent
        failed={consentFailed}
        onBack={goOptions}
        onAgree={() => changeConsent(true)}
        onWithdraw={() => changeConsent(false)}
      />
    );
  }
  if (screen === OPTIONS) {
    return (
      <OptionsView
        translate={translate}
        consent
        consentFailed={consentFailed}
        onConsentChange={changeConsent}
        onReadFull={goFullTerms}
        hotkey={view?.hotkey ?? null}
        onHotkeyChange={changeHotkey}
        diagnostics={diagnostics}
        diagnosticsFailed={diagnosticsFailed}
        onDiagnosticsChange={changeDiagnostics}
        onBack={goMain}
      />
    );
  }

  const state = windowState(view, true);
  switch (state.screen) {
    case 'attention':
      return view === null ? null : (
        <AttentionView {...common} cause={state.cause} view={view} onNewCode={requestNewCode} />
      );
    case 'readyCheck':
      return <ReadyCheckView {...common} hotkey={view?.hotkey ?? ''} />;
    case 'confirmed':
      return view?.room ? <ConfirmedView {...common} room={view.room} /> : null;
    case 'joining':
      return view?.room ? <JoiningView {...common} room={view.room} /> : null;
    case 'connected':
      return <ConnectedView {...common} />;
    default:
      return (
        <PairView
          {...common}
          pairing={view?.pairing ?? PAIRING_BEFORE_FIRST_STATE}
          onNewCode={requestNewCode}
        />
      );
  }
}
