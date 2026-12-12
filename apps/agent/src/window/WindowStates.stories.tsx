// One story per state of the lean window, in English and pt-BR (AGW-01…AGW-09, AGW-16). The default export names the
// group; each named export is a story.
import type { PairingState, RoomState } from '../shared/labels.ts';
import type { TelemetryTier } from '../views/TelemetryView.tsx';
import {
  ATTENTION_VIEWS,
  CONFIRMED_VIEW,
  GAME_CLOSED_VIEW,
  ELSEWHERE_VIEW,
  FIXTURE_HOTKEY,
  FIXTURE_VERSION,
  JOINING_VIEW,
  PAIR_VIEW,
} from './fixtures.ts';
import { PairView } from './PairView.tsx';
import { AttentionView, ConfirmedView, ConnectedView, JoiningView, ReadyCheckView } from './StateViews.tsx';
import { inBothLanguages, noop, showsAllWithoutScrolling } from './storyKit.ts';
import { OptionsView } from './OptionsView.tsx';
import { FullTermsView, TermsView } from './TermsViews.tsx';

const PAUSED: PairingState = 'paused';
const PRODUCTION_TIER: TelemetryTier = 'production';
const GROUP = 'Agent window/States';
export default { title: GROUP };

const pair = inBothLanguages((translate) => (
  <PairView
    pairing={PAIR_VIEW.pairing}
    version={FIXTURE_VERSION}
    translate={translate}
    onOpen={noop}
    onNewCode={noop}
  />
));
const paused = inBothLanguages((translate) => (
  <PairView pairing={PAUSED} version={FIXTURE_VERSION} translate={translate} onOpen={noop} onNewCode={noop} />
));
export const Pair = pair.en;
export const PairPtBR = pair.ptBR;
export const PairPaused = paused.en;
export const PairPausedPtBR = paused.ptBR;

const connected = inBothLanguages((translate) => (
  <ConnectedView version={FIXTURE_VERSION} translate={translate} onOpen={noop} />
));
export const Connected = connected.en;
export const ConnectedPtBR = connected.ptBR;

const readyCheck = inBothLanguages((translate) => (
  <ReadyCheckView hotkey={FIXTURE_HOTKEY} version={FIXTURE_VERSION} translate={translate} onOpen={noop} />
));
export const ReadyCheck = readyCheck.en;
export const ReadyCheckPtBR = readyCheck.ptBR;

const joining = inBothLanguages((translate) => (
  <JoiningView
    room={JOINING_VIEW.room as RoomState}
    version={FIXTURE_VERSION}
    translate={translate}
    onOpen={noop}
  />
));
const elsewhere = inBothLanguages((translate) => (
  <JoiningView
    room={ELSEWHERE_VIEW.room as RoomState}
    version={FIXTURE_VERSION}
    translate={translate}
    onOpen={noop}
  />
));
export const Joining = joining.en;
export const JoiningPtBR = joining.ptBR;
export const JoiningElsewhere = elsewhere.en;
export const JoiningElsewherePtBR = elsewhere.ptBR;

const gameClosed = inBothLanguages((translate) => (
  <JoiningView
    room={GAME_CLOSED_VIEW.room as RoomState}
    version={FIXTURE_VERSION}
    translate={translate}
    onOpen={noop}
  />
));
export const GameClosed = gameClosed.en;
export const GameClosedPtBR = gameClosed.ptBR;

const confirmed = inBothLanguages((translate) => (
  <ConfirmedView
    room={CONFIRMED_VIEW.room as RoomState}
    version={FIXTURE_VERSION}
    translate={translate}
    onOpen={noop}
  />
));
export const Confirmed = confirmed.en;
export const ConfirmedPtBR = confirmed.ptBR;

const attention = (cause: keyof typeof ATTENTION_VIEWS) =>
  inBothLanguages((translate) => (
    <AttentionView
      cause={cause}
      view={ATTENTION_VIEWS[cause]}
      version={FIXTURE_VERSION}
      translate={translate}
      onOpen={noop}
      onNewCode={noop}
    />
  ));
const offline = attention('offline');
const updateRequired = attention('updateRequired');
const updateFailed = attention('updateFailed');
const pairingFailed = attention('pairingFailed');
const hotkeyRefused = attention('hotkeyRefused');
const noFrame = attention('noFrame');
const notVerified = attention('notVerified');
export const AttentionOffline = offline.en;
export const AttentionOfflinePtBR = offline.ptBR;
export const AttentionUpdateRequired = updateRequired.en;
export const AttentionUpdateRequiredPtBR = updateRequired.ptBR;
export const AttentionUpdateFailed = updateFailed.en;
export const AttentionUpdateFailedPtBR = updateFailed.ptBR;
export const AttentionPairingFailed = pairingFailed.en;
export const AttentionPairingFailedPtBR = pairingFailed.ptBR;
export const AttentionHotkeyRefused = hotkeyRefused.en;
export const AttentionHotkeyRefusedPtBR = hotkeyRefused.ptBR;
export const AttentionNoFrame = noFrame.en;
export const AttentionNoFramePtBR = noFrame.ptBR;
export const AttentionNotVerified = notVerified.en;
export const AttentionNotVerifiedPtBR = notVerified.ptBR;

const terms = inBothLanguages(
  (translate) => <TermsView translate={translate} failed={false} onAgree={noop} onReadFull={noop} />,
  showsAllWithoutScrolling,
);
const termsFailed = inBothLanguages(
  (translate) => <TermsView translate={translate} failed onAgree={noop} onReadFull={noop} />,
  showsAllWithoutScrolling,
);
const fullTerms = inBothLanguages((translate) => (
  <FullTermsView
    translate={translate}
    consent={false}
    failed={false}
    onBack={noop}
    onAgree={noop}
    onWithdraw={noop}
  />
));
const fullTermsAgreed = inBothLanguages((translate) => (
  <FullTermsView
    translate={translate}
    consent
    failed={false}
    onBack={noop}
    onAgree={noop}
    onWithdraw={noop}
  />
));
export const Terms = terms.en;
export const TermsPtBR = terms.ptBR;
export const TermsNotSaved = termsFailed.en;
export const TermsNotSavedPtBR = termsFailed.ptBR;
export const FullTerms = fullTerms.en;
export const FullTermsPtBR = fullTerms.ptBR;
export const FullTermsAgreed = fullTermsAgreed.en;
export const FullTermsAgreedPtBR = fullTermsAgreed.ptBR;

const options = inBothLanguages((translate) => (
  <OptionsView
    translate={translate}
    consent
    consentFailed={false}
    onConsentChange={noop}
    onReadFull={noop}
    hotkey={FIXTURE_HOTKEY}
    onHotkeyChange={() => Promise.resolve()}
    diagnostics={{ enabled: true, tier: PRODUCTION_TIER }}
    diagnosticsFailed={false}
    onDiagnosticsChange={noop}
    onBack={noop}
  />
));
export const Options = options.en;
export const OptionsPtBR = options.ptBR;
