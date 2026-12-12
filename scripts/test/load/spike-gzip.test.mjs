// The compression spike of stream-budget (T3, SBG-04): the model must look like the journey, and a flush must make each event readable at once.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  agentFrames,
  compressWithFlush,
  frameText,
  inflate,
  plainBytes,
  siteFrames,
  withKeepAlives,
} from '../../load/spike-gzip.mjs';

// The 100-player step of nightly 46275434590: the site stream's frames cost 262,627 bytes a player-hour, the agent's 34,200.
const MEASURED_SITE = 262_627;
const MEASURED_AGENT = 34_200;

test('the model of a player-hour, with its keep-alive comments, is within 5 % of the bytes the load run measured on each stream', () => {
  const site = plainBytes(withKeepAlives(siteFrames().map(frameText)));
  const agent = plainBytes(withKeepAlives(agentFrames().map(frameText)));
  assert.ok(Math.abs(site - MEASURED_SITE) / MEASURED_SITE < 0.05, `site ${site}`);
  assert.ok(Math.abs(agent - MEASURED_AGENT) / MEASURED_AGENT < 0.05, `agent ${agent}`);
});

test('the same seed gives the same hour, and the cut hour is smaller', () => {
  assert.deepEqual(siteFrames(), siteFrames());
  assert.ok(plainBytes(siteFrames({ cut: true }).map(frameText)) < plainBytes(siteFrames().map(frameText)));
});

test('a gzip stream with a sync flush after each event inflates to exactly the plain stream', async () => {
  const writes = withKeepAlives(siteFrames({ matches: 6 }).map(frameText), 10);
  const { wire } = await compressWithFlush(writes, 'gzip');
  assert.equal(inflate(wire), writes.join(''));
});

test('a client that has read up to a flush has every event written before it, so no event waits for a buffer', async () => {
  const writes = siteFrames({ matches: 3 }).map(frameText);
  const { wire, ends } = await compressWithFlush(writes, 'gzip');
  for (const index of [0, 5, writes.length - 1]) {
    assert.equal(inflate(wire.subarray(0, ends[index])), writes.slice(0, index + 1).join(''));
  }
});

test('the flush keeps the window: an hour compresses to a fraction of itself, which a full flush would not', async () => {
  const writes = withKeepAlives(siteFrames().map(frameText));
  const { bytes } = await compressWithFlush(writes, 'gzip');
  assert.ok(bytes < plainBytes(writes) / 4, `${bytes} of ${plainBytes(writes)}`);
});
