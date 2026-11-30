// The room list screen (RLU-01…RLU-08): the main screen of a signed-in player. It holds the filters and the character the fit
// is read for; the rooms come from the stream through `list` and are never read here.
import { useMemo, useState } from 'react';
import type { CharacterView, RoomView } from '@d2rmm/contracts';
import { Button, TableBox, TableCell, TableRow } from '@d2rmm/design-system';
import { useTranslation } from 'react-i18next';
import type { ApiClient } from '../../shared/api-client.ts';
import { CreateRoomDialog } from './CreateRoomDialog.tsx';
import { EmptyState } from './EmptyState.tsx';
import { RoomFilters } from './RoomFilters.tsx';
import { RoomRow } from './RoomRow.tsx';
import { entriesOf, filterEntries, NO_FILTERS, type RoomListState } from './room-list-state.ts';
import styles from './RoomListScreen.module.css';

const COL = 'col' as const;

/** What creating and joining a room need (OPW-01, OPW-03). Without it the list only shows rooms, as before `open-rooms-screen`. */
export interface RoomEntryProps {
  client: ApiClient;
  /** The player's paired agent is online (OPR-03). */
  agentOnline: boolean;
  /** The account is a member of an open room (OPR-04). */
  inRoom: boolean;
  /** A room was created or joined: the page reads the site again and shows the room screen. */
  onEntered: (room: RoomView) => void;
}

export interface RoomListScreenProps {
  list: RoomListState;
  characters: readonly CharacterView[];
  entry?: RoomEntryProps;
}

export function RoomListScreen({ list, characters, entry }: RoomListScreenProps) {
  const { t } = useTranslation();
  const [filters, setFilters] = useState(NO_FILTERS);
  const [characterId, setCharacterId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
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
        {entry === undefined || entries.length === 0 ? null : (
          <div className={styles['actions']}>
            <Button onClick={() => setCreating(true)}>{t('roomList.empty.create')}</Button>
          </div>
        )}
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
          columns={entry === undefined ? 4 : 5}
          busy={waiting}
          head={
            <TableRow>
              <TableCell header={COL}>{t('roomList.columns.room')}</TableCell>
              <TableCell header={COL}>{t('roomList.columns.stage')}</TableCell>
              <TableCell header={COL} numeric>
                {t('roomList.columns.party')}
              </TableCell>
              <TableCell header={COL}>{t('roomList.columns.status')}</TableCell>
              {entry === undefined ? null : <TableCell header={COL}>{t('roomList.columns.join')}</TableCell>}
            </TableRow>
          }
          empty={
            waiting ? (
              t('roomList.waiting')
            ) : (
              <EmptyState {...(entry === undefined ? {} : { onCreate: () => setCreating(true) })} />
            )
          }
        >
          {entries.length === 0
            ? null
            : entries.map((item) => (
                <RoomRow
                  key={item.row.id}
                  entry={item}
                  {...(entry === undefined
                    ? {}
                    : {
                        join: {
                          character,
                          agentOnline: entry.agentOnline,
                          inRoom: entry.inRoom,
                          client: entry.client,
                          onJoined: entry.onEntered,
                        },
                      })}
                />
              ))}
        </TableBox>
      </div>
      {entry === undefined ? null : (
        <CreateRoomDialog
          open={creating}
          onClose={() => setCreating(false)}
          character={character}
          agentOnline={entry.agentOnline}
          inRoom={entry.inRoom}
          client={entry.client}
          onCreated={(room) => {
            setCreating(false);
            entry.onEntered(room);
          }}
        />
      )}
    </section>
  );
}
