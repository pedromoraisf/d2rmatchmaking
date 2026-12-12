// The room as the screens show it (the site's view of `RoomView`, plus what the stream's events keep current). `activity` and
// `difficulty` stay optional and a run's `openedAt` stays optional because an event announces a room or a run before the
// site has read it in full; every other field is always set (a room announced by an event carries placeholders until the read).
import type { CharacterClass, RoomView } from '@d2rmm/contracts';

export type Stage = RoomView['stage'];

/** A member of the room as the screens show it: the member, the agent's confirmation and the character's marks. */
export interface RoomMemberShown {
  accountId: string;
  joinOrder: number;
  role: 'host' | 'member';
  confirmed: boolean;
  /** The member's agent saw the member in another game for this run (ARL-11). */
  elsewhere?: boolean;
  /** The member's agent reports the game not running and has not read the room's game since (GCM-02). */
  gameClosed?: boolean;
  class: CharacterClass | null;
  level: number | null;
}

export interface RoomRunShown {
  run: number;
  gameName: string;
  /** When the run opened, on the server's clock (RSC-27); unknown for a run an event announced before the room was read. */
  openedAt?: string | undefined;
}

export interface RoomShown {
  roomId: string;
  gameName: string;
  stage: Stage;
  run: number;
  /** The room's activity and difficulty, as the contract names them; unknown until the room is read in full. */
  activity?: string | undefined;
  difficulty?: RoomView['difficulty'] | undefined;
  members: RoomMemberShown[];
  /** The run history, oldest first, the current run last. */
  runs: RoomRunShown[];
  /** When the room expires if the game is not created; null in any other stage (LBR-05). */
  expiresAt: string | null;
  /** The server's clock when the view was read: countdowns count from it, not from the page's clock. */
  serverNow: string;
  /** The name the next run will have, reserved by the room (RSC-27); null while none is reserved. */
  nextGameName: string | null;
  /** When the room opened, on the server's clock (RSC-27). */
  openedAt: string;
}
