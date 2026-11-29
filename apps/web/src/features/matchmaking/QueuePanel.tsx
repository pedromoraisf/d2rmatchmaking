// The queue form (QUE-15, prototype "Partida"): mode, character, difficulty, region and the mode's options, with "Find match"
// off and its reason shown while an entry rule fails. Every control is a native element, so the keyboard reaches all of it.
import { useId, useState, type FormEvent } from 'react';
import './queue.css';
import type { CharacterView, QueueRefusalCode } from '@d2rmm/contracts';
import { useTranslation } from 'react-i18next';
import type { ApiClient } from '../../shared/api-client.ts';
import { classKey, difficultyKey } from '../../shared/labels.ts';
import { formatWait } from './SearchingPanel.tsx';
import {
  firstEntryReason,
  LEVEL_FLOORS,
  type JoinChoice,
  type QueueDifficulty,
} from '../../shared/entry-reason.ts';
import {
  activityKey,
  refusalKey,
  formatKey,
  leftNoticeKey,
  reasonKey,
  regionKey,
  roleKey,
  rulesKey,
  type QueueActivityValue,
  type QueueFormatValue,
  type QueueRegionValue,
  type QueueRoleValue,
  type QueueRulesValue,
} from '../../shared/queue-labels.ts';

type Mode = 'pvp' | 'leveling';

const DIFFICULTIES: readonly QueueDifficulty[] = ['normal', 'nightmare', 'hell'];
/** The prototype's colour codes for the difficulties (`data-d`). */
const DIFFICULTY_CODE: Readonly<Record<QueueDifficulty, string>> = {
  normal: 'n',
  nightmare: 'nm',
  hell: 'h',
};
const REGIONS: readonly QueueRegionValue[] = ['americas', 'europe', 'asia'];
const FORMATS: readonly QueueFormatValue[] = ['duel', '2v2', 'arena'];
const RULES: readonly QueueRulesValue[] = ['gm', 'bm'];
const ACTIVITIES: readonly QueueActivityValue[] = ['baal', 'chaos', 'cows', 'tz', 'heralds'];
const ROLES: readonly QueueRoleValue[] = ['teleporter', 'bo', 'killer', 'leech'];

export function QueuePanel({
  characters,
  client,
  notice,
  onJoined,
}: {
  readonly characters: readonly CharacterView[];
  readonly client: ApiClient;
  /** Why the last ticket left on its own, shown once above the form (QUE-14). */
  readonly notice: 'agent-offline' | 'agent-revoked' | 'site-closed' | null;
  /** Called with the waiting ticket after a join is accepted. */
  /** The id of the ticket the API made. The panel waits for the returned promise: the queue read that follows takes its place. */
  readonly onJoined: (joined: { readonly id: string | null }) => Promise<void>;
}) {
  const { t } = useTranslation();
  const ids = useId();
  const [mode, setMode] = useState<Mode>('pvp');
  const [characterId, setCharacterId] = useState('');
  const [difficulty, setDifficulty] = useState<QueueDifficulty>('normal');
  const [region, setRegion] = useState<QueueRegionValue>('americas');
  const [format, setFormat] = useState<QueueFormatValue>('duel');
  const [rules, setRules] = useState<QueueRulesValue>('gm');
  const [activity, setActivity] = useState<QueueActivityValue>('baal');
  const [role, setRole] = useState<QueueRoleValue>('killer');
  const [minLevel, setMinLevel] = useState(LEVEL_FLOORS.normal);
  const [sending, setSending] = useState(false);
  /** Why the last join was not accepted: the API's refusal code, or 'failed' for any other failure. */
  const [failure, setFailure] = useState<QueueRefusalCode | 'failed' | null>(null);
  /** The seconds a ready-check penalty still holds, with the refusal that says so (RDY-05). */
  const [penaltySeconds, setPenaltySeconds] = useState<number | null>(null);

  // The chosen character, or the first one when the choice is gone (a character list can change under the form).
  const character = characters.find((candidate) => candidate.id === characterId) ?? characters[0];
  const choice: JoinChoice = mode === 'pvp' ? { mode, difficulty } : { mode, difficulty, activity, minLevel };
  const reason = firstEntryReason(character, choice);

  function chooseDifficulty(next: QueueDifficulty) {
    setDifficulty(next);
    setMinLevel(LEVEL_FLOORS[next]);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (reason !== null || character === undefined) {
      return;
    }
    const base = { characterId: character.id, difficulty, region };
    const body =
      mode === 'pvp'
        ? { mode: 'pvp' as const, ...base, format, rules }
        : { mode: 'leveling' as const, ...base, activity, role, minLevel };
    setSending(true);
    const joined = await client.joinQueue(body);
    if (joined.ok) {
      setFailure(null);
      // The form stays "sending" until the ticket has been read: the API's answer is its id only (stream-budget SBG-05), and the
      // panel that replaces this one needs the ticket's view.
      await onJoined(joined.value);
      setSending(false);
      return;
    }
    setSending(false);
    // The API's reason for a refusal, or the generic failure for anything else.
    setFailure(joined.failure === 'refused' && joined.refusal !== undefined ? joined.refusal : 'failed');
    setPenaltySeconds(
      joined.failure === 'refused' && joined.secondsLeft !== undefined ? joined.secondsLeft : null,
    );
  }

  const describedBy = reason === null ? undefined : `${ids}-reason`;

  return (
    <section className="panel pad queue-panel" aria-labelledby={`${ids}-heading`}>
      <h2 id={`${ids}-heading`}>{t('queue.heading')}</h2>
      {notice !== null ? (
        <p role="status" className="note">
          {t(leftNoticeKey(notice))}
        </p>
      ) : null}
      <form className="stack" onSubmit={(event) => void submit(event)} aria-label={t('queue.heading')}>
        <fieldset className="modes">
          <legend className="lbl">{t('queue.modeLegend')}</legend>
          <button type="button" className="mode" aria-pressed={mode === 'pvp'} onClick={() => setMode('pvp')}>
            {t('queue.modePvp')}
          </button>{' '}
          <button
            type="button"
            className="mode"
            aria-pressed={mode === 'leveling'}
            onClick={() => setMode('leveling')}
          >
            {t('queue.modeLeveling')}
          </button>
        </fieldset>

        <label className="row">
          <span className="lbl">{t('queue.character')}</span>
          <select
            value={character?.id ?? ''}
            onChange={(event) => setCharacterId(event.target.value)}
            disabled={characters.length === 0}
          >
            {characters.map((candidate) => (
              <option key={candidate.id} value={candidate.id}>
                {t('queue.characterOption', {
                  name: candidate.name,
                  characterClass: t(classKey(candidate.class)),
                  level: candidate.level,
                })}
              </option>
            ))}
          </select>
        </label>

        <fieldset className="row diffs">
          <legend className="lbl">{t('queue.difficulty')}</legend>
          {DIFFICULTIES.map((value) => {
            const locked = character !== undefined && !character.unlockedDifficulties.includes(value);
            const lockedId = `${ids}-locked-${value}`;
            return (
              <label
                key={value}
                className="diff"
                data-d={DIFFICULTY_CODE[value]}
                data-on={difficulty === value ? 'true' : 'false'}
              >
                <input
                  type="radio"
                  name={`${ids}-difficulty`}
                  value={value}
                  checked={difficulty === value}
                  disabled={locked}
                  aria-describedby={locked ? lockedId : undefined}
                  onChange={() => chooseDifficulty(value)}
                />{' '}
                <span className="n">{t(difficultyKey(value))}</span>
                {locked ? (
                  <span id={lockedId} className="lock">
                    {' '}
                    {t(reasonKey('difficultyLocked'))}
                  </span>
                ) : null}
              </label>
            );
          })}
        </fieldset>

        <fieldset className="row seg">
          <legend className="lbl">{t('queue.region')}</legend>
          {REGIONS.map((value) => (
            <label key={value} className="opt" data-on={region === value ? 'true' : 'false'}>
              <input
                type="radio"
                name={`${ids}-region`}
                value={value}
                checked={region === value}
                onChange={() => setRegion(value)}
              />{' '}
              {t(regionKey(value))}
            </label>
          ))}
        </fieldset>

        {mode === 'pvp' ? (
          <div className="grid2">
            <fieldset className="row seg">
              <legend className="lbl">{t('queue.format')}</legend>
              {FORMATS.map((value) => (
                <label key={value} className="opt" data-on={format === value ? 'true' : 'false'}>
                  <input
                    type="radio"
                    name={`${ids}-format`}
                    value={value}
                    checked={format === value}
                    onChange={() => setFormat(value)}
                  />{' '}
                  {t(formatKey(value))}
                </label>
              ))}
            </fieldset>
            <fieldset className="row seg">
              <legend className="lbl">{t('queue.rules')}</legend>
              {RULES.map((value) => (
                <label key={value} className="opt" data-on={rules === value ? 'true' : 'false'}>
                  <input
                    type="radio"
                    name={`${ids}-rules`}
                    value={value}
                    checked={rules === value}
                    onChange={() => setRules(value)}
                  />{' '}
                  {t(rulesKey(value))}
                </label>
              ))}
            </fieldset>
          </div>
        ) : (
          <div className="stack">
            <label className="row">
              <span className="lbl">{t('queue.activity')}</span>
              <select
                value={activity}
                onChange={(event) => setActivity(event.target.value as QueueActivityValue)}
              >
                {ACTIVITIES.map((value) => (
                  <option key={value} value={value}>
                    {t(activityKey(value))}
                  </option>
                ))}
              </select>
            </label>
            <div className="grid2">
              <fieldset className="row seg">
                <legend className="lbl">{t('queue.role')}</legend>
                {ROLES.map((value) => (
                  <label key={value} className="opt" data-on={role === value ? 'true' : 'false'}>
                    <input
                      type="radio"
                      name={`${ids}-role`}
                      value={value}
                      checked={role === value}
                      onChange={() => setRole(value)}
                    />{' '}
                    {t(roleKey(value))}
                  </label>
                ))}
              </fieldset>
              <label className="row">
                <span className="lbl">{t('queue.minLevel')}</span>
                <span className="range">
                  <input
                    type="range"
                    min={1}
                    max={99}
                    value={minLevel}
                    onChange={(event) => setMinLevel(Number(event.target.value))}
                  />
                  <output className="num">{minLevel}</output>
                </span>
              </label>
            </div>
          </div>
        )}

        <div className="cta">
          <button
            type="submit"
            className="btn-blood"
            disabled={reason !== null || sending}
            aria-describedby={describedBy}
          >
            {t('queue.findMatch')}
          </button>
          {reason !== null ? (
            <p id={`${ids}-reason`} className="note">
              {t(reasonKey(reason))}
            </p>
          ) : null}
        </div>
        {failure !== null ? (
          <p role="alert" className="note">
            {failure === 'ready-check-penalty' && penaltySeconds !== null
              ? t('queue.penalty', { time: formatWait(penaltySeconds) })
              : t(failure === 'failed' ? 'queue.joinFailed' : refusalKey(failure))}
          </p>
        ) : null}
      </form>
    </section>
  );
}
