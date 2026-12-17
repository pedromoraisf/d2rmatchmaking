// States 2 to 6 of the lean window (AGW-04…AGW-08): connected, ready check, joining, presence confirmed, needs attention.
// Each draws what the view carries; the choice between them is `windowState`. The link out is a button the player presses:
// nothing here opens the browser by itself (rule 5).
import type { ReactNode } from 'react';
import { Button, type ButtonVariant, type Status } from '@d2rmm/design-system';
import {
  revealLabel,
  translateLabel,
  type AgentView,
  type RoomState,
  type Translate,
} from '../shared/labels.ts';
import type { OpenSite, SiteTarget } from './siteTargets.ts';
import type { AttentionCause } from './windowState.ts';
import { frameStyles, WindowFooter, WindowFrame, type Mascot } from './WindowFrame.tsx';

interface StateProps {
  // The diagnostics panel, in the builds that have it (AGW-13).
  panel?: ReactNode;
  version: string;
  translate: Translate;
  onOpen: OpenSite;
}

const PRIMARY: Mascot = 'primary';
const WINK: Mascot = 'wink';
const RAGE: Mascot = 'rage';
const ONLINE: Status = 'online';
const ATTENTION: Status = 'attention';
const ERROR: Status = 'error';
const ACCEPT: ButtonVariant = 'accept';
const ROOMS: SiteTarget = 'rooms';
const READY_CHECK: SiteTarget = 'readyCheck';
const ROOM: SiteTarget = 'room';
const HELP: SiteTarget = 'help';

export function ConnectedView({ version, translate, onOpen, panel }: StateProps) {
  const status = translate('window.status.connected');
  const line = translate('window.line.connected');
  const cta = translate('window.cta.rooms');
  return (
    <WindowFrame
      mascot={PRIMARY}
      status={{ dot: ONLINE, text: status }}
      statusLabel={status}
      panel={panel}
      footer={<WindowFooter version={version} translate={translate} onOpen={onOpen} />}
      cta={<Button onClick={() => onOpen(ROOMS)}>{cta}</Button>}
    >
      <p className={frameStyles['line']}>{line}</p>
    </WindowFrame>
  );
}

// The ready check is answered on the site or with the hotkey: no countdown and no Accept button here (AGW-05).
export function ReadyCheckView({
  hotkey,
  version,
  translate,
  onOpen,
  panel,
}: StateProps & { hotkey: string }) {
  const status = translate('window.status.partyFound');
  const line = translate('window.line.readyCheck', { hotkey });
  const cta = translate('window.cta.readyCheck');
  return (
    <WindowFrame
      mascot={RAGE}
      status={{ dot: ATTENTION, text: status }}
      statusLabel={status}
      panel={panel}
      footer={<WindowFooter version={version} translate={translate} onOpen={onOpen} />}
      cta={
        <Button variant={ACCEPT} onClick={() => onOpen(READY_CHECK)}>
          {cta}
        </Button>
      }
    >
      <p className={frameStyles['line']}>{line}</p>
    </WindowFrame>
  );
}

// The room's name is the one the view already carries, never another (AGW-06).
export function JoiningView({ room, version, translate, onOpen, panel }: StateProps & { room: RoomState }) {
  const closed = room.gameClosed === true;
  const status = translate(closed ? 'window.status.gameClosed' : 'window.status.lookingForYou');
  const nameLabel = translate('window.gameNameLabel');
  let line = translate('window.line.joining');
  if (closed) {
    line = translate('window.line.gameClosed');
  } else if (room.elsewhere === true) {
    line = translate('room.elsewhere', { gameName: room.gameName });
  }
  const reveal = closed ? null : revealLabel(room);
  const revealText = reveal === null ? null : translateLabel(translate, reveal);
  const cta = translate('window.cta.room');
  return (
    <WindowFrame
      mascot={WINK}
      status={{ dot: ATTENTION, text: status }}
      statusLabel={status}
      panel={panel}
      footer={<WindowFooter version={version} translate={translate} onOpen={onOpen} />}
      cta={<Button onClick={() => onOpen(ROOM)}>{cta}</Button>}
    >
      <p className={frameStyles['name']} aria-label={nameLabel}>
        {room.gameName}
      </p>
      <p className={frameStyles['line']}>{line}</p>
      {revealText === null ? null : <p className={frameStyles['line']}>{revealText}</p>}
    </WindowFrame>
  );
}

export function ConfirmedView({ room, version, translate, onOpen, panel }: StateProps & { room: RoomState }) {
  const status = translate('window.status.presenceConfirmed');
  const nameLabel = translate('window.gameNameLabel');
  const line = translate('window.line.confirmed');
  const cta = translate('window.cta.room');
  return (
    <WindowFrame
      mascot={WINK}
      status={{ dot: ONLINE, text: status }}
      statusLabel={status}
      panel={panel}
      footer={<WindowFooter version={version} translate={translate} onOpen={onOpen} />}
      cta={<Button onClick={() => onOpen(ROOM)}>{cta}</Button>}
    >
      <p className={frameStyles['name']} aria-label={nameLabel}>
        {room.gameName}
      </p>
      <p className={frameStyles['line']}>{line}</p>
    </WindowFrame>
  );
}

const STATUS_KEYS: Record<AttentionCause, string> = {
  updateRequired: 'window.status.updateRequired',
  offline: 'window.status.offline',
  pairingFailed: 'window.status.pairingFailed',
  hotkeyRefused: 'window.status.hotkeyRefused',
  updateFailed: 'window.status.updateFailed',
  noFrame: 'window.status.noFrame',
  notVerified: 'window.status.notVerified',
};
const LINE_KEYS: Record<AttentionCause, string> = {
  updateRequired: 'window.line.updateRequired',
  offline: 'window.line.offline',
  pairingFailed: 'window.line.pairingFailed',
  hotkeyRefused: 'window.line.hotkeyRefused',
  updateFailed: 'window.line.updateFailed',
  noFrame: 'window.line.noFrame',
  notVerified: 'window.line.notVerified',
};
// A problem that blocks the agent is an error; one it can ride out is an attention (the mark has a shape and a text too).
const DOT_OF: Record<AttentionCause, Status> = {
  updateRequired: ERROR,
  offline: ERROR,
  pairingFailed: ERROR,
  hotkeyRefused: ATTENTION,
  updateFailed: ATTENTION,
  noFrame: ERROR,
  notVerified: ATTENTION,
};

interface AttentionProps extends StateProps {
  cause: AttentionCause;
  view: AgentView;
  onNewCode: () => void;
}

export function AttentionView({ cause, view, version, translate, onOpen, onNewCode, panel }: AttentionProps) {
  const status = translate(STATUS_KEYS[cause]);
  const line =
    cause === 'hotkeyRefused'
      ? translate(LINE_KEYS[cause], { key: view.hotkey, reason: view.hotkeyUnavailable ?? '' })
      : translate(LINE_KEYS[cause]);
  const help = translate('window.cta.help');
  const newCode = translate('window.cta.newCode');
  const cta =
    cause === 'pairingFailed' ? (
      <Button onClick={onNewCode}>{newCode}</Button>
    ) : (
      <Button onClick={() => onOpen(HELP)}>{help}</Button>
    );
  return (
    <WindowFrame
      mascot={PRIMARY}
      dimmed
      status={{ dot: DOT_OF[cause], text: status }}
      statusLabel={status}
      panel={panel}
      footer={<WindowFooter version={version} translate={translate} onOpen={onOpen} />}
      cta={cta}
    >
      <p className={frameStyles['line']}>{line}</p>
    </WindowFrame>
  );
}
