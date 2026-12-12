// What the room tells the player when it changes, once each (RSC-14, RSC-19, RSC-22): the stage, a run that opened, a new
// host, a player who is now in the game. The decision is a pure function of two views; the hook turns it into one text
// for a polite live region. The first view announces nothing, and a repeated view announces nothing again.
import { useEffect, useRef, useState } from 'react';
import type { CharacterClass } from '@d2rmm/contracts';
import type { TFunction } from 'i18next';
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
  return room.members.filter(
    (member) => member.confirmed && member.elsewhere !== true && member.gameClosed !== true,
  ).length;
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

/** The sentence an announcement says. */
function sentenceOf(t: TFunction, announcement: RoomAnnouncement): string {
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
}

/** The two announcements of one run opening: the run itself, and the room waiting for the host again. */
function belongsToRunOpening(announcement: RoomAnnouncement): boolean {
  return (
    announcement.kind === 'runOpened' ||
    (announcement.kind === 'stage' && announcement.stage === 'awaiting_host')
  );
}

/** The latest announcements of the room as one text for a live region ("" until something changes). */
export function useRoomAnnouncements(room: RoomShown | null, you: string): string {
  const { t } = useTranslation();
  const previous = useRef<RoomShown | null>(null);
  // The sentences of one run opening: "Run N opened…" and "The room is now Awaiting host." arrive as two events, in either
  // order. The live region keeps one text, so the second would replace the first and a screen reader would never say it:
  // both are kept, once each (RSC-14). `stageOnly` is a stage sentence that came first, on the old run, and still waits for the
  // run it belongs to; any other announcement ends that wait.
  const opening = useRef<{ run: number; sentences: string[]; stageOnly: boolean }>({
    run: 0,
    sentences: [],
    stageOnly: false,
  });
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (room === null) {
      previous.current = null;
      opening.current = { run: 0, sentences: [], stageOnly: false };
      return;
    }
    const found = announcementsBetween(previous.current, room, you);
    previous.current = room;
    if (found.length === 0) return;
    const others: string[] = [];
    let paired = false;
    for (const announcement of found) {
      const sentence = sentenceOf(t, announcement);
      if (!belongsToRunOpening(announcement)) {
        others.push(sentence);
        opening.current.stageOnly = false;
        continue;
      }
      paired = true;
      const current = opening.current;
      if (announcement.kind === 'runOpened') {
        opening.current =
          current.run === announcement.run
            ? current
            : current.stageOnly && current.run === announcement.run - 1
              ? { run: announcement.run, sentences: current.sentences, stageOnly: false }
              : { run: announcement.run, sentences: [], stageOnly: false };
      } else if (current.run !== room.run) {
        opening.current = { run: room.run, sentences: [], stageOnly: true };
      }
      if (!opening.current.sentences.includes(sentence)) opening.current.sentences.push(sentence);
    }
    setMessage([...(paired ? opening.current.sentences : []), ...others].join(' '));
  }, [room, you, t]);

  return message;
}
