// The diagnostics panel (AGW-13): what the last look at the game window read, open by default, in preview and staging
// builds only. Counts, the frame size and reason codes: nothing here is sent anywhere, and no name or game text is shown
// (NFR-04, rule 5). This module, its labels and its locale files are reached only through a build-time constant, so a
// production build never contains them (AGW-14, design.md).
import { Button, Panel, type ButtonVariant } from '@d2rmm/design-system';
import { useId, useMemo, useState } from 'react';
import {
  translateLabel,
  type AgentView,
  type CaptureDiagnostics,
  type Diagnostics,
  type HotkeyPress,
  type Translate,
} from '../shared/labels.ts';
import { agentLanguage } from '../shared/language.ts';
import { captureLabels, configLabel, diagnosticsLabels, lastPressLabel } from './labels.ts';
import styles from './DiagnosticsPanel.module.css';
import { panelTranslator } from './panelTranslate.ts';

const GHOST: ButtonVariant = 'ghost';

interface DiagnosticsPanelProps {
  diagnostics: Diagnostics | null;
  capture?: CaptureDiagnostics | undefined;
  // The version of the remote configuration the agent runs; absent is the built-in defaults, 0 (RCF-08).
  configVersion?: number | undefined;
  // The last hotkey press the agent received. Passed by the app; the panel then always shows, so it can say none came.
  lastPress?: HotkeyPress | 'none';
  // The panel's own translator (`panelTranslator`).
  translate: Translate;
}

export function DiagnosticsPanel({
  diagnostics,
  capture,
  configVersion,
  lastPress,
  translate,
}: DiagnosticsPanelProps) {
  const [open, setOpen] = useState(true);
  const listId = useId();
  // A game that runs and gives no frame has no read to show, but the capture still has something to say (CAP-02).
  if (diagnostics === null && capture === undefined && lastPress === undefined) {
    return null;
  }
  const heading = translate('diagnostics.heading');
  const toggle = translate(open ? 'diagnostics.panel.hide' : 'diagnostics.panel.show');
  const labels = [
    ...(diagnostics === null ? [] : diagnosticsLabels(diagnostics)),
    ...(capture === undefined ? [] : captureLabels(capture)),
    configLabel(configVersion ?? 0),
    ...(lastPress === undefined ? [] : [lastPressLabel(lastPress === 'none' ? undefined : lastPress)]),
  ];
  return (
    <Panel heading={heading} headingLevel={3} className={styles['panel']} data-diagnostics-panel="">
      <Button
        variant={GHOST}
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((current) => !current)}
      >
        {toggle}
      </Button>
      <ul id={listId} className={styles['list']} hidden={!open} tabIndex={0}>
        {labels.map((label, index) => (
          <li key={`${label.key}-${index}`}>{translateLabel(translate, label)}</li>
        ))}
      </ul>
    </Panel>
  );
}

const NO_PRESS = 'none';

// What the app mounts in a build that has the panel: the panel over the agent's view, in the window's language, with the
// panel's own strings. All the wiring lives here, so a production build holds none of it (AGW-14).
export function PanelSlot({ view }: { view: AgentView }) {
  const translate = useMemo(() => panelTranslator(agentLanguage(navigator.language)), []);
  return (
    <DiagnosticsPanel
      diagnostics={view.diagnostics}
      capture={view.capture}
      configVersion={view.configVersion}
      lastPress={view.lastPress ?? NO_PRESS}
      translate={translate}
    />
  );
}
