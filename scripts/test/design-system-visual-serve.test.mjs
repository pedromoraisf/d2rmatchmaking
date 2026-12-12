// The static server of the visual job (reviewer note 5): it never serves outside its root, including a sibling folder that
// shares the root's name as a prefix, and a malformed URL is a 400, not an exception that stops the server.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createStaticServer, resolveRequest } from '../../packages/design-system/visual/serve.mjs';

function withSite(run) {
  const base = mkdtempSync(path.join(tmpdir(), 'serve-'));
  const root = path.join(base, 'storybook-static');
  const sibling = path.join(base, 'storybook-static-old');
  mkdirSync(path.join(root, 'assets'), { recursive: true });
  mkdirSync(sibling);
  writeFileSync(path.join(root, 'index.html'), '<html>ok</html>');
  writeFileSync(path.join(root, 'assets', 'a.css'), 'a{}');
  writeFileSync(path.join(sibling, 'secret.txt'), 'no');
  writeFileSync(path.join(base, 'outside.txt'), 'no');
  return Promise.resolve(run(root)).finally(() => rmSync(base, { recursive: true, force: true }));
}

test('a file inside the root and the index are found', () =>
  withSite((root) => {
    assert.deepEqual(resolveRequest(root, '/'), { status: 200, file: path.join(root, 'index.html') });
    assert.equal(resolveRequest(root, '/assets/a.css').status, 200);
    assert.equal(resolveRequest(root, '/assets/a.css?v=1').status, 200);
  }));

test('a path outside the root is not found, even a sibling that starts with the root name', () =>
  withSite((root) => {
    assert.equal(resolveRequest(root, '/../outside.txt').status, 404);
    assert.equal(resolveRequest(root, '/%2e%2e/outside.txt').status, 404);
    assert.equal(resolveRequest(root, '/../storybook-static-old/secret.txt').status, 404);
    assert.equal(resolveRequest(root, '/%2e%2e/storybook-static-old/secret.txt').status, 404);
    assert.equal(resolveRequest(root, '/assets').status, 404);
    assert.equal(resolveRequest(root, '/missing.js').status, 404);
  }));

test('a malformed URL is a 400', () =>
  withSite((root) => {
    assert.equal(resolveRequest(root, '/%E0%A4%A').status, 400);
    assert.equal(resolveRequest(root, '/a%00b').status, 400);
  }));

test('the server answers a malformed URL with 400 and keeps serving', () =>
  withSite(async (root) => {
    const server = createStaticServer(root).listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
      // fetch normalises the URL, so a raw request is made to keep the malformed escape.
      const { request } = await import('node:http');
      const raw = await new Promise((resolve, reject) => {
        const req = request(`${base}/%E0%A4%A`, (res) => resolve(res.statusCode));
        req.on('error', reject).end();
      });
      assert.equal(raw, 400);
      assert.equal((await fetch(`${base}/`)).status, 200);
      assert.equal((await fetch(`${base}/..%2foutside.txt`)).status, 404);
    } finally {
      server.close();
    }
  }));
