// One story per state of the lean window, in English and pt-BR (AGW-01…AGW-09, AGW-16). The default export names the
// group; each named export is a story.
import { FIXTURE_VERSION, PAIR_VIEW } from './fixtures.ts';
import type { PairingState } from '../shared/labels.ts';
import { PairView } from './PairView.tsx';
import { inBothLanguages, noop } from './storyKit.ts';

const PAUSED: PairingState = 'paused';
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
