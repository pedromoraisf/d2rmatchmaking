// One room of the list (RLU-02, RLU-04): origin mark, game name, the facts of the room, the party and the status of the
// room for the player (full, not joinable now, or the fit of the active character with its reasons).
import { PartyPips, Tag, TableCell, TableRow } from '@d2rmm/design-system';
import { useTranslation } from 'react-i18next';
import { difficultyKey, eraKey, ladderKey, modeKey, stageKey } from '../../shared/labels.ts';
import type { RoomEntry } from './room-list-state.ts';
import { JoinCell, type JoinCellProps } from './JoinCell.tsx';
import styles from './RoomRow.module.css';

const PLATFORM = 'platform' as const;
const ROW = 'row' as const;
const ACCENT = 'accent' as const;
const NEUTRAL = 'neutral' as const;
const OK = 'ok' as const;
const ATTENTION = 'attention' as const;
const LISTITEM = 'listitem' as const;

export interface RoomRowProps {
  entry: RoomEntry;
  /** What the Join column needs; without it the row has no Join column (the list before `open-rooms-screen`). */
  join?: Omit<JoinCellProps, 'entry'>;
}

export function RoomRow({ entry, join }: RoomRowProps) {
  const { t } = useTranslation();
  const { row, acceptsJoin, fit } = entry;
  const full = row.members >= row.capacity;
  const party = { members: row.members, capacity: row.capacity };
  const reasons = fit !== null && !fit.ok ? fit.reasons.map((reason) => t(`roomList.reasons.${reason}`)) : [];
  return (
    <TableRow>
      <TableCell header={ROW}>
        <span className={styles['name']}>
          <Tag tone={row.origin === PLATFORM ? ACCENT : NEUTRAL}>{t(`roomList.origin.${row.origin}`)}</Tag>
          <span className={styles['gameName']}>{row.gameName}</span>
        </span>
        <span className={styles['facts']}>
          <Tag>{t(`roomList.activities.${row.activity}`)}</Tag>
          <Tag>{t(difficultyKey(row.difficulty))}</Tag>
          <Tag>{t(ladderKey(row.ladder))}</Tag>
          <Tag>{t(modeKey(row.core === 'hardcore'))}</Tag>
          <Tag>{t(eraKey(row.era))}</Tag>
        </span>
        {row.tags.length === 0 ? null : (
          <span className={styles['facts']} role="list" aria-label={t('roomList.tags')}>
            {row.tags.map((tag) => (
              <Tag key={tag} tone={ACCENT} role={LISTITEM}>
                {t(`roomEntry.tags.${tag}`)}
              </Tag>
            ))}
          </span>
        )}
      </TableCell>
      <TableCell>{t(stageKey(row.stage))}</TableCell>
      <TableCell numeric>
        <span className={styles['party']}>
          <PartyPips filled={row.members} total={row.capacity} label={t('roomList.partyLabel', party)} />
          <span>{t('roomList.party', party)}</span>
        </span>
      </TableCell>
      <TableCell>
        <span className={styles['status']}>
          {!acceptsJoin ? (
            <Tag tone={ATTENTION}>{full ? t('roomList.status.full') : t('roomList.status.notJoinable')}</Tag>
          ) : null}
          {fit === null ? null : fit.ok ? (
            <Tag tone={OK}>{t('roomList.status.fits')}</Tag>
          ) : (
            <Tag tone={ATTENTION}>{t('roomList.status.doesNotFit', { reasons: reasons.join(', ') })}</Tag>
          )}
        </span>
      </TableCell>
      {join === undefined ? null : (
        <TableCell>
          <JoinCell entry={entry} {...join} />
        </TableCell>
      )}
    </TableRow>
  );
}
