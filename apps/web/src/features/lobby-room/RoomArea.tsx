// The room area of the site (RSC-01, RSC-09, RSC-14, RSC-16…RSC-20, RSC-22): holds what the screens cannot hold alone
// (the last view of the room, whether the exit was the player's own, which room was put away) and picks the screen with
// `screenOf`. It shows the room screen, the in-game screen or an ended state, one at a time, moves the focus to the new
// screen's heading, and says changes once in a polite live region. It makes no request of its own.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ApiClient } from '../../shared/api-client.ts';
import { EndedRoom } from './EndedRoom.tsx';
import { InGameScreen } from './InGameScreen.tsx';
import { RoomScreen } from './RoomScreen.tsx';
import { isRoomDismissed } from './dismissed-rooms.ts';
import { endingOf, screenOf, type RoomEnding } from './room-logic.ts';
import type { RoomShown } from './room-shown.ts';
import { useRoomAnnouncements } from './use-room-announcements.ts';
import { useScreenFocus } from './use-screen-focus.ts';
import styles from './RoomArea.module.css';

export interface RoomAreaProps {
  /** The newest room the site knows, or null when it has none (the room is gone for the player). */
  room: RoomShown | null;
  /** The reader's own account id. */
  you: string;
  client: ApiClient;
  /** Called after an action went through, so the site reads its room again. */
  onActed: () => void;
}

interface Gone {
  room: RoomShown;
  ending: 'left' | 'removed';
}

const GONE_SCREEN = 'gone';

export function RoomArea({ room, you, client, onActed }: RoomAreaProps) {
  const previous = useRef<RoomShown | null>(null);
  const pressedLeave = useRef(false);
  const heading = useRef<HTMLElement | null>(null);
  const setHeading = useCallback((element: HTMLElement | null) => {
    heading.current = element;
  }, []);
  const [gone, setGone] = useState<Gone | null>(null);
  const [putAway, setPutAway] = useState<string | null>(null);
  const message = useRoomAnnouncements(room, you);

  // An open room that is no longer returned means the viewer is out of it (left on purpose, or removed); a newer room
  // replaces the card.
  useEffect(() => {
    if (room !== null) {
      previous.current = room;
      setGone((current) => (current !== null && current.room.roomId !== room.roomId ? null : current));
      return;
    }
    const last = previous.current;
    previous.current = null;
    if (last === null) return;
    const ending = endingOf(last, null, pressedLeave.current);
    pressedLeave.current = false;
    if (ending === 'left' || ending === 'removed') setGone({ room: last, ending });
  }, [room]);

  const shown = room ?? gone?.room ?? null;
  const kind = room === null ? null : screenOf(room.stage, room.run);
  const screenKey = room === null ? (gone === null ? 'none' : GONE_SCREEN) : kind;
  useScreenFocus(screenKey ?? 'none', heading);

  if (shown === null) return null;
  const goneNow = room === null ? gone : null;
  const roomId = shown.roomId;
  const away = putAway === roomId || isRoomDismissed(roomId);

  const live = (
    <p role="status" className={styles['live']}>
      {message}
    </p>
  );
  const onLeaveRequested = () => {
    pressedLeave.current = true;
  };
  const onLeaveRefused = () => {
    pressedLeave.current = false;
  };

  let body;
  if (goneNow !== null) {
    body = away ? null : (
      <EndedRoom
        ending={goneNow.ending}
        room={goneNow.room}
        onPutAway={() => setPutAway(roomId)}
        headingRef={setHeading}
      />
    );
  } else if (room !== null && (kind === 'expired' || kind === 'closed')) {
    const ending: RoomEnding = kind;
    body = away ? null : (
      <EndedRoom ending={ending} room={room} onPutAway={() => setPutAway(roomId)} headingRef={setHeading} />
    );
  } else if (room !== null && kind === 'in-game') {
    body = (
      <InGameScreen
        key={room.roomId}
        room={room}
        you={you}
        client={client}
        onActed={onActed}
        onLeaveRequested={onLeaveRequested}
        onLeaveRefused={onLeaveRefused}
        headingRef={setHeading}
      />
    );
  } else if (room !== null) {
    body = (
      <RoomScreen
        key={room.roomId}
        room={room}
        you={you}
        client={client}
        onActed={onActed}
        onLeaveRequested={onLeaveRequested}
        onLeaveRefused={onLeaveRefused}
        headingRef={setHeading}
      />
    );
  }

  return (
    <div className={styles['area']}>
      {live}
      {body}
    </div>
  );
}
