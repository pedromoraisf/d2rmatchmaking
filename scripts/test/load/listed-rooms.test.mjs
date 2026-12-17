import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  CHURN_EVERY_MS,
  DESIGN_CHANGES_PER_HOUR,
  RUN_CHANGES_PER_HOUR,
  LISTED_ROOMS,
  churnSql,
  gameNameOf,
  memberIdOf,
  roomIdOf,
  seedSql,
  SNAPSHOT_CONNECTS_PER_HOUR,
  snapshotFrameBytes,
} from '../../load/lib/listed-rooms.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

test('the run keeps ten rooms listed and changes one every 90 seconds, the length of the measuring window (RLS-18)', () => {
  assert.equal(LISTED_ROOMS, 10);
  assert.equal(CHURN_EVERY_MS, 90_000);
  assert.equal(RUN_CHANGES_PER_HOUR, 40);
  assert.equal(DESIGN_CHANGES_PER_HOUR, 60, 'the design: 10 rooms, 6 changes an hour each');
});

test('the ids are uuids, distinct per room and per member, and the same on every call', () => {
  assert.match(roomIdOf(1), UUID);
  assert.match(memberIdOf(10, 8), UUID);
  assert.notEqual(roomIdOf(1), roomIdOf(2));
  assert.notEqual(memberIdOf(1, 2), memberIdOf(2, 1));
  assert.equal(roomIdOf(3), roomIdOf(3));
  assert.match(gameNameOf(3), /^mmbaalh-\d+$/);
  assert.ok(Number(gameNameOf(1).split('-')[1]) >= 9_000_000, 'outside the sequence the API hands out');
});

test('the seed makes every room with its run, eight members of whom three are in, and one announcement', () => {
  const text = seedSql(2);
  assert.equal(text.match(/insert into lobby\.rooms/g).length, 2);
  assert.equal(text.match(/insert into lobby\.runs/g).length, 2);
  assert.equal(text.match(/insert into lobby\.members/g).length, 16);
  assert.equal(text.match(/insert into platform\.outbox/g).length, 2);
  assert.equal(text.match(/null\) on conflict/g).length, 6, 'three members of each room are in');
  assert.equal(
    text.match(/now\(\)\) on conflict/g).length,
    10 + 2,
    'five of each room are out, and the runs',
  );
});

test('the seed is safe to run again', () => {
  const statements = seedSql(3)
    .split('\n')
    .filter((line) => line.startsWith('insert into lobby'));
  assert.ok(statements.every((line) => line.endsWith('on conflict do nothing;')));
});

test('a room is listed with the facts the list reads, and a free slot', () => {
  const text = seedSql(1);
  assert.match(text, /'leveling', 'baal', 'hell'/);
  assert.match(text, /'americas', 'sc-ladder', 'lod', 8\)/);
  assert.match(text, /'formed', 1/);
  assert.doesNotMatch(
    text,
    /'created'|'active'/,
    'the step counts rooms in created or active; these are not those',
  );
});

test('the change walks the rooms round robin, a fourth member arriving and then leaving', () => {
  const touched = Array.from({ length: 20 }, (_, tick) => churnSql(tick).match(/room_id = '([^']+)'/)[1]);
  assert.deepEqual(
    touched.slice(0, 10),
    Array.from({ length: 10 }, (_, n) => roomIdOf(n + 1)),
  );
  assert.deepEqual(touched.slice(10), touched.slice(0, 10));
  assert.match(churnSql(0), /set left_at = null/);
  assert.match(churnSql(10), /set left_at = now\(\)/);
  assert.match(churnSql(20), /set left_at = null/);
});

test('every change is announced with the members the room has after it', () => {
  const arriving = churnSql(0);
  const leaving = churnSql(10);
  const members = (text) => {
    const payload = text.match(/values \('RoomStageChanged', '(.+)'::jsonb/)[1];
    return JSON.parse(payload).members.length;
  };
  assert.equal(members(arriving), 4);
  assert.equal(members(leaving), 3);
});

test('no statement carries a secret, a token or a name', () => {
  const text = `${seedSql()}\n${churnSql(0)}`;
  assert.doesNotMatch(text, /password|token|secret|cookie|bearer|battletag/iu);
});

test('a stream takes the list at connect, outside the measuring window, so its cost is modelled (room-list RLS-18)', () => {
  // The journey connects every stream during the ramp (windowOf: 'other'), so `rooms.snapshot` has no bytes in the window; the
  // check adds the size of one snapshot times the connects an hour instead of reading a zero.
  const journey = readFileSync(new URL('../../load/k6/journey.mjs', import.meta.url), 'utf8');
  assert.match(journey, /waitUntil\(\(RAMP_MS \* index\) \/ COUNT\)/, 'a stream opens at its ramp offset');
  const window = readFileSync(new URL('../../load/lib/profile.mjs', import.meta.url), 'utf8');
  assert.match(window, /RAMP_SECONDS \+ windowStartInHold/, 'the window starts after the ramp');
  assert.equal(SNAPSHOT_CONNECTS_PER_HOUR, 1.5);
  const ten = snapshotFrameBytes(10);
  assert.ok(ten > 2000 && ten < 2600, `ten rooms are about 2.3 KB on the wire (${ten})`);
  assert.ok(snapshotFrameBytes(20) > ten, 'more rooms, more bytes');
  assert.ok(ten * SNAPSHOT_CONNECTS_PER_HOUR < 15_000, 'the snapshots alone are well inside the ceiling');
});

test('the listed rooms cannot expire during a run: they open far ahead of the three minutes a formed room lives (RLS-18)', () => {
  const text = seedSql(3);
  // A room still formed expires 3 minutes after it opened (INV-07): its opening must be later than now, by more than any run.
  const opened = [...text.matchAll(/now\(\) \+ interval '(\d+) hours' - interval '(\d+) seconds'/g)];
  assert.equal(opened.length, 3, 'every room opens ahead of now');
  const LONGEST_RUN_HOURS = 3;
  for (const [, hours, seconds] of opened) {
    assert.ok(
      Number(hours) - Number(seconds) / 3600 > LONGEST_RUN_HOURS,
      'it opens further ahead than a run lasts',
    );
  }
  assert.doesNotMatch(text, /now\(\) - interval/, 'no room opens in the past, where the sweep would end it');
});
