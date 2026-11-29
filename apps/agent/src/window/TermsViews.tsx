// The capture terms, before anything else while the player has not consented (AGW-09, NFR-05): the short screen with
// "I agree", and the full text in the same window. The full text reuses the consent strings the agent already shows
// (`consent.*`), so no new legal claim is written here.
import { Button, Panel, type ButtonVariant } from '@d2rmm/design-system';
import type { Translate } from '../shared/labels.ts';
import { frameStyles } from './WindowFrame.tsx';

const GHOST: ButtonVariant = 'ghost';

interface TermsProps {
  translate: Translate;
  // The store refused the change: the window says so and stays on this screen (CHR-14).
  failed: boolean;
  onAgree: () => void;
  onReadFull: () => void;
}

function TermsLists({ translate }: { translate: Translate }) {
  const readsHeading = translate('window.terms.readsHeading');
  const neverHeading = translate('window.terms.neverHeading');
  const reads = [
    translate('window.terms.reads.gameName'),
    translate('window.terms.reads.characters'),
    translate('window.terms.reads.screen'),
  ];
  const never = [
    translate('window.terms.never.memory'),
    translate('window.terms.never.input'),
    translate('window.terms.never.outside'),
  ];
  return (
    <>
      <h2 className={frameStyles['groupHeading']}>{readsHeading}</h2>
      <ul className={`${frameStyles['list']} ${frameStyles['compactList']}`}>
        {reads.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
      <h2 className={frameStyles['groupHeading']}>{neverHeading}</h2>
      <ul className={`${frameStyles['list']} ${frameStyles['compactList']}`}>
        {never.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </>
  );
}

export function TermsView({ translate, failed, onAgree, onReadFull }: TermsProps) {
  const kicker = translate('window.terms.kicker');
  const title = translate('window.terms.title');
  const agree = translate('window.terms.agree');
  const readFull = translate('window.terms.readFull');
  const notSaved = failed ? translate('consent.notSaved') : null;
  return (
    <div className={frameStyles['frame']}>
      <main className={frameStyles['screen']}>
        <header className={frameStyles['header']}>
          <p className={frameStyles['kicker']}>{kicker}</p>
          <h1 className={frameStyles['title']}>{title}</h1>
        </header>
        {/* A box that scrolls is reachable by keyboard, so a player without a mouse can read to the end (NFR-13). */}
        <div className={frameStyles['scroll']} tabIndex={0} role="region" aria-label={title}>
          <TermsLists translate={translate} />
        </div>
        {notSaved === null ? null : (
          <p className={frameStyles['alert']} role="alert">
            {notSaved}
          </p>
        )}
        <div className={frameStyles['buttons']}>
          <Button onClick={onAgree}>{agree}</Button>
          <Button variant={GHOST} className={frameStyles['smallButton']} onClick={onReadFull}>
            {readFull}
          </Button>
        </div>
      </main>
    </div>
  );
}

interface FullTermsProps {
  translate: Translate;
  // Whether the player has already agreed: the last button then withdraws, otherwise it agrees.
  consent: boolean;
  failed: boolean;
  onBack: () => void;
  onAgree: () => void;
  onWithdraw: () => void;
}

export function FullTermsView({ translate, consent, failed, onBack, onAgree, onWithdraw }: FullTermsProps) {
  const back = translate('window.terms.back');
  const title = translate('window.terms.fullTitle');
  const paragraphs = [
    translate('consent.captured'),
    translate('consent.sent'),
    translate('consent.neverLeaves'),
  ];
  const action = translate(consent ? 'consent.withdraw' : 'window.terms.agree');
  const notSaved = failed ? translate('consent.notSaved') : null;
  return (
    <div className={frameStyles['frame']}>
      <main className={frameStyles['screen']}>
        <header className={frameStyles['header']}>
          <Button variant={GHOST} onClick={onBack}>
            {back}
          </Button>
          <h1 className={frameStyles['title']}>{title}</h1>
        </header>
        <Panel className={frameStyles['scroll']} tabIndex={0} aria-label={title}>
          <TermsLists translate={translate} />
          {paragraphs.map((paragraph) => (
            <p key={paragraph} className={frameStyles['paragraph']}>
              {paragraph}
            </p>
          ))}
        </Panel>
        {notSaved === null ? null : (
          <p className={frameStyles['alert']} role="alert">
            {notSaved}
          </p>
        )}
        <Button onClick={consent ? onWithdraw : onAgree}>{action}</Button>
      </main>
    </div>
  );
}
