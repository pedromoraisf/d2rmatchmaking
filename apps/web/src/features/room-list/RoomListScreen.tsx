// The room list screen (RLU-01…RLU-08): the main screen of a signed-in player. It holds the filters and the character the fit
// is read for; the rooms come from the stream through `list` and are never read here.
import { useMemo, useState } from 'react';
import type { CharacterView } from '@d2rmm/contracts';
import { TableBox, TableCell, TableRow } from '@d2rmm/design-system';
import { useTranslation } from 'react-i18next';
import { EmptyState } from './EmptyState.tsx';
import { RoomFilters } from './RoomFilters.tsx';
import { RoomRow } from './RoomRow.tsx';
import { entriesOf, filterEntries, NO_FILTERS, type RoomListState } from './room-list-state.ts';
import styles from './RoomListScreen.module.css';

const COL = 'col' as const;

export interface RoomListScreenProps {
  list: RoomListState;
  characters: readonly CharacterView[];
}

export function RoomListScreen({ list, characters }: RoomListScreenProps) {
  const { t } = useTranslation();
  const [filters, setFilters] = useState(NO_FILTERS);
  const [characterId, setCharacterId] = useState<string | null>(null);
  // The player's pick, else the first character, as the queue form does (room-list D-03).
  const character = characters.find((candidate) => candidate.id === characterId) ?? characters[0] ?? null;
  const entries = useMemo(
    () => filterEntries(entriesOf(list.rooms, character), filters),
    [list, character, filters],
  );
  const players = entries.reduce((sum, entry) => sum + entry.row.members, 0);
  const waiting = list.seq === null;
  return (
    <section aria-labelledby="room-list-heading" className={styles['screen']}>
      <div className={styles['head']}>
        <h2 id="room-list-heading" className={styles['heading']}>
          {t('roomList.heading')}
        </h2>
        <p className={styles['summary']} aria-live="polite">
          {waiting ? t('roomList.waiting') : t('roomList.summary', { rooms: entries.length, players })}
        </p>
      </div>
      <div className={styles['body']}>
        <RoomFilters
          filters={filters}
          onChange={setFilters}
          characters={characters}
          characterId={character?.id ?? null}
          onCharacter={setCharacterId}
        />
        <TableBox
          label={t('roomList.tableLabel')}
          columns={4}
          busy={waiting}
          head={
            <TableRow>
              <TableCell header={COL}>{t('roomList.columns.room')}</TableCell>
              <TableCell header={COL}>{t('roomList.columns.stage')}</TableCell>
              <TableCell header={COL} numeric>
                {t('roomList.columns.party')}
              </TableCell>
              <TableCell header={COL}>{t('roomList.columns.status')}</TableCell>
            </TableRow>
          }
          empty={waiting ? t('roomList.waiting') : <EmptyState />}
        >
          {entries.length === 0 ? null : entries.map((entry) => <RoomRow key={entry.row.id} entry={entry} />)}
        </TableBox>
      </div>
    </section>
  );
}
