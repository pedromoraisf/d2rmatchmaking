// The filters of the room list (RLU-03) and the character the fit is read for (RLU-04): one control per filter, all of them
// native selects and switches, so every one is reachable and operable by keyboard (RLU-08).
import type { CharacterView } from '@d2rmm/contracts';
import { ROOM_ACTIVITIES } from '@d2rmm/contracts';
import { Button, Select, Switch } from '@d2rmm/design-system';
import { useTranslation } from 'react-i18next';
import { classKey, difficultyKey } from '../../shared/labels.ts';
import { NO_FILTERS, type RoomFilters as Filters } from './room-list-state.ts';
import styles from './RoomFilters.module.css';

export interface RoomFiltersProps {
  filters: Filters;
  onChange: (next: Filters) => void;
  characters: readonly CharacterView[];
  characterId: string | null;
  onCharacter: (id: string) => void;
}

const K_ORIGIN = 'origin' as const;
const K_ACTIVITY = 'activity' as const;
const K_DIFFICULTY = 'difficulty' as const;
const K_LADDER = 'ladder' as const;
const K_CORE = 'core' as const;
const K_FREESLOT = 'freeSlot' as const;
const K_JOINABLE = 'joinable' as const;
const GHOST = 'ghost' as const;
const ALL = 'all' as const;
const PLATFORM = 'platform' as const;
const LADDER = 'ladder' as const;
const NON_LADDER = 'non-ladder' as const;
const SOFTCORE = 'softcore' as const;
const HARDCORE = 'hardcore' as const;
const DIFFICULTIES = ['normal', 'nightmare', 'hell'] as const;

export function RoomFilters({ filters, onChange, characters, characterId, onCharacter }: RoomFiltersProps) {
  const { t } = useTranslation();
  const set = <K extends keyof Filters>(key: K, value: Filters[K]) => {
    onChange({ ...filters, [key]: value });
  };
  return (
    <section aria-label={t('roomList.filters.label')} className={styles['filters']}>
      <div className={styles['row']}>
        {characters.length === 0 ? (
          <p className={styles['hint']}>{t('roomList.filters.noCharacter')}</p>
        ) : (
          <Select
            label={t('roomList.filters.character')}
            value={characterId ?? ''}
            onChange={(event) => {
              onCharacter(event.target.value);
            }}
          >
            {characters.map((character) => (
              <option key={character.id} value={character.id}>
                {t('roomList.filters.characterOption', {
                  name: character.name,
                  characterClass: t(classKey(character.class)),
                  level: character.level,
                })}
              </option>
            ))}
          </Select>
        )}
        <Select
          label={t('roomList.filters.origin')}
          value={filters.origin}
          onChange={(event) => {
            set(K_ORIGIN, event.target.value as Filters['origin']);
          }}
        >
          <option value={ALL}>{t('roomList.filters.originAll')}</option>
          <option value={PLATFORM}>{t('roomList.origin.platform')}</option>
        </Select>
        <Select
          label={t('roomList.filters.activity')}
          value={filters.activity}
          onChange={(event) => {
            set(K_ACTIVITY, event.target.value as Filters['activity']);
          }}
        >
          <option value={ALL}>{t('roomList.filters.activityAll')}</option>
          {ROOM_ACTIVITIES.map((activity) => (
            <option key={activity} value={activity}>
              {t(`roomList.activities.${activity}`)}
            </option>
          ))}
        </Select>
        <Select
          label={t('roomList.filters.difficulty')}
          value={filters.difficulty}
          onChange={(event) => {
            set(K_DIFFICULTY, event.target.value as Filters['difficulty']);
          }}
        >
          <option value={ALL}>{t('roomList.filters.difficultyAll')}</option>
          {DIFFICULTIES.map((difficulty) => (
            <option key={difficulty} value={difficulty}>
              {t(difficultyKey(difficulty))}
            </option>
          ))}
        </Select>
        <Select
          label={t('roomList.filters.ladder')}
          value={filters.ladder}
          onChange={(event) => {
            set(K_LADDER, event.target.value as Filters['ladder']);
          }}
        >
          <option value={ALL}>{t('roomList.filters.ladderAll')}</option>
          <option value={LADDER}>{t('characters.ladders.ladder')}</option>
          <option value={NON_LADDER}>{t('characters.ladders.nonLadder')}</option>
        </Select>
        <Select
          label={t('roomList.filters.core')}
          value={filters.core}
          onChange={(event) => {
            set(K_CORE, event.target.value as Filters['core']);
          }}
        >
          <option value={ALL}>{t('roomList.filters.coreAll')}</option>
          <option value={SOFTCORE}>{t('characters.modes.softcore')}</option>
          <option value={HARDCORE}>{t('characters.modes.hardcore')}</option>
        </Select>
      </div>
      <div className={styles['switches']}>
        <Switch
          checked={filters.freeSlot}
          onCheckedChange={(checked) => {
            set(K_FREESLOT, checked);
          }}
        >
          {t('roomList.filters.freeSlot')}
        </Switch>
        <Switch
          checked={filters.joinable}
          onCheckedChange={(checked) => {
            set(K_JOINABLE, checked);
          }}
        >
          {t('roomList.filters.joinable')}
        </Switch>
        <Button
          variant={GHOST}
          onClick={() => {
            onChange(NO_FILTERS);
          }}
        >
          {t('roomList.filters.clear')}
        </Button>
      </div>
    </section>
  );
}
