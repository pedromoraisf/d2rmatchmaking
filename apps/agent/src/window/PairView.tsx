// State 1, "pair this PC" (AGW-03): the code in two groups of three digits with its minutes left, and the link to the
// site's profile where the player types it. The code is the only thing the window shows by itself that needs action.
import type { ReactNode } from 'react';
import { Button, type Status } from '@d2rmm/design-system';
import type { PairingState, Translate } from '../shared/labels.ts';
import type { OpenSite, SiteTarget } from './siteTargets.ts';
import { frameStyles, WindowFooter, WindowFrame, type Mascot } from './WindowFrame.tsx';

interface PairViewProps {
  pairing: PairingState;
  version: string;
  translate: Translate;
  onOpen: OpenSite;
  onNewCode: () => void;
  panel?: ReactNode;
}

const CODE_GROUP = 3;
const MASCOT: Mascot = 'primary';
const DOT: Status = 'attention';
const PAIR: SiteTarget = 'pair';

export function PairView({ pairing, version, translate, onOpen, onNewCode, panel }: PairViewProps) {
  const footer = <WindowFooter version={version} translate={translate} onOpen={onOpen} />;
  const statusText = translate('window.status.notPaired');
  const pairLabel = translate('window.cta.pair');
  const pairButton = <Button onClick={() => onOpen(PAIR)}>{pairLabel}</Button>;
  let line: string;
  let cta = pairButton;
  let code: string | null = null;
  if (typeof pairing === 'object') {
    code = pairing.showingCode.code;
    line = translate('window.line.pair');
  } else if (pairing === 'paused') {
    line = translate('window.line.pairPaused');
    const newCodeLabel = translate('window.cta.newCode');
    cta = <Button onClick={onNewCode}>{newCodeLabel}</Button>;
  } else {
    line = translate(
      pairing === 'rateLimited' ? 'window.line.pairRateLimited' : 'window.line.pairRequesting',
    );
  }
  const minutes = typeof pairing === 'object' ? pairing.showingCode.minutesLeft : null;
  const codeLabel = code === null ? null : translate('window.codeLabel', { code });
  const expires = minutes === null ? null : translate('window.line.pairExpires', { minutes });
  return (
    <WindowFrame
      mascot={MASCOT}
      status={{ dot: DOT, text: statusText }}
      statusLabel={statusText}
      footer={footer}
      panel={panel}
      compact={code !== null}
      cta={cta}
    >
      {code === null ? null : (
        <p className={frameStyles['code']} role="img" aria-label={codeLabel ?? undefined}>
          {`${code.slice(0, CODE_GROUP)} ${code.slice(CODE_GROUP)}`}
        </p>
      )}
      <p className={frameStyles['line']}>{line}</p>
      {expires === null ? null : <p className={frameStyles['line']}>{expires}</p>}
    </WindowFrame>
  );
}
