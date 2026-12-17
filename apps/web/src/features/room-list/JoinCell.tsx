// The "Join" action of a row (OPW-03): enabled only when the row takes a join and the account and the active character can
// enter it; off, it shows why as text next to it (read without focusing a disabled button). A refusal after the click is shown
// on the row and the list stays (OPR-07, OPR-08); a success hands the room to the page, which shows the room screen.
import { useId, useState } from 'react';
import { Button } from '@d2rmm/design-system';
import type { CharacterView, RoomView } from '@d2rmm/contracts';
import { useTranslation } from 'react-i18next';
import type { ApiClient } from '../../shared/api-client.ts';
import { tracedAction } from '../../shared/telemetry.ts';
import styles from './JoinCell.module.css';
import { joinBlockKeys } from './join-block.ts';
import { refusalKeys } from './room-refusal.ts';
import type { RoomEntry } from './room-list-state.ts';

const GHOST = 'ghost' as const;

export interface JoinCellProps {
  readonly entry: RoomEntry;
  /** The list's active character: the one the join is made with. */
  readonly character: CharacterView | null;
  readonly agentOnline: boolean;
  readonly inRoom: boolean;
  readonly client: ApiClient;
  /** Called with the room after the API accepted the join. */
  readonly onJoined: (room: RoomView) => void;
}

export function JoinCell({ entry, character, agentOnline, inRoom, client, onJoined }: JoinCellProps) {
  const { t } = useTranslation();
  const reasonId = useId();
  const [sending, setSending] = useState(false);
  const [problems, setProblems] = useState<readonly string[]>([]);
  const blocked = joinBlockKeys(entry, { character, agentOnline, inRoom });

  async function join() {
    if (character === null || blocked.length > 0) {
      return;
    }
    setSending(true);
    const joined = await tracedAction('site.join-room', () =>
      client.joinRoom(entry.row.id, { characterId: character.id }),
    );
    setSending(false);
    if (joined.ok) {
      setProblems([]);
      onJoined(joined.value);
      return;
    }
    setProblems(
      joined.failure === 'refused' && joined.roomRefusal !== undefined
        ? refusalKeys(joined.roomRefusal)
        : ['roomEntry.failed'],
    );
  }

  return (
    <div className={styles['cell']}>
      <Button
        variant={GHOST}
        disabled={blocked.length > 0 || sending}
        loading={sending}
        aria-describedby={blocked.length > 0 ? reasonId : undefined}
        aria-label={t('roomEntry.join.label', { room: entry.row.gameName })}
        onClick={() => void join()}
      >
        {t('roomEntry.join.action')}
      </Button>
      {blocked.length > 0 ? (
        <span id={reasonId} className={styles['reason']}>
          {blocked.map((key) => t(key)).join(', ')}
        </span>
      ) : null}
      {problems.length > 0 ? (
        <span role="alert" className={styles['reason']}>
          {problems.map((key) => t(key)).join(' ')}
        </span>
      ) : null}
    </div>
  );
}
