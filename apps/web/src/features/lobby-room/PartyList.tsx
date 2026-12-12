// The party of the room as tiles (RSC-05, RSC-06, RSC-12): the count of members the agents confirmed, one tile per
// member in join order, and the notes under them. Presence is read, never set: there is no control here.
import { PartyTile, type PartyPresence } from '@d2rmm/design-system';
import { useTranslation } from 'react-i18next';
import { classKey, classMark } from '../../shared/labels.ts';
import type { RoomMemberShown } from './room-shown.ts';
import styles from './PartyList.module.css';

export function presenceOf(member: RoomMemberShown): PartyPresence {
  // A closed game wins over every other mark: the system mirrors the game (GCM-02).
  if (member.gameClosed === true) return 'game-closed';
  if (member.elsewhere === true) return 'elsewhere';
  return member.confirmed ? 'in-game' : 'waiting';
}

const PRESENCE_KEYS: Record<PartyPresence, string> = {
  waiting: 'room.party.presence.waiting',
  'in-game': 'room.party.presence.inGame',
  elsewhere: 'room.party.presence.elsewhere',
  'game-closed': 'room.party.presence.gameClosed',
};

export interface PartyListProps {
  members: readonly RoomMemberShown[];
  /** The reader's own account id. */
  you: string;
  /** Also say that a free slot opens in the room list when someone leaves (the in-game screen). */
  showSlotNote?: boolean;
}

export function PartyList({ members, you, showSlotNote = false }: PartyListProps) {
  const { t } = useTranslation();
  const ordered = [...members].sort((a, b) => a.joinOrder - b.joinOrder);
  const inGame = ordered.filter((member) => presenceOf(member) === 'in-game').length;
  return (
    <section aria-labelledby="room-party-heading" className={styles['party']}>
      <div className={styles['head']}>
        <h3 id="room-party-heading" className={styles['heading']}>
          {t('room.party.heading')}
        </h3>
        <p className={styles['count']}>{t('room.party.count', { inGame, total: ordered.length })}</p>
      </div>
      <ul className={styles['tiles']} aria-labelledby="room-party-heading">
        {ordered.map((member) => {
          const presence = presenceOf(member);
          const { class: characterClass, level } = member;
          return (
            <PartyTile
              key={member.accountId}
              code={characterClass !== null ? classMark(characterClass) : undefined}
              name={characterClass !== null ? t(classKey(characterClass)) : undefined}
              levelText={level !== null ? t('room.level', { level }) : undefined}
              unknownLabel={t('room.party.unknown')}
              hostLabel={member.role === 'host' ? t('room.party.hostMark') : undefined}
              youLabel={member.accountId === you ? t('room.party.youMark') : undefined}
              presence={presence}
              presenceLabel={t(PRESENCE_KEYS[presence])}
            />
          );
        })}
      </ul>
      <p className={styles['note']}>{t('room.party.agentNote')}</p>
      {showSlotNote ? <p className={styles['note']}>{t('room.party.slotNote')}</p> : null}
    </section>
  );
}
