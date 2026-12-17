// The open rooms the load journey keeps listed (room-list RLS-18): the list is watched by every player's site stream, and the
// journey's own rooms are full duels that never list, so the run holds a fixed number of rooms with a free slot and changes one
// of them at a steady pace. A real list has rooms like these; the journey's matches come every minute and would flood it far
// beyond what players do.
//
// The rooms are rows of the load database and each change appends the durable event a real change appends, so the API's
// relay publishes it on its next drain, which the journey's own traffic wakes every few milliseconds. The statements are plain
// SQL text built here; the orchestrator runs them in the Postgres container with `psql`. Nothing in them is a secret.

/** How many rooms with a free slot the run keeps listed: the figure of `room-list/design.md § Bytes`. */
export const LISTED_ROOMS = 10;

/**
 * One change of one room every 90 seconds, the length of the measuring window: the window holds exactly one change, whatever the
 * phase, so the bytes it measures are one change per player. (A change a minute put two in a window of 90 seconds, a third more
 * than the rate it stood for.)
 */
export const CHURN_EVERY_MS = 90_000;

/** The rate the design assumes: 10 rooms changing 6 times an hour each (`room-list/design.md § Bytes`). */
export const DESIGN_CHANGES_PER_HOUR = LISTED_ROOMS * 6;

/** The rate the run's window measures: one change per `CHURN_EVERY_MS`. */
export const RUN_CHANGES_PER_HOUR = 3_600_000 / CHURN_EVERY_MS;

/** The rooms stay `formed`: the step's count of rooms in `created` or `active` is the journey's, not these. */

/**
 * A room still `formed` expires three minutes after it opened (INV-07, LBR-05), and the API's room sweep ends it. The listed rooms
 * are `formed` so the step's count of rooms in `created` or `active` stays the journey's, so they open this far ahead: no run
 * lasts as long, and they stay listed for all of it. (They expired after the first step of the first load runs: one `removed` a
 * second, and nothing left to change.)
 */
export const HORIZON_HOURS = 24;

/** A room holds eight members; three are in it and five slots are free. */
const MEMBERS = 8;
const PRESENT = 3;
/** The member whose arrival and departure is the change. */
const CHANGING = PRESENT + 1;

import { frameBytes } from './journey-state.mjs';

/**
 * How many times an hour a player's stream connects and takes the list: the first connect and a reconnect now and then
 * (`room-list/design.md § Bytes`). The journey connects once per step, during the ramp and outside the measuring window, so the
 * window holds no `rooms.snapshot`: its cost is the size of one snapshot times this, not a measured count.
 */
export const SNAPSHOT_CONNECTS_PER_HOUR = 1.5;

/** The row of the n-th listed room as the stream sends it (what `seedSql` makes). */
function rowOf(index) {
  return {
    id: roomIdOf(index),
    origin: 'platform',
    gameName: gameNameOf(index),
    activity: 'baal',
    difficulty: 'hell',
    ladder: 'ladder',
    core: 'softcore',
    era: 'lod',
    stage: 'formed',
    members: PRESENT,
    capacity: MEMBERS,
    tags: [],
  };
}

/** The bytes of the `rooms.snapshot` frame a stream takes on connect with `count` rooms listed, as the journey counts a frame. */
export function snapshotFrameBytes(count = LISTED_ROOMS) {
  const rooms = Array.from({ length: count }, (_, offset) => rowOf(offset + 1));
  return frameBytes('rooms.snapshot', JSON.stringify({ region: 'americas', seq: 0, rooms }));
}

const pad = (value, width) => String(value).padStart(width, '0');

/** The id of the n-th listed room: fixed, so a second seed of the same run adds nothing. */
export function roomIdOf(index) {
  return `8f1d0000-0000-4000-8000-${pad(index, 12)}`;
}

/** The account id of the n-th member of the n-th room: not an account of the platform. */
export function memberIdOf(index, member) {
  return `8f1d1000-0000-4000-8000-${pad(index * 100 + member, 12)}`;
}

/** The game name of the n-th listed room: outside the numbers the game name sequence hands out. */
export function gameNameOf(index) {
  return `mmbaalh-${9_000_000 + index}`;
}

function membersJson(index, present) {
  const members = Array.from({ length: present }, (_, offset) => ({
    accountId: memberIdOf(index, offset + 1),
    characterId: null,
    joinOrder: offset + 1,
    role: offset === 0 ? 'host' : 'member',
  }));
  return JSON.stringify(members);
}

/** The outbox row of a room's change: the event the relay publishes, which marks the room for the list's next window. */
function announceSql(index, present) {
  const payload = JSON.stringify({
    roomId: roomIdOf(index),
    stage: 'formed',
    members: JSON.parse(membersJson(index, present)),
  });
  return `insert into platform.outbox (event_type, payload, created_at) values ('RoomStageChanged', '${payload}'::jsonb, now());`;
}

/**
 * The statements that make `count` rooms: a Baal room on Hell, softcore ladder, Lord of Destruction, in the Americas, with eight
 * seats and three members, announced once. Safe to run again: a room that exists is left as it is.
 */
export function seedSql(count = LISTED_ROOMS) {
  const statements = [];
  for (let index = 1; index <= count; index += 1) {
    const room = roomIdOf(index);
    statements.push(
      `insert into lobby.rooms (id, match_id, mode, activity, difficulty, host_account_id, stage, current_run, created_at, region, ladder, era, capacity) ` +
        `values ('${room}', '${room}', 'leveling', 'baal', 'hell', '${memberIdOf(index, 1)}', 'formed', 1, now() + interval '${HORIZON_HOURS} hours' - interval '${index} seconds', 'americas', 'sc-ladder', 'lod', ${MEMBERS}) on conflict do nothing;`,
      `insert into lobby.runs (room_id, number, game_name, opened_at) values ('${room}', 1, '${gameNameOf(index)}', now()) on conflict do nothing;`,
    );
    for (let member = 1; member <= MEMBERS; member += 1) {
      statements.push(
        `insert into lobby.members (room_id, account_id, character_id, role, join_order, left_at) ` +
          `values ('${room}', '${memberIdOf(index, member)}', null, '${member === 1 ? 'host' : 'member'}', ${member}, ${member <= PRESENT ? 'null' : 'now()'}) on conflict do nothing;`,
      );
    }
    statements.push(announceSql(index, PRESENT));
  }
  return statements.join('\n');
}

/**
 * The statements of the n-th change of the run: the room it falls on (round robin) gains its fourth member on an odd tick and
 * loses it on an even one, and the change is announced.
 */
export function churnSql(tick, count = LISTED_ROOMS) {
  const index = (tick % count) + 1;
  const arriving = Math.floor(tick / count) % 2 === 0;
  const room = roomIdOf(index);
  return [
    `update lobby.members set left_at = ${arriving ? 'null' : 'now()'} where room_id = '${room}' and account_id = '${memberIdOf(index, CHANGING)}';`,
    announceSql(index, arriving ? CHANGING : PRESENT),
  ].join('\n');
}
