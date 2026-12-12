import { createServer, type Server } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { PortInUseError, freePort, holdsControlSecret } from './ports.ts';
import { FakeTelemetryBackend, launch, waitFor } from './stack.ts';

const payload = Buffer.from('{"resourceSpans":[]}');

describe('FakeTelemetryBackend', () => {
  let backend: FakeTelemetryBackend | undefined;

  afterEach(async () => {
    await backend?.stop();
    backend = undefined;
  });

  it('the fake telemetry backend records requests and can refuse, hang or answer an error', async () => {
    backend = new FakeTelemetryBackend();
    await backend.start();
    const post = (signal?: AbortSignal): Promise<Response> =>
      fetch(`${backend?.url ?? ''}/v1/traces`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
        ...(signal === undefined ? {} : { signal }),
      });

    const accepted = await post();
    expect(accepted.status).toBe(200);
    expect(backend.requests).toHaveLength(1);
    expect(backend.requests[0]).toMatchObject({ method: 'POST', path: '/v1/traces' });
    expect(backend.requests[0]?.body.equals(payload)).toBe(true);

    await backend.setMode('error');
    const failed = await post();
    expect(failed.status).toBe(500);
    expect(backend.requests).toHaveLength(2);

    await backend.setMode('refuse');
    await expect(post()).rejects.toMatchObject({ cause: { code: 'ECONNREFUSED' } });
    expect(backend.requests).toHaveLength(2);

    await backend.setMode('hang');
    await expect(post(AbortSignal.timeout(300))).rejects.toMatchObject({ name: 'TimeoutError' });
    expect(backend.requests).toHaveLength(3);
  });
});

const HEADER = 'x-test-control';

/** A server that answers like an API of the acceptance stack: /healthz for anyone, the control routes for `secret` only. */
async function listenAsApi(secret: string, port?: number): Promise<{ server: Server; port: number }> {
  const server = createServer((request, response) => {
    if (request.url === '/healthz') {
      response.writeHead(200).end('{}');
    } else if (request.url?.startsWith('/__test/') === true && request.headers[HEADER] === secret) {
      response.writeHead(200, { 'content-type': 'application/json' }).end('{"open":0}');
    } else {
      response.writeHead(403).end('{"error":"forbidden"}');
    }
  });
  await new Promise<void>((resolve) => server.listen(port ?? 0, '127.0.0.1', resolve));
  const address = server.address();
  return { server, port: typeof address === 'object' && address !== null ? address.port : 0 };
}

describe("the API of a stack is told from another worker's API on the same port", () => {
  const servers: Server[] = [];
  afterEach(async () => {
    while (servers.length > 0) {
      const server = servers.pop();
      await new Promise<void>((resolve) => server?.close(() => resolve()));
    }
  });

  it("holdsControlSecret is true for the server that knows the secret and false for another worker's", async () => {
    const mine = await listenAsApi('mine');
    const other = await listenAsApi('theirs');
    servers.push(mine.server, other.server);
    expect(await holdsControlSecret(`http://127.0.0.1:${mine.port}`, HEADER, 'mine')).toBe(true);
    expect(await holdsControlSecret(`http://127.0.0.1:${other.port}`, HEADER, 'mine')).toBe(false);
    const free = await freePort();
    expect(await holdsControlSecret(`http://127.0.0.1:${free}`, HEADER, 'mine')).toBe(false);
  });

  it("a stack whose process lost the bind to another worker is not ready on that worker's /healthz (it restarts on new ports)", async () => {
    // The port was handed to two workers: the other one's API holds it, and this stack's process (still starting, as a
    // Node process is for its first second) fails to bind it. /healthz answers 200 all the while: it must not count.
    const foreign = await listenAsApi('theirs');
    servers.push(foreign.server);
    const url = `http://127.0.0.1:${foreign.port}`;
    const child = launch(
      'api of this stack',
      process.execPath,
      [
        '-e',
        `setTimeout(() => require('node:net').createServer().listen(${foreign.port}, '127.0.0.1'), 400)`,
      ],
      { cwd: process.cwd(), env: { PATH: process.env['PATH'] ?? '' } },
    );
    await expect(
      waitFor(
        child,
        `${url}/healthz`,
        (status) => status === 200,
        () => holdsControlSecret(url, HEADER, 'mine'),
      ),
    ).rejects.toBeInstanceOf(PortInUseError);
  }, 20_000);
});
