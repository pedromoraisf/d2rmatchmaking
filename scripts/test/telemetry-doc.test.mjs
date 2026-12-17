// The telemetry page names what the traces carry and why a root can be missing (trace-roots TRR-05).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const page = readFileSync(new URL('../../docs/engineering/telemetry.md', import.meta.url), 'utf8');

test('the anatomy names the route of the server span and `http.route`', () => {
  assert.match(page, /`http\.route`/u);
  assert.match(page, /<METHOD> <route template>/u);
});

test('the page lists the causes of "root span not received": the removed and the one that stays', () => {
  const section = page.slice(page.indexOf('### Why some API traces show "root span not received"'));
  assert.match(section, /refused/u, 'the preview relay refusal');
  assert.match(section, /visibilitychange/u, 'the flush on hide');
  assert.match(section, /pagehide/u, 'the flush on leave');
  assert.match(section, /samples it at 10%|10%/u, 'the agent sampling that stays');
});
