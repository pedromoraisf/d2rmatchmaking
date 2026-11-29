// The short step of a quick match (QMT-02, QMT-03): a dialog that asks only what the list's filters do not say. The values the
// filters gave are shown read-only; "Search" waits for every answer and for the entry rules, and a refusal keeps the step open
// with its reason. Every control is a native element, so the keyboard reaches all of it (QMT-09).
import { useId, useState } from 'react';
import { Button, Dialog } from '@d2rmm/design-system';
import type { CharacterView, QueueRefusalCode } from '@d2rmm/contracts';
import { useTranslation } from 'react-i18next';
import type { ApiClient } from '../../shared/api-client.ts';
import { LEVEL_FLOORS, type QueueDifficulty } from '../../shared/entry-reason.ts';
import { classKey, difficultyKey } from '../../shared/labels.ts';
import { tracedAction } from '../../shared/telemetry.ts';
import {
  activityKey,
  formatKey,
  reasonKey,
  refusalKey,
  roleKey,
  rulesKey,
  type QueueActivityValue,
  type QueueFormatValue,
  type QueueRegionValue,
  type QueueRoleValue,
  type QueueRulesValue,
} from '../../shared/queue-labels.ts';
import styles from './QuickMatchDialog.module.css';
import {
  planQuickMatch,
  type QuickMatchActivity,
  type QuickMatchAnswers,
  type QuickMatchFilters,
} from './quick-match-request.ts';
import { formatWait } from './format-wait.ts';

const GHOST = 'ghost' as const;
const DIFFICULTIES: readonly QueueDifficulty[] = ['normal', 'nightmare', 'hell'];
const FORMATS: readonly QueueFormatValue[] = ['duel', '2v2', 'arena'];
const RULES: readonly QueueRulesValue[] = ['gm', 'bm'];
const ROLES: readonly QueueRoleValue[] = ['teleporter', 'bo', 'killer', 'leech'];
const ACTIVITIES: readonly QuickMatchActivity[] = ['pvp', 'baal', 'chaos', 'cows', 'tz', 'heralds'];

export interface QuickMatchDialogProps {
  readonly open: boolean;
  /** The player closed the step (Escape or "Cancel"); nothing was queued. */
  readonly onClose: () => void;
  readonly filters: QuickMatchFilters;
  readonly character: CharacterView | undefined;
  /** The player's own region, the one the list shows (★1). */
  readonly region: QueueRegionValue;
  readonly client: ApiClient;
  /**
   * Called with the id of the ticket the queue made. The API's answer is the id only (stream-budget SBG-05), so the page reads the
   * ticket itself; the step stays busy until the returned promise settles, and the banner that takes its place needs that view.
   */
  readonly onJoined: (joined: { readonly id: string | null }) => Promise<void>;
}

function withoutMinLevel(answers: QuickMatchAnswers): QuickMatchAnswers {
  return Object.fromEntries(Object.entries(answers).filter(([field]) => field !== 'minLevel'));
}

const activityLabel = (activity: QuickMatchActivity): string =>
  activity === 'pvp' ? 'quickMatch.pvp' : activityKey(activity as QueueActivityValue);

export function QuickMatchDialog(props: QuickMatchDialogProps) {
  const { open, onClose, filters, character, region, client, onJoined } = props;
  const { t } = useTranslation();
  const ids = useId();
  const [answers, setAnswers] = useState<QuickMatchAnswers>({});
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<QueueRefusalCode | 'failed' | null>(null);
  const [penaltySeconds, setPenaltySeconds] = useState<number | null>(null);

  const plan = planQuickMatch({ filters, answers, character, region });
  const asked = (field: (typeof plan.ask)[number]) => plan.ask.includes(field);
  const floor = plan.difficulty === null ? null : LEVEL_FLOORS[plan.difficulty];
  const typedLevel = answers.minLevel ?? floor ?? '';
  const minLevel = typeof typedLevel === 'number' && Number.isNaN(typedLevel) ? '' : typedLevel;
  const canSearch = plan.request !== null && !sending;

  function answer(change: QuickMatchAnswers) {
    setAnswers((current) => ({ ...current, ...change }));
    setFailure(null);
  }

  // A new difficulty has a new floor: the minimum level goes back to its default (★3).
  function answerDifficulty(difficulty: QueueDifficulty) {
    setAnswers((current) => ({ ...withoutMinLevel(current), difficulty }));
    setFailure(null);
  }

  async function submit() {
    if (plan.request === null) {
      return;
    }
    setSending(true);
    const { request } = plan;
    const joined = await tracedAction('site.quick-match.search', () => client.joinQueue(request));
    if (joined.ok) {
      setFailure(null);
      await onJoined(joined.value);
      setSending(false);
      return;
    }
    setSending(false);
    setFailure(joined.failure === 'refused' && joined.refusal !== undefined ? joined.refusal : 'failed');
    setPenaltySeconds(
      joined.failure === 'refused' && joined.secondsLeft !== undefined ? joined.secondsLeft : null,
    );
  }

  const reasonId = `${ids}-reason`;
  const radios = <V extends string>(
    name: string,
    legend: string,
    values: readonly V[],
    label: (value: V) => string,
    chosen: V | undefined,
    choose: (value: V) => void,
  ) => (
    <fieldset className={styles['group']}>
      <legend className={styles['legend']}>{legend}</legend>
      <div className={styles['options']}>
        {values.map((value) => (
          <label key={value} className={styles['option']} data-on={chosen === value ? 'true' : 'false'}>
            <input
              type="radio"
              name={`${ids}-${name}`}
              value={value}
              checked={chosen === value}
              onChange={() => choose(value)}
            />{' '}
            {t(label(value))}
          </label>
        ))}
      </div>
    </fieldset>
  );

  const difficultyGroup = asked('difficulty') ? (
    <fieldset className={styles['group']}>
      <legend className={styles['legend']}>{t('queue.difficulty')}</legend>
      <div className={styles['options']}>
        {DIFFICULTIES.map((value) => {
          const locked = character !== undefined && !character.unlockedDifficulties.includes(value);
          return (
            <label
              key={value}
              className={styles['option']}
              data-on={answers.difficulty === value ? 'true' : 'false'}
            >
              <input
                type="radio"
                name={`${ids}-difficulty`}
                value={value}
                checked={answers.difficulty === value}
                disabled={locked}
                onChange={() => answerDifficulty(value)}
              />{' '}
              <span className={styles['optionText']}>
                <span>{t(difficultyKey(value))}</span>
                {locked ? <span className={styles['lock']}>{t(reasonKey('difficultyLocked'))}</span> : null}
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  ) : null;
  const activityGroup = asked('activity')
    ? radios('activity', t('queue.activity'), ACTIVITIES, activityLabel, answers.activity, (activity) =>
        answer({ activity }),
      )
    : null;
  const formatGroup = asked('format')
    ? radios('format', t('queue.format'), FORMATS, formatKey, answers.format, (format) => answer({ format }))
    : null;
  const rulesGroup = asked('rules')
    ? radios('rules', t('queue.rules'), RULES, rulesKey, answers.rules, (rules) => answer({ rules }))
    : null;
  const roleGroup = asked('role')
    ? radios('role', t('queue.role'), ROLES, roleKey, answers.role, (role) => answer({ role }))
    : null;
  const levelField =
    asked('minLevel') && floor !== null ? (
      <label className={styles['group']}>
        <span className={styles['legend']}>{t('queue.minLevel')}</span>
        <input
          type="number"
          inputMode="numeric"
          min={floor}
          max={99}
          step={1}
          value={minLevel}
          className={styles['number']}
          aria-describedby={`${ids}-floor`}
          onChange={(event) => {
            const typed = event.target.value;
            answer({ minLevel: typed === '' ? Number.NaN : Number(typed) });
          }}
        />
        <span id={`${ids}-floor`} className={styles['hint']}>
          {t('quickMatch.minLevelHint', { floor, max: 99 })}
        </span>
      </label>
    ) : null;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('quickMatch.title')}
      footer={
        <>
          <Button variant={GHOST} onClick={onClose}>
            {t('quickMatch.cancel')}
          </Button>
          <Button
            disabled={!canSearch}
            loading={sending}
            aria-describedby={plan.reason === null ? undefined : reasonId}
            onClick={() => void submit()}
          >
            {t('quickMatch.search')}
          </Button>
        </>
      }
    >
      <div className={styles['stack']}>
        {character === undefined ? null : (
          <p className={styles['fixed']}>
            <span className={styles['legend']}>{t('quickMatch.character')}</span>{' '}
            {t('queue.characterOption', {
              name: character.name,
              characterClass: t(classKey(character.class)),
              level: character.level,
            })}
          </p>
        )}
        {filters.activity === null ? null : (
          <p className={styles['fixed']}>
            <span className={styles['legend']}>{t('queue.activity')}</span>{' '}
            {t(activityLabel(filters.activity))}
          </p>
        )}
        {filters.difficulty === null ? null : (
          <p className={styles['fixed']}>
            <span className={styles['legend']}>{t('queue.difficulty')}</span>{' '}
            {t(difficultyKey(filters.difficulty))}
          </p>
        )}

        {activityGroup}
        {difficultyGroup}
        {formatGroup}
        {rulesGroup}
        {roleGroup}
        {levelField}

        {plan.reason !== null ? (
          <p id={reasonId} className={styles['note']}>
            {t(reasonKey(plan.reason))}
          </p>
        ) : null}
        {failure !== null ? (
          <p role="alert" className={styles['note']}>
            {failure === 'ready-check-penalty' && penaltySeconds !== null
              ? t('queue.penalty', { time: formatWait(penaltySeconds) })
              : t(failure === 'failed' ? 'queue.joinFailed' : refusalKey(failure))}
          </p>
        ) : null}
      </div>
    </Dialog>
  );
}
