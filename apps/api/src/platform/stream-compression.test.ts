import { PassThrough } from 'node:stream';
import { constants, gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { acceptsGzip, gzipWriter, plainWriter } from './stream-compression.ts';

describe('acceptsGzip', () => {
  it('reads the gzip token of an Accept-Encoding header, with or without others and a quality', () => {
    expect(acceptsGzip('gzip')).toBe(true);
    expect(acceptsGzip('GZIP')).toBe(true);
    expect(acceptsGzip('gzip, deflate, br')).toBe(true);
    expect(acceptsGzip('deflate, gzip;q=0.5')).toBe(true);
    expect(acceptsGzip('x-gzip')).toBe(true);
    expect(acceptsGzip(['br', 'gzip'])).toBe(true);
  });

  it('refuses a header with no gzip, an identity header, a zero quality and no header', () => {
    expect(acceptsGzip(undefined)).toBe(false);
    expect(acceptsGzip('')).toBe(false);
    expect(acceptsGzip('identity')).toBe(false);
    expect(acceptsGzip('br, deflate')).toBe(false);
    expect(acceptsGzip('gzip;q=0')).toBe(false);
    expect(acceptsGzip('gzip; q=0.0, br')).toBe(false);
    expect(acceptsGzip('notgzip')).toBe(false);
  });
});

function collect(raw: PassThrough): () => Buffer {
  const chunks: Buffer[] = [];
  raw.on('data', (chunk: Buffer) => chunks.push(chunk));
  return () => Buffer.concat(chunks);
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 20));

describe('gzipWriter', () => {
  it('makes each write readable at once: the bytes after a write inflate to everything written so far', async () => {
    const raw = new PassThrough();
    const wire = collect(raw);
    const writer = gzipWriter(raw);
    const writes = ['event: a\ndata: {"n":1}\n\n', ': ka\n\n', 'event: b\ndata: {"n":2}\n\n'];
    let said = '';
    for (const write of writes) {
      writer.write(write);
      said += write;
      await tick();
      expect(gunzipSync(wire(), { finishFlush: constants.Z_SYNC_FLUSH }).toString('utf8')).toBe(said);
    }
    writer.end();
    await tick();
    expect(gunzipSync(wire()).toString('utf8')).toBe(said);
    expect(raw.writableEnded).toBe(true);
  });

  it('keeps the window between writes, so a repeated event costs a fraction of the first', async () => {
    const raw = new PassThrough();
    const wire = collect(raw);
    const writer = gzipWriter(raw);
    const event = `event: room.stage_changed\ndata: ${JSON.stringify({ roomId: 'f6a1c2d4-7b3e-4a55-9a0e-2c1d8e4b7f60', stage: 'active', members: [] })}\n\n`;
    writer.write(event);
    await tick();
    const first = wire().length;
    writer.write(event);
    await tick();
    expect(wire().length - first).toBeLessThan(first / 2);
  });

  it('destroys the compressor when the response goes away', async () => {
    const raw = new PassThrough();
    const writer = gzipWriter(raw);
    writer.write('x');
    raw.destroy();
    await tick();
    expect(() => {
      writer.write('y');
    }).not.toThrow();
  });
});

describe('plainWriter', () => {
  it('writes the text as it is and ends the response once', () => {
    const raw = new PassThrough();
    const wire = collect(raw);
    const writer = plainWriter(raw);
    writer.write('event: a\n\n');
    writer.end();
    writer.end();
    expect(wire().toString('utf8')).toBe('event: a\n\n');
    expect(raw.writableEnded).toBe(true);
  });
});
