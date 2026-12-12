import type { LiHTMLAttributes } from 'react';
import { cx } from '../internal/cx.ts';
import { StatusDot, type Status } from '../status-dot/StatusDot.tsx';
import { Tag, type TagTone } from '../tag/Tag.tsx';
import styles from './PartyTile.module.css';

export type PartyPresence = 'waiting' | 'in-game' | 'elsewhere' | 'game-closed';

export interface PartyTileProps extends Omit<LiHTMLAttributes<HTMLLIElement>, 'children'> {
  /** The class mark: two letters of text, never an image (already translated or abbreviated by the screen). */
  code?: string | undefined;
  /** The class name; with `levelText` it is the tile's title. When both are missing the tile shows `unknownLabel`. */
  name?: string | undefined;
  /** The level, already worded ("Level 88"). */
  levelText?: string | undefined;
  /** Shown instead of the class and level when the character is not known. */
  unknownLabel: string;
  /** The host mark text; the tile shows the mark only when it is given. */
  hostLabel?: string | undefined;
  /** The "you" mark text; shown only when given. */
  youLabel?: string | undefined;
  presence: PartyPresence;
  /** The words for the presence ("In game"): a presence is never told by colour alone. */
  presenceLabel: string;
}

const HOST_TONE: TagTone = 'accent';

const STATUS: Record<PartyPresence, Status> = {
  waiting: 'attention',
  'in-game': 'online',
  elsewhere: 'offline',
  'game-closed': 'offline',
};

/**
 * One member of a party: a class mark, the class and level, the host and you marks, and the presence that the member's
 * own agent confirmed. It is a list item (put it in a `ul`) and has no control: presence is never set by hand.
 */
export function PartyTile({
  code,
  name,
  levelText,
  unknownLabel,
  hostLabel,
  youLabel,
  presence,
  presenceLabel,
  className,
  ...rest
}: PartyTileProps) {
  const known = name !== undefined && levelText !== undefined;
  return (
    <li {...rest} className={cx(styles['tile'], styles[presence], className)} data-presence={presence}>
      <span className={styles['code']} aria-hidden>
        {known ? (code ?? '') : '?'}
      </span>
      <span className={styles['body']}>
        <span className={styles['who']}>{known ? name : unknownLabel}</span>
        {known ? <span className={styles['level']}>{levelText}</span> : null}
        {hostLabel === undefined && youLabel === undefined ? null : (
          <span className={styles['tags']}>
            {hostLabel === undefined ? null : <Tag tone={HOST_TONE}>{hostLabel}</Tag>}
            {youLabel === undefined ? null : <Tag>{youLabel}</Tag>}
          </span>
        )}
      </span>
      <span className={styles['presence']}>
        <StatusDot status={STATUS[presence]} label={presenceLabel} aria-hidden />
        <span>{presenceLabel}</span>
      </span>
    </li>
  );
}
