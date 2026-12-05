// The agent's local options (AGW-12), reached from the tray menu: the three controls that are this PC's and that the site
// cannot hold without commanding the agent (rule 5). Capture terms (state, full text, withdraw), the accept hotkey and
// the "send diagnostics" choice of ADR 037 keep their behaviour and their own components; this screen only frames them in
// the same 320 × 440 window with a way back.
import { Button, Panel, type ButtonVariant } from '@d2rmm/design-system';
import type { Translate } from '../shared/labels.ts';
import { ConsentView } from '../views/ConsentView.tsx';
import { HotkeysView } from '../views/HotkeysView.tsx';
import { TelemetryView, type TelemetryTier } from '../views/TelemetryView.tsx';
import optionStyles from '../views/Options.module.css';
import { frameStyles } from './WindowFrame.tsx';

const GHOST: ButtonVariant = 'ghost';

interface OptionsViewProps {
  translate: Translate;
  consent: boolean;
  consentFailed: boolean;
  onConsentChange: (consent: boolean) => void;
  onReadFull: () => void;
  // Absent until the core published its first state.
  hotkey: string | null;
  // Resolves when the core stored the combination; rejects with the reason code when it refused it (AST-01).
  onHotkeyChange: (combination: string) => Promise<void>;
  // Absent until the store answered.
  diagnostics: { enabled: boolean; tier: TelemetryTier | null } | null;
  diagnosticsFailed: boolean;
  onDiagnosticsChange: (enabled: boolean) => void;
  onBack: () => void;
}

export function OptionsView(props: OptionsViewProps) {
  const { translate } = props;
  const back = translate('window.terms.back');
  const kicker = translate('window.options.kicker');
  const title = translate('window.options.title');
  return (
    <div className={frameStyles['frame']}>
      <main className={frameStyles['screen']}>
        <header className={frameStyles['header']}>
          <Button variant={GHOST} onClick={props.onBack}>
            {back}
          </Button>
          <p className={frameStyles['kicker']}>{kicker}</p>
          <h1 className={frameStyles['title']}>{title}</h1>
        </header>
        <div
          className={`${frameStyles['scroll']} ${optionStyles['stack']}`}
          tabIndex={0}
          role="region"
          aria-label={title}
        >
          <Panel>
            <ConsentView
              consent={props.consent}
              failed={props.consentFailed}
              translate={translate}
              onChange={props.onConsentChange}
              onReadFull={props.onReadFull}
            />
          </Panel>
          {props.hotkey === null ? null : (
            <Panel>
              <HotkeysView hotkey={props.hotkey} translate={translate} onChange={props.onHotkeyChange} />
            </Panel>
          )}
          {props.diagnostics === null ? null : (
            <Panel>
              <TelemetryView
                enabled={props.diagnostics.enabled}
                tier={props.diagnostics.tier}
                failed={props.diagnosticsFailed}
                translate={translate}
                onChange={props.onDiagnosticsChange}
              />
            </Panel>
          )}
        </div>
      </main>
    </div>
  );
}
