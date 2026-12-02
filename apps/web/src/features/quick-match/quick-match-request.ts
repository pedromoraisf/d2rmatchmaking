// What a quick match asks and sends (QMT-01, QMT-02): the list's filters say the activity and the difficulty when they are
// set, the short step asks for the rest, and the answers become the body of `POST /v1/queue/tickets`. Pure: the site shows the
// reason before a request (QMT-01), the API stays the authority (QUE-03 … QUE-06).
import type { CharacterView, JoinQueueRequest } from '@d2rmm/contracts';
import {
  firstEntryReason,
  LEVEL_FLOORS,
  type EntryReason,
  type JoinChoice,
  type QueueDifficulty,
} from '../../shared/entry-reason.ts';
import type {
  QueueActivityValue,
  QueueFormatValue,
  QueueRegionValue,
  QueueRoleValue,
  QueueRulesValue,
} from '../../shared/queue-labels.ts';

/** The list's activity filter as quick match reads it: PvP, one leveling activity, or open (null). */
export type QuickMatchActivity = 'pvp' | QueueActivityValue;

/** What the list's filters already say. A null filter is open: the short step asks for it (★2, never guessed). */
export interface QuickMatchFilters {
  readonly activity: QuickMatchActivity | null;
  readonly difficulty: QueueDifficulty | null;
}

/** What the player answered in the short step. A filter that is set wins over its answer: it is shown read-only. */
export interface QuickMatchAnswers {
  readonly activity?: QuickMatchActivity;
  readonly difficulty?: QueueDifficulty;
  readonly format?: QueueFormatValue;
  readonly rules?: QueueRulesValue;
  readonly role?: QueueRoleValue;
  readonly minLevel?: number;
}

export type QuickMatchField = 'activity' | 'difficulty' | 'format' | 'rules' | 'role' | 'minLevel';

export interface QuickMatchPlan {
  /** The activity once the filter or the answer gives it. */
  readonly activity: QuickMatchActivity | null;
  readonly difficulty: QueueDifficulty | null;
  /** The questions the step shows, in order: what the filters leave open, then the mode's own. */
  readonly ask: readonly QuickMatchField[];
  /** The asked questions still without an answer ("Search" waits for them). */
  readonly missing: readonly QuickMatchField[];
  /** The first entry rule that fails, or null; it is only the character's own rules until the choice is complete. */
  readonly reason: EntryReason | null;
  /** The body to send, or null while a question is missing or an entry rule fails. */
  readonly request: JoinQueueRequest | null;
}

/** The minimum level a leveling ticket starts with: the lowest the API accepts for the difficulty (★3, QUE-03). */
export function defaultMinLevel(difficulty: QueueDifficulty): number {
  return LEVEL_FLOORS[difficulty];
}

/**
 * The reasons that hold before any question: the character is not read, or has not declared ladder and era (QUE-03). They
 * disable the button itself, so the step never opens for a player who cannot queue.
 */
export function characterGate(character: CharacterView | undefined): EntryReason | null {
  if (character === undefined) {
    return 'noCharacter';
  }
  return character.ladder === null || character.era === null ? 'undeclared' : null;
}

export function planQuickMatch(input: {
  readonly filters: QuickMatchFilters;
  readonly answers: QuickMatchAnswers;
  readonly character: CharacterView | undefined;
  /** The player's own region, the one the list shows (★1). */
  readonly region: QueueRegionValue;
}): QuickMatchPlan {
  const { filters, answers, character, region } = input;
  const activity = filters.activity ?? answers.activity ?? null;
  const difficulty = filters.difficulty ?? answers.difficulty ?? null;

  const ask: QuickMatchField[] = [];
  if (filters.activity === null) {
    ask.push('activity');
  }
  if (filters.difficulty === null) {
    ask.push('difficulty');
  }
  if (activity === 'pvp') {
    ask.push('format', 'rules');
  } else if (activity !== null) {
    ask.push('role', 'minLevel');
  }

  const minLevel = answers.minLevel ?? (difficulty === null ? null : defaultMinLevel(difficulty));
  const missing = ask.filter((field) => {
    switch (field) {
      case 'activity':
        return activity === null;
      case 'difficulty':
        return difficulty === null;
      case 'format':
        return answers.format === undefined;
      case 'rules':
        return answers.rules === undefined;
      case 'role':
        return answers.role === undefined;
      case 'minLevel':
        return minLevel === null;
    }
  });

  const gate = characterGate(character);
  const plan = (reason: EntryReason | null, request: JoinQueueRequest | null): QuickMatchPlan => ({
    activity,
    difficulty,
    ask,
    missing,
    reason,
    request,
  });
  if (gate !== null || activity === null || difficulty === null) {
    return plan(gate, null);
  }
  const choice: JoinChoice =
    activity === 'pvp'
      ? { mode: 'pvp', difficulty }
      : { mode: 'leveling', difficulty, activity, minLevel: minLevel ?? defaultMinLevel(difficulty) };
  // A level that is not a whole number is under every floor as far as the API is concerned (QUE-03).
  const reason =
    choice.mode === 'leveling' && !Number.isInteger(choice.minLevel)
      ? 'minimumBelowFloor'
      : firstEntryReason(character, choice);
  if (reason !== null || missing.length > 0 || character === undefined) {
    return plan(reason, null);
  }
  const base = { characterId: character.id, difficulty, region };
  if (choice.mode === 'pvp') {
    const { format, rules } = answers;
    return plan(
      null,
      format === undefined || rules === undefined ? null : { mode: 'pvp', ...base, format, rules },
    );
  }
  const { role } = answers;
  return plan(
    null,
    role === undefined
      ? null
      : { mode: 'leveling', ...base, activity: choice.activity, role, minLevel: choice.minLevel },
  );
}
