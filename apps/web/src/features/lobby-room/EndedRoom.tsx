// A room that ended for the viewer (RSC-16…RSC-18, RSC-20): expired, closed, left or removed. It says why in one
// sentence, keeps the run history and offers one button, "Back to open rooms", which also puts the room away so it stays
// away after a reload (ARL-05). An open room is never shown here, so it can never be put away.
import type { Ref } from 'react';
import { Button, Panel } from '@d2rmm/design-system';
import { useTranslation } from 'react-i18next';
import { dismissRoom } from './dismissed-rooms.ts';
import { RunHistory } from './RunHistory.tsx';
import type { RoomEnding } from './room-logic.ts';
import type { RoomShown } from './room-shown.ts';
import styles from './EndedRoom.module.css';

const HEADING_ID = 'room-ended-heading';

export interface EndedRoomProps {
  ending: RoomEnding;
  /** The last view of the room the site had, for its id and run history. */
  room: RoomShown;
  /** Called after the room was put away, so the site shows the list. */
  onPutAway: () => void;
  /** The heading, so the container can move the focus to it when the screen changes (RSC-22). */
  headingRef?: Ref<HTMLHeadingElement>;
}

export function EndedRoom({ ending, room, onPutAway, headingRef }: EndedRoomProps) {
  const { t } = useTranslation();
  return (
    <Panel
      className={styles['ended']}
      data-ending={ending}
      aria-labelledby={HEADING_ID}
      heading={
        <span id={HEADING_ID} tabIndex={-1} ref={headingRef}>
          {t(`room.ending.${ending}.title`)}
        </span>
      }
    >
      <p role="status" className={styles['body']}>
        {t(`room.ending.${ending}.body`)}
      </p>
      <RunHistory runs={room.runs} current={null} label={t('room.ending.runsHeading')} />
      <div className={styles['actions']}>
        <Button
          onClick={() => {
            dismissRoom(room.roomId);
            onPutAway();
          }}
        >
          {t('room.ending.back')}
        </Button>
      </div>
    </Panel>
  );
}
