// The runs of the room, oldest first (RSC-15, RSC-16, RSC-17): run number, game name and how long the run lasted. The
// current run, when there is one, is marked "now" with the time it has run; a run whose time is not known shows an empty
// cell, never a made-up figure.
import { TableBox, TableCell, TableRow } from '@d2rmm/design-system';
import { useTranslation } from 'react-i18next';
import { formatClock, runDuration } from './room-logic.ts';
import type { RoomRunShown } from './room-shown.ts';

const COL = 'col' as const;
const ROW = 'row' as const;

export interface RunHistoryProps {
  runs: readonly RoomRunShown[];
  /** The run in progress, or null in an ended room. */
  current: number | null;
  /** Seconds the current run has gone (from `runClock`), when its opening time is known. */
  currentSeconds?: number | null;
  /** The table's name; defaults to "Run history". */
  label?: string;
}

export function RunHistory({ runs, current, currentSeconds = null, label }: RunHistoryProps) {
  const { t } = useTranslation();
  return (
    <TableBox
      label={label ?? t('room.inGame.runsLabel')}
      columns={3}
      empty={t('room.history.empty')}
      head={
        <TableRow>
          <TableCell header={COL}>{t('room.history.run')}</TableCell>
          <TableCell header={COL}>{t('room.history.gameName')}</TableCell>
          <TableCell header={COL} numeric>
            {t('room.history.time')}
          </TableCell>
        </TableRow>
      }
    >
      {runs.map((run, index) => {
        const isCurrent = run.run === current;
        const next = runs[index + 1];
        const seconds = isCurrent ? currentSeconds : runDuration(run.openedAt, next?.openedAt);
        return (
          <TableRow key={run.run} current={isCurrent}>
            <TableCell header={ROW}>{t('room.run', { run: run.run })}</TableCell>
            <TableCell>{run.gameName}</TableCell>
            <TableCell numeric>
              {isCurrent
                ? `${t('room.inGame.now')}${seconds === null ? '' : ` · ${formatClock(seconds)}`}`
                : null}
              {!isCurrent && seconds !== null
                ? t('room.inGame.duration', { time: formatClock(seconds) })
                : null}
            </TableCell>
          </TableRow>
        );
      })}
    </TableBox>
  );
}
