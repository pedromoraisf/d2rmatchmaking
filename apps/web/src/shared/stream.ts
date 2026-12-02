// The site's live stream (ADR 007): one EventSource on /api/v1/stream. Each event arrives under its `type` as the SSE
// name and its JSON as `data`; a malformed event is never shown, and the caller is told its type so it can read its state again.
import { SiteStreamEvent } from '@d2rmm/contracts';

export interface SiteStreamHandlers {
  onOpen(): void;
  onEvent(event: SiteStreamEvent): void;
  /**
   * An event of the contract's list arrived and did not parse: the API and the site disagree on its shape (a deploy in between).
   * `type` is the event's SSE name, one of the contract's, never data. The caller reads its state again (SBG-09).
   */
  onInvalid?(type: string): void;
}

export interface StreamSource {
  addEventListener(type: string, listener: (message: MessageEvent<string>) => void): void;
  close(): void;
}

/** What a site stream is opened with: `rooms` asks for the room list (`rooms=1`, room-list RLS-11, D-09). */
export interface SiteStreamOptions {
  readonly rooms: boolean;
}

export type StreamOpener = (handlers: SiteStreamHandlers, options: SiteStreamOptions) => () => void;

export const STREAM_URL = '/api/v1/stream';
/** The URL of the stream with the room list on (RLU-06): the list is opt-in per stream. */
export const ROOMS_STREAM_URL = `${STREAM_URL}?rooms=1`;
// Every event of the contract's site stream is listened to: a type missing here would never reach the site (CHR-12).
const EVENT_TYPES = SiteStreamEvent.options.map((option) => option.shape.type.value);

function parseEvent(type: string, data: string): SiteStreamEvent | null {
  try {
    return SiteStreamEvent.parse({ type, data: JSON.parse(data) });
  } catch {
    return null;
  }
}

// Returns the close function. Every `open` (the first one and each reconnect) reaches onOpen, so the caller re-reads
// the state the stream may have missed.
export function openSiteStream(
  handlers: SiteStreamHandlers,
  connect: (url: string) => StreamSource = (url) => new EventSource(url),
  options: SiteStreamOptions = { rooms: false },
): () => void {
  const source = connect(options.rooms ? ROOMS_STREAM_URL : STREAM_URL);
  source.addEventListener('open', () => {
    handlers.onOpen();
  });
  for (const type of EVENT_TYPES) {
    source.addEventListener(type, (message) => {
      const event = parseEvent(type, message.data);
      if (event !== null) {
        handlers.onEvent(event);
      } else {
        handlers.onInvalid?.(type);
      }
    });
  }
  return () => {
    source.close();
  };
}
