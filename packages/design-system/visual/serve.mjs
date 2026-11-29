// Serves the static Storybook (storybook-static/) for the visual job: a few lines of node, so the job needs no server
// package. Usage: node visual/serve.mjs [port]
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

const defaultRoot = join(import.meta.dirname, '..', 'storybook-static');
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.map': 'application/json',
};

/**
 * What a request path maps to: `{ status: 200, file }`, or `{ status: 400 }` for a malformed URL, or `{ status: 404 }` for a
 * path that is outside `root` or is not a file. The check is against `root` plus a separator, so a sibling folder that merely
 * starts with the same name (`storybook-static-old`) is outside.
 */
export function resolveRequest(root, rawUrl) {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(rawUrl ?? '/', 'http://x').pathname);
  } catch {
    return { status: 400 };
  }
  if (pathname.includes('\0')) return { status: 400 };
  const file = normalize(join(root, pathname === '/' ? 'index.html' : pathname));
  const inside = file === root || file.startsWith(root.endsWith(sep) ? root : root + sep);
  if (!inside || !existsSync(file) || !statSync(file).isFile()) return { status: 404 };
  return { status: 200, file };
}

export function createStaticServer(root = defaultRoot) {
  return createServer((request, response) => {
    const answer = resolveRequest(root, request.url);
    if (answer.status !== 200) {
      response.writeHead(answer.status).end(answer.status === 400 ? 'bad request' : 'not found');
      return;
    }
    response.writeHead(200, { 'content-type': types[extname(answer.file)] ?? 'application/octet-stream' });
    createReadStream(answer.file).pipe(response);
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  createStaticServer().listen(Number(process.argv[2] ?? 6101), '127.0.0.1');
}
