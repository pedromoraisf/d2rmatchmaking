// The site's only way to call the API: same origin, through the /api/* Pages Function (ADR 012, AWS-29). Every POST
// carries a JSON body and the JSON content type. A 401 is `unauthenticated`, so the site shows its signed-out view.
import {
  AgentView,
  ConfigResponse,
  JoinQueueResponse,
  MeResponse,
  MyCharactersResponse,
  MyQueueTicketResponse,
  ReadyCheckView,
  RoomView,
} from '@d2rmm/contracts';
import { QueueRefusal } from '@d2rmm/contracts';
import type { DeclareCharacterRequest, JoinQueueRequest, QueueRefusalCode, Region } from '@d2rmm/contracts';

export interface Parser<T> {
  parse(input: unknown): T;
}

/** `refused`: the queue answered 409 or 422 with the reason in `refusal` (QUE-03 … QUE-06). */
export type ApiFailure =
  'unauthenticated' | 'not-found' | 'invalid' | 'rate-limited' | 'refused' | 'waking' | 'failed';
export type ApiResult<T> =
  | { ok: true; value: T }
  | { ok: false; failure: ApiFailure; refusal?: QueueRefusalCode; secondsLeft?: number };
export type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

type Sent = { ok: true; response: Response } | { ok: false; failure: ApiFailure };

const API_PREFIX = '/api';

function failureFor(status: number): ApiFailure {
  switch (status) {
    case 400:
      return 'invalid';
    case 401:
      return 'unauthenticated';
    case 404:
      return 'not-found';
    case 429:
      return 'rate-limited';
    case 502:
    case 503:
      return 'waking';
    default:
      return 'failed';
  }
}

export interface ApiClient {
  /** The signal, when given, aborts the request (the wake retry gives each attempt a timeout, DLP-07). */
  config(signal?: AbortSignal): Promise<ApiResult<ConfigResponse>>;
  me(): Promise<ApiResult<MeResponse>>;
  testLogin(name: string): Promise<ApiResult<void>>;
  /** Exchanges the one-use code of a preview's Battle.net sign-in for the session cookie of this address (PSI-04). */
  previewExchange(code: string): Promise<ApiResult<MeResponse>>;
  signOut(): Promise<ApiResult<void>>;
  matchFormed(): Promise<ApiResult<void>>;
  myRoom(): Promise<ApiResult<RoomView>>;
  myAgent(): Promise<ApiResult<AgentView>>;
  myCharacters(): Promise<ApiResult<MyCharactersResponse>>;
  pair(code: string): Promise<ApiResult<void>>;
  revokeAgent(agentId: string): Promise<ApiResult<void>>;
  declareCharacter(characterId: string, body: DeclareCharacterRequest): Promise<ApiResult<void>>;
  /** The player's region, set from the profile (PRF-11). */
  setRegion(region: Region): Promise<ApiResult<void>>;
  myQueueTicket(): Promise<ApiResult<MyQueueTicketResponse>>;
  /** The id of the ticket the API made, or null when the answer was 2xx but its body did not parse: the join happened (SBG-09). */
  joinQueue(body: JoinQueueRequest): Promise<ApiResult<{ readonly id: string | null }>>;
  leaveQueue(ticketId: string): Promise<ApiResult<void>>;
  acceptReadyCheck(checkId: string): Promise<ApiResult<void>>;
  /** The account's open ready check, or null when it is in none (RDY-11: the API answers 204). */
  myReadyCheck(): Promise<ApiResult<ReadyCheckView | null>>;
  declineReadyCheck(checkId: string): Promise<ApiResult<void>>;
  /** The host opens the next run of an active room (LBR-06). */
  openNextRun(roomId: string): Promise<ApiResult<void>>;
  /** The player leaves the room (LBR-07). */
  leaveRoom(roomId: string): Promise<ApiResult<void>>;
  /** The host closes the room (LBR-09). */
  closeRoom(roomId: string): Promise<ApiResult<void>>;
}

export function createApiClient(fetcher: Fetcher = (url, init) => fetch(url, init)): ApiClient {
  /** The raw answer of a request, or null when the request never reached the API. */
  async function transmit(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH',
    path: string,
    body?: unknown,
    signal?: AbortSignal,
  ): Promise<Response | null> {
    const url = `${API_PREFIX}${path}`;
    let response: Response;
    try {
      // Every write carries a JSON body (an empty object when there is nothing to send): the API's same-origin guard
      // needs the JSON content type on every non-GET request.
      response =
        method === 'GET'
          ? await fetcher(url, signal === undefined ? { method } : { method, signal })
          : await fetcher(url, {
              method,
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(body ?? {}),
            });
    } catch {
      return null;
    }
    return response;
  }

  async function send(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH',
    path: string,
    body?: unknown,
    signal?: AbortSignal,
  ): Promise<Sent> {
    const response = await transmit(method, path, body, signal);
    if (response === null) {
      return { ok: false, failure: 'failed' };
    }
    return response.ok ? { ok: true, response } : { ok: false, failure: failureFor(response.status) };
  }

  async function read<T>(path: string, parser: Parser<T>, signal?: AbortSignal): Promise<ApiResult<T>> {
    const sent = await send('GET', path, undefined, signal);
    if (!sent.ok) {
      return sent;
    }
    try {
      return { ok: true, value: parser.parse(await sent.response.json()) };
    } catch {
      return { ok: false, failure: 'failed' };
    }
  }

  async function write(
    path: string,
    body: unknown,
    method: 'POST' | 'PUT' | 'DELETE' | 'PATCH' = 'POST',
  ): Promise<ApiResult<void>> {
    const sent = await send(method, path, body);
    return sent.ok ? { ok: true, value: undefined } : sent;
  }

  async function exchange(code: string): Promise<ApiResult<MeResponse>> {
    const sent = await send('POST', '/v1/auth/bnet/preview-exchange', { code });
    if (!sent.ok) {
      return sent;
    }
    try {
      return { ok: true, value: MeResponse.parse(await sent.response.json()) };
    } catch {
      return { ok: false, failure: 'failed' };
    }
  }

  // A refusal (409 or 422) is not a failure of the request: its reason is the code the site translates (QUE-15).
  async function joinQueue(body: JoinQueueRequest): Promise<ApiResult<{ readonly id: string | null }>> {
    const response = await transmit('POST', '/v1/queue/tickets', body);
    if (response === null) {
      return { ok: false, failure: 'failed' };
    }
    if (response.ok) {
      // A 2xx is a join: the ticket exists. A body the site cannot parse (a deploy changed its shape) costs the id, not the join; the
      // caller reads the ticket again either way (SBG-05, SBG-09).
      try {
        return { ok: true, value: { id: JoinQueueResponse.parse(await response.json()).id } };
      } catch {
        return { ok: true, value: { id: null } };
      }
    }
    if (response.status === 409 || response.status === 422) {
      try {
        const reason = QueueRefusal.safeParse(await response.json());
        if (reason.success) {
          // A ready-check penalty carries the whole seconds left (RDY-05); the other refusals have none.
          return {
            ok: false,
            failure: 'refused',
            refusal: reason.data.error,
            ...(reason.data.secondsLeft === undefined ? {} : { secondsLeft: reason.data.secondsLeft }),
          };
        }
      } catch {
        return { ok: false, failure: 'failed' };
      }
    }
    return { ok: false, failure: failureFor(response.status) };
  }

  // A 204 is "no open check" (RDY-11): a successful answer with no body.
  async function myReadyCheck(): Promise<ApiResult<ReadyCheckView | null>> {
    const sent = await send('GET', '/v1/ready-checks/me');
    if (!sent.ok) {
      return sent;
    }
    if (sent.response.status === 204) {
      return { ok: true, value: null };
    }
    try {
      return { ok: true, value: ReadyCheckView.parse(await sent.response.json()) };
    } catch {
      return { ok: false, failure: 'failed' };
    }
  }

  return {
    config: (signal) => read('/v1/config', ConfigResponse, signal),
    me: () => read('/v1/me', MeResponse),
    testLogin: (name) => write('/v1/auth/test-login', { name }),
    previewExchange: (code) => exchange(code),
    signOut: () => write('/v1/auth/logout', {}),
    matchFormed: () => write('/v1/staging/match-formed', {}),
    myRoom: () => read('/v1/me/room', RoomView),
    myAgent: () => read('/v1/agents/me', AgentView),
    myCharacters: () => read('/v1/me/characters', MyCharactersResponse),
    pair: (code) => write('/v1/agents/pair', { code }),
    revokeAgent: (agentId) => write(`/v1/agents/${encodeURIComponent(agentId)}`, {}, 'DELETE'),
    declareCharacter: (characterId, body) =>
      write(`/v1/me/characters/${encodeURIComponent(characterId)}`, body, 'PATCH'),
    setRegion: (region) => write('/v1/me/region', { region }, 'PUT'),
    myQueueTicket: () => read('/v1/queue/tickets/me', MyQueueTicketResponse),
    joinQueue: (body) => joinQueue(body),
    leaveQueue: (ticketId) => write(`/v1/queue/tickets/${encodeURIComponent(ticketId)}`, {}, 'DELETE'),
    acceptReadyCheck: (checkId) => write(`/v1/ready-checks/${encodeURIComponent(checkId)}/accept`, {}),
    myReadyCheck: () => myReadyCheck(),
    declineReadyCheck: (checkId) => write(`/v1/ready-checks/${encodeURIComponent(checkId)}/decline`, {}),
    openNextRun: (roomId) => write(`/v1/lobby-rooms/${encodeURIComponent(roomId)}/runs`, {}),
    leaveRoom: (roomId) => write(`/v1/lobby-rooms/${encodeURIComponent(roomId)}/leave`, {}),
    closeRoom: (roomId) => write(`/v1/lobby-rooms/${encodeURIComponent(roomId)}/close`, {}),
  };
}
