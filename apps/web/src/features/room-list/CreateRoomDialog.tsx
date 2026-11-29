// The form that opens a room from the list (OPW-01, OPW-02): the activity, the difficulty and up to three predefined tags. The
// character's ladder, core and era are shown read-only because the room takes them from the character (OPR-01). "Create" is off,
// with its reason shown, while the character, the agent or the account cannot open a room (OPR-03, OPR-04); a refusal keeps the
// form open with its reason. Every control is native, so the keyboard reaches all of it (OPW-06).
import { useId, useState } from 'react';
import { Button, Dialog } from '@d2rmm/design-system';
import {
  MAX_ROOM_TAGS,
  ROOM_ACTIVITIES,
  ROOM_TAGS,
  type CharacterView,
  type RoomActivity,
  type RoomTag,
  type RoomView,
} from '@d2rmm/contracts';
import { useTranslation } from 'react-i18next';
import type { ApiClient } from '../../shared/api-client.ts';
import { classKey, difficultyKey, eraKey, ladderKey, modeKey } from '../../shared/labels.ts';
import { tracedAction } from '../../shared/telemetry.ts';
import styles from './CreateRoomDialog.module.css';
import { refusalKeys } from './room-refusal.ts';

const GHOST = 'ghost' as const;
type Difficulty = CharacterView['unlockedDifficulties'][number];
const DIFFICULTY_ORDER: readonly Difficulty[] = ['normal', 'nightmare', 'hell'];

/** Why "Create" is off before any request, in the order the API applies its checks (OPR-03, OPR-04), or null. */
export type CreateBlock = 'noCharacter' | 'undeclared' | 'agentOffline' | 'inRoom';

export function createBlock(input: {
  readonly character: CharacterView | null;
  readonly agentOnline: boolean;
  readonly inRoom: boolean;
}): CreateBlock | null {
  const { character, agentOnline, inRoom } = input;
  if (character === null) {
    return 'noCharacter';
  }
  if (character.ladder === null || character.era === null) {
    return 'undeclared';
  }
  if (!agentOnline) {
    return 'agentOffline';
  }
  return inRoom ? 'inRoom' : null;
}

export interface CreateRoomDialogProps {
  readonly open: boolean;
  /** The player closed the form (Escape or "Cancel"); nothing was created. */
  readonly onClose: () => void;
  /** The list's active character: the one the room is opened with. */
  readonly character: CharacterView | null;
  readonly agentOnline: boolean;
  /** The account is already a member of an open room. */
  readonly inRoom: boolean;
  readonly client: ApiClient;
  /** Called with the new room after the API accepted it. */
  readonly onCreated: (room: RoomView) => void;
}

export function CreateRoomDialog(props: CreateRoomDialogProps) {
  const { open, onClose, character, agentOnline, inRoom, client, onCreated } = props;
  const { t } = useTranslation();
  const ids = useId();
  const [activity, setActivity] = useState<RoomActivity | null>(null);
  const [difficulty, setDifficulty] = useState<Difficulty | null>(null);
  const [tags, setTags] = useState<readonly RoomTag[]>([]);
  const [sending, setSending] = useState(false);
  const [problems, setProblems] = useState<readonly string[]>([]);

  const block = createBlock({ character, agentOnline, inRoom });
  const unlocked = DIFFICULTY_ORDER.filter(
    (value) => character?.unlockedDifficulties.includes(value) === true,
  );
  const ready = block === null && character !== null && activity !== null && difficulty !== null;
  const reasonId = `${ids}-reason`;

  function toggleTag(tag: RoomTag) {
    setTags((current) =>
      current.includes(tag) ? current.filter((candidate) => candidate !== tag) : [...current, tag],
    );
    setProblems([]);
  }

  async function submit() {
    if (!ready) {
      return;
    }
    setSending(true);
    const created = await tracedAction('site.create-room', () =>
      client.createRoom({ activity, difficulty, tags: [...tags], characterId: character.id }),
    );
    setSending(false);
    if (created.ok) {
      setProblems([]);
      onCreated(created.value);
      return;
    }
    setProblems(
      created.failure === 'refused' && created.roomRefusal !== undefined
        ? refusalKeys(created.roomRefusal)
        : ['roomEntry.failed'],
    );
  }

  const activityGroup = (
    <fieldset className={styles['group']}>
      <legend className={styles['legend']}>{t('roomEntry.create.activity')}</legend>
      <div className={styles['options']}>
        {ROOM_ACTIVITIES.map((value) => (
          <label key={value} className={styles['option']} data-on={activity === value ? 'true' : 'false'}>
            <input
              type="radio"
              name={`${ids}-activity`}
              value={value}
              checked={activity === value}
              onChange={() => {
                setActivity(value);
                setProblems([]);
              }}
            />{' '}
            {t(`roomList.activities.${value}`)}
          </label>
        ))}
      </div>
    </fieldset>
  );
  const difficultyGroup = (
    <fieldset className={styles['group']}>
      <legend className={styles['legend']}>{t('roomEntry.create.difficulty')}</legend>
      <div className={styles['options']}>
        {unlocked.map((value) => (
          <label key={value} className={styles['option']} data-on={difficulty === value ? 'true' : 'false'}>
            <input
              type="radio"
              name={`${ids}-difficulty`}
              value={value}
              checked={difficulty === value}
              onChange={() => {
                setDifficulty(value);
                setProblems([]);
              }}
            />{' '}
            {t(difficultyKey(value))}
          </label>
        ))}
      </div>
    </fieldset>
  );
  const tagGroup = (
    <fieldset className={styles['group']}>
      <legend className={styles['legend']}>{t('roomEntry.create.tags', { max: MAX_ROOM_TAGS })}</legend>
      <div className={styles['options']}>
        {ROOM_TAGS.map((tag) => {
          const chosen = tags.includes(tag);
          return (
            <label key={tag} className={styles['option']} data-on={chosen ? 'true' : 'false'}>
              <input
                type="checkbox"
                value={tag}
                checked={chosen}
                disabled={!chosen && tags.length >= MAX_ROOM_TAGS}
                onChange={() => toggleTag(tag)}
              />{' '}
              {t(`roomEntry.tags.${tag}`)}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
  const characterLine =
    character === null || character.ladder === null || character.era === null ? null : (
      <p className={styles['fixed']}>
        <span className={styles['legend']}>{t('roomEntry.create.character')}</span>{' '}
        {t('roomEntry.create.characterFacts', {
          name: character.name,
          characterClass: t(classKey(character.class)),
          ladder: t(ladderKey(character.ladder)),
          core: t(modeKey(character.hardcore)),
          era: t(eraKey(character.era)),
        })}
      </p>
    );

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('roomEntry.create.title')}
      footer={
        <>
          <Button variant={GHOST} onClick={onClose}>
            {t('roomEntry.create.cancel')}
          </Button>
          <Button
            disabled={!ready || sending}
            loading={sending}
            aria-describedby={block === null ? undefined : reasonId}
            onClick={() => void submit()}
          >
            {t('roomEntry.create.submit')}
          </Button>
        </>
      }
    >
      <div className={styles['stack']}>
        {characterLine}
        {activityGroup}
        {difficultyGroup}
        {tagGroup}
        {block === null ? null : (
          <p id={reasonId} className={styles['note']}>
            {t(`roomEntry.create.reasons.${block}`)}
          </p>
        )}
        {problems.length === 0 ? null : (
          <div role="alert" className={styles['note']}>
            {problems.map((key) => (
              <p key={key} className={styles['problem']}>
                {t(key)}
              </p>
            ))}
          </div>
        )}
      </div>
    </Dialog>
  );
}
