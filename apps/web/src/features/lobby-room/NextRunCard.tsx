// The next run, ahead of time (RSC-13): the name the server reserved for it, and for the host the one button that starts
// it. The site never makes a name up: with none reserved, the card says so and the button stays disabled. The button is
// also disabled until the room is `active`, because the server refuses a run before everyone is in.
import { Button, Panel } from '@d2rmm/design-system';
import { useTranslation } from 'react-i18next';
import type { ApiClient } from '../../shared/api-client.ts';
import { useRoomAction } from './use-room-action.ts';
import styles from './NextRunCard.module.css';

const START_ACTION = 'web.action.next-run';

export interface NextRunCardProps {
  roomId: string;
  /** The name run N + 1 will have; null or undefined while the room has not reserved one. */
  nextGameName: string | null | undefined;
  isHost: boolean;
  /** Whether the room is `active`: the only stage in which the server opens the next run. */
  canStart: boolean;
  client: ApiClient;
  onActed: () => void;
}

export function NextRunCard({ roomId, nextGameName, isHost, canStart, client, onActed }: NextRunCardProps) {
  const { t } = useTranslation();
  const { act, failed } = useRoomAction(onActed);
  const named = nextGameName !== null && nextGameName !== undefined;
  return (
    <Panel heading={t('room.inGame.next.heading')} headingLevel={3} className={styles['card']}>
      {named ? (
        <p className={styles['name']}>
          <code>{nextGameName}</code>
        </p>
      ) : (
        <p className={styles['none']}>{t('room.inGame.next.none')}</p>
      )}
      <p className={styles['line']}>
        {t(isHost ? 'room.inGame.next.hostLine' : 'room.inGame.next.memberLine')}
      </p>
      {isHost ? (
        <Button
          disabled={!named || !canStart}
          onClick={() => void act(START_ACTION, () => client.openNextRun(roomId))}
        >
          {t('room.inGame.next.start')}
        </Button>
      ) : null}
      {failed ? <p role="alert">{t('room.actionFailed')}</p> : null}
    </Panel>
  );
}
