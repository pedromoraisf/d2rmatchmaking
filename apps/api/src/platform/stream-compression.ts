// Compression of the event stream (stream-budget SBG-04). A client that asks for gzip gets each write of its stream, an
// event or a keep-alive comment, compressed on its own connection and flushed at once, so the client reads it as soon as it is
// written (NFR-01) and the window of earlier writes keeps the ids and keys of the next one small. A `Z_SYNC_FLUSH` keeps that
// window; the default `flush()` is a full flush and forgets it. No compressor is shared between connections, and the body holds
// no secret next to text the requester chose (docs: `.specs/features/stream-budget/measure.md`, BREACH).
import type { Writable } from 'node:stream';
import { constants, createGzip, type Gzip } from 'node:zlib';

/** Whether an `Accept-Encoding` header asks for gzip: the token `gzip` (or `x-gzip`) with a quality above zero. */
export function acceptsGzip(header: string | readonly string[] | undefined): boolean {
  if (header === undefined) {
    return false;
  }
  const value = typeof header === 'string' ? header : header.join(',');
  return value.split(',').some((part) => {
    const [token = '', ...parameters] = part.trim().toLowerCase().split(';');
    if (token.trim() !== 'gzip' && token.trim() !== 'x-gzip') {
      return false;
    }
    const quality = parameters
      .map((parameter) => parameter.trim())
      .find((parameter) => parameter.startsWith('q='));
    return quality === undefined || Number(quality.slice(2)) > 0;
  });
}

/** What a connection writes through: compressed, or straight to the response. */
export interface StreamWriter {
  write(chunk: string): void;
  /** Ends the response after what was written; nothing is written after it. */
  end(): void;
}

/** A writer that compresses with gzip into `raw` and flushes after each write. */
export function gzipWriter(raw: Writable): StreamWriter {
  const gzip: Gzip = createGzip({ level: 6 });
  gzip.pipe(raw);
  // A response that went away takes the compressor with it: nothing is left holding its buffers.
  raw.once('close', () => {
    gzip.destroy();
  });
  gzip.on('error', () => {
    raw.destroy();
  });
  return {
    write(chunk) {
      gzip.write(chunk);
      gzip.flush(constants.Z_SYNC_FLUSH);
    },
    end() {
      gzip.end();
    },
  };
}

/** A writer that writes plain text to `raw`, as the stream always did. */
export function plainWriter(raw: Writable & { readonly writableEnded: boolean }): StreamWriter {
  return {
    write(chunk) {
      raw.write(chunk);
    },
    end() {
      if (!raw.writableEnded) {
        raw.end();
      }
    },
  };
}
