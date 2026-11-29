// What the player can do with the room: Leave room (everyone, no confirmation), Close room (host, after a confirmation
// because it releases everyone) and, on the in-game screen, the host's Start next run (RSC-08, RSC-13). The actions keep
// F1's traced names; a refused action says so and leaves the screen as it was.
import { useState, type ReactNode } from 'react';
import { Button, Dialog, type ButtonVariant } from '@d2rmm/design-system';
import { useTranslation } from 'react-i18next';
import type { ApiClient } from '../../shared/api-client.ts';
import { useRoomAction } from './use-room-action.ts';
import styles from './RoomActions.module.css';

const GHOST: ButtonVariant = 'ghost';
const ACCEPT: ButtonVariant = 'accept';
const LEAVE_ACTION = 'web.action.leave-room';
const CLOSE_ACTION = 'web.action.close-room';

export interface RoomActionsProps {
  roomId: string;
  isHost: boolean;
  client: ApiClient;
  /** Called after an action went through, so the site reads its room again. */
  onActed: () => void;
  /** Called when the player asked to leave, before the request: the screen then knows the exit was theirs (RSC-18). */
  onLeaveRequested?: () => void;
  /** Called when the server refused the leave, so the screen no longer treats a later exit as the player's own. */
  onLeaveRefused?: () => void;
  /** Extra controls placed before the room's own (the next run button of the in-game screen). */
  children?: ReactNode;
}

export function RoomActions({
  roomId,
  isHost,
  client,
  onActed,
  onLeaveRequested,
  onLeaveRefused,
  children,
}: RoomActionsProps) {
  const { t } = useTranslation();
  const [confirming, setConfirming] = useState(false);
  const { act, failed } = useRoomAction(onActed);

  return (
    <div className={styles['actions']}>
      <div className={styles['buttons']}>
        {children}
        {isHost ? (
          <Button variant={GHOST} onClick={() => setConfirming(true)}>
            {t('room.close')}
          </Button>
        ) : null}
        <Button
          variant={GHOST}
          onClick={() => {
            onLeaveRequested?.();
            void act(LEAVE_ACTION, () => client.leaveRoom(roomId)).then((ok) => {
              if (!ok) onLeaveRefused?.();
            });
          }}
        >
          {t('room.leave')}
        </Button>
      </div>
      {failed ? <p role="alert">{t('room.actionFailed')}</p> : null}
      <Dialog
        open={confirming}
        onClose={() => setConfirming(false)}
        title={t('room.closeDialog.title')}
        footer={
          <>
            <Button variant={GHOST} onClick={() => setConfirming(false)}>
              {t('room.closeDialog.cancel')}
            </Button>
            <Button
              variant={ACCEPT}
              onClick={() => {
                setConfirming(false);
                void act(CLOSE_ACTION, () => client.closeRoom(roomId));
              }}
            >
              {t('room.closeDialog.confirm')}
            </Button>
          </>
        }
      >
        {t('room.closeDialog.body')}
      </Dialog>
    </div>
  );
}
