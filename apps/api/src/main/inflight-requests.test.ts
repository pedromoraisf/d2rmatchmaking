import { describe, expect, it } from 'vitest';
import { InflightRequests } from './inflight-requests.ts';

describe('InflightRequests', () => {
  it('counts each request once, however many times it ends', () => {
    const inflight = new InflightRequests();
    const a = {};
    const b = {};
    expect(inflight.begin(a)).toBe(true);
    expect(inflight.begin(b)).toBe(true);
    expect(inflight.begin(a)).toBe(true);
    expect(inflight.count).toBe(2);
    inflight.end(a);
    inflight.end(a);
    expect(inflight.count).toBe(1);
    inflight.end(b);
    expect(inflight.count).toBe(0);
  });

  it('ending a request that was never counted changes nothing', () => {
    const inflight = new InflightRequests();
    inflight.begin({});
    inflight.end({});
    expect(inflight.count).toBe(1);
  });

  it('is idle at once when nothing runs', async () => {
    expect(await new InflightRequests().whenIdle(10_000)).toBe(true);
  });

  it('waits until the last request ends', async () => {
    const inflight = new InflightRequests();
    const a = {};
    const b = {};
    inflight.begin(a);
    inflight.begin(b);
    let idle = false;
    const waiting = inflight.whenIdle(10_000).then((value) => {
      idle = value;
      return value;
    });
    inflight.end(a);
    await Promise.resolve();
    expect(idle).toBe(false);
    inflight.end(b);
    expect(await waiting).toBe(true);
  });

  it('gives up after the timeout with requests still running', async () => {
    const inflight = new InflightRequests();
    const a = {};
    inflight.begin(a);
    expect(await inflight.whenIdle(20)).toBe(false);
    inflight.end(a);
    expect(inflight.count).toBe(0);
  });

  it('refuses new requests from refuse() until admit(), and keeps counting the ones in flight', () => {
    const inflight = new InflightRequests();
    inflight.begin({});
    inflight.refuse();
    expect(inflight.refusing).toBe(true);
    expect(inflight.begin({})).toBe(false);
    expect(inflight.count).toBe(1);
    inflight.admit();
    expect(inflight.refusing).toBe(false);
    expect(inflight.begin({})).toBe(true);
  });
});
