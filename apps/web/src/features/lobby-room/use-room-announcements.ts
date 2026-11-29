// What the room tells the player when it changes, once each (RSC-14, RSC-19, RSC-22): the stage, a run that opened, a new
// host, a player who is now in the game. The decision is a pure function of two views; the hook turns it into one text
// for a polite live region. The first view announces nothing, and a repeated view announces nothing again.
import { useEffect, useRef, useState } from 'react';
import type { CharacterClass } from '@d2rmm/contracts';
import { useTranslation } from 'react-i18next';
import { classKey, stageKey } from '../../shared/labels.ts';
import { hostChanged } from './room-logic.ts';
import type { RoomShown, Stage } from './room-shown.ts';

export type RoomAnnouncement =
  | { kind: 'runOpened'; run: number; name: string }
  | { kind: 'stage'; stage: Stage }
  | { kind: 'youHost' }
  | { kind: 'newHost'; characterClass: CharacterClass | null; level: number | null }
  | { kind: 'presence' };

function confirmedCount(room: RoomShown): number {
  return room.members.filter((member) => member.confirmed && member.elsewhere !== true).length;
}

/**
 * The announcements between two views of the same room, in the order they should be read. A new run says the run, not
 * the stage it came with; a stage change says the stage; a new host says who by class and level (names stay out, LBR-13)
 * or "you"; a player newly confirmed says so only when nothing bigger changed.
 */
export function announcementsBetween(
  previous: RoomShown | null,
  current: RoomShown,
  you: string,
): RoomAnnouncement[] {
  if (previous === null || previous.roomId !== current.roomId) return [];
  const out: RoomAnnouncement[] = [];
  const newRun = current.run > previous.run;
  if (newRun) out.push({ kind: 'runOpened', run: current.run, name: current.gameName });
  else if (current.stage !== previous.stage) out.push({ kind: 'stage', stage: current.stage });
  const host = hostChanged(previous.members, current.members);
  if (host !== null) {
    out.push(
      host.accountId === you
        ? { kind: 'youHost' }
        : { kind: 'newHost', characterClass: host.class, level: host.level },
    );
  }
  if (!newRun && current.stage === previous.stage && confirmedCount(current) > confirmedCount(previous)) {
    out.push({ kind: 'presence' });
  }
  return out;
}

/** The latest announcements of the room as one text for a live region ("" until something changes). */
export function useRoomAnnouncements(room: RoomShown | null, you: string): string {
  const { t } = useTranslation();
  const previous = useRef<RoomShown | null>(null);
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (room === null) {
      previous.current = null;
      return;
    }
    const found = announcementsBetween(previous.current, room, you);
    previous.current = room;
    if (found.length === 0) return;
    setMessage(
      found
        .map((announcement) => {
          switch (announcement.kind) {
            case 'runOpened':
              return t('room.announce.runOpened', { run: announcement.run, name: announcement.name });
            case 'stage':
              return t('room.announce.stage', { stage: t(stageKey(announcement.stage)) });
            case 'youHost':
              return t('room.announce.youHost');
            case 'newHost':
              return announcement.characterClass === null || announcement.level === null
                ? t('room.announce.newHostUnknown')
                : t('room.announce.newHost', {
                    characterClass: t(classKey(announcement.characterClass)),
                    level: announcement.level,
                  });
            case 'presence':
              return t('room.announce.presenceIn');
          }
        })
        .join(' '),
    );
  }, [room, you, t]);

  return message;
}
