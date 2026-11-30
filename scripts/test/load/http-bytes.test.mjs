import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ROUTE_GROUPS,
  httpBodyBytes,
  httpCounterName,
  httpHeaderBytes,
  routeGroupOf,
} from '../../load/lib/journey-state.mjs';

test('every route the journey calls has a group, and an unknown route is other', () => {
  const routes = {
    'characters-register': 'characters',
    'characters-list': 'characters',
    'characters-declare': 'characters',
    me: 'characters',
    'queue-join': 'queue',
    'ready-check-accept': 'ready-check',
    'room-close': 'lobby-room',
    observation: 'lobby-room',
    heartbeat: 'agents',
    presence: 'agents',
  };
  for (const [route, group] of Object.entries(routes)) assert.equal(routeGroupOf(route), group);
  assert.equal(routeGroupOf('toString'), 'other');
  assert.equal(routeGroupOf('nothing'), 'other');
  for (const group of Object.values(routes)) assert.ok(ROUTE_GROUPS.includes(group));
});

test('the counter name of a group has no dash', () => {
  assert.equal(httpCounterName('headers', 'ready-check'), 'journey_http_headers_ready_check');
  assert.equal(httpCounterName('body', 'queue'), 'journey_http_body_queue');
});

test('the head of an answer is its status line, each header line and the blank line', () => {
  const head = httpHeaderBytes({
    status: 204,
    status_text: 'No Content',
    proto: 'HTTP/1.1',
    headers: { 'Content-Type': 'application/json', 'X-A': 'b' },
  });
  // "HTTP/1.1 204 No Content\r\n" 25, "Content-Type: application/json\r\n" 32, "X-A: b\r\n" 8, "\r\n" 2
  assert.equal(head, 25 + 32 + 8 + 2);
});

test('the head counts the bytes of a non-ASCII header value, and an answer with no headers still has its line', () => {
  assert.equal(
    httpHeaderBytes({ status: 200, headers: { A: 'é' } }),
    'HTTP/1.1 200 \r\n'.length + 'A: é\r\n'.length + 1 + 2,
  );
  assert.equal(httpHeaderBytes({ status: 200 }), 'HTTP/1.1 200 \r\n'.length + 2);
});

test('the body is counted in bytes, and a missing body is zero', () => {
  assert.equal(httpBodyBytes({ body: '{"a":"é"}' }), 10);
  assert.equal(httpBodyBytes({ body: '' }), 0);
  assert.equal(httpBodyBytes({ body: null }), 0);
  assert.equal(httpBodyBytes({}), 0);
});
