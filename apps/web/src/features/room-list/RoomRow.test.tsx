import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CharacterView, RoomRow as RoomRowFacts } from '@d2rmm/contracts';
import { TableBox } from '@d2rmm/design-system';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApiClient } from '../../shared/api-client.ts';
import { jsonResponse, routeFetch } from '../../test/fake-api.ts';
import { renderInLanguage } from '../../test/render.tsx';
import type { JoinCellProps } from './JoinCell.tsx';
import { RoomRow } from './RoomRow.tsx';
import { entriesOf } from './room-list-state.ts';

afterEach(cleanup);

const SORC: CharacterView = {
  id: 'c-sorc',
  name: 'Sorc',
  class: 'sorceress',
  level: 80,
  hardcore: false,
  ladder: 'ladder',
  era: 'lod',
  unlockedDifficulties: ['normal', 'nightmare', 'hell'],
  readAt: '2026-11-10T12:00:00.000Z',
};

const FACTS: RoomRowFacts = {
  id: 'r-1',
  origin: 'platform',
  gameName: 'mmbaalh-1',
  activity: 'baal',
  difficulty: 'hell',
  ladder: 'ladder',
  core: 'softcore',
  era: 'lod',
  stage: 'created',
  members: 3,
  capacity: 8,
  tags: [],
};

const ROOM = {
  roomId: 'r-1',
  mode: 'leveling',
  activity: 'baal',
  difficulty: 'hell',
  stage: 'awaiting_host',
  run: 1,
  expectedGameName: 'mmbaalh-1',
  password: '',
  you: 'acc-1',
  runs: [{ run: 1, gameName: 'mmbaalh-1', openedAt: '2026-11-01T10:00:00.000Z' }],
  nextGameName: 'mmbaalh-2',
  openedAt: '2026-11-01T10:00:00.000Z',
  expiresAt: null,
  serverNow: '2026-11-01T10:00:00.000Z',
  members: [
    { accountId: 'acc-1', characterId: 'c-sorc', joinOrder: 2, role: 'member', class: null, level: null },
  ],
};

function show(
  over: Partial<RoomRowFacts> = {},
  account: Partial<Pick<JoinCellProps, 'character' | 'agentOnline' | 'inRoom'>> = {},
  routes: Record<string, () => Response> = {},
  withJoin = true,
  languages: readonly string[] = ['en-US'],
) {
  const api = routeFetch(routes);
  const onJoined = vi.fn();
  const character = account.character === undefined ? SORC : account.character;
  const [entry] = entriesOf([{ ...FACTS, ...over }], character);
  if (entry === undefined) {
    throw new Error('no entry');
  }
  renderInLanguage(
    <TableBox label={LABEL} columns={5} head={null}>
      <RoomRow
        entry={entry}
        {...(withJoin
          ? {
              join: {
                character,
                agentOnline: account.agentOnline ?? true,
                inRoom: account.inRoom ?? false,
                client: createApiClient(api.fetch),
                onJoined,
              },
            }
          : {})}
      />
    </TableBox>,
    languages,
  );
  return { api, onJoined };
}

const LABEL = 'Rooms';
/** The reason text the button is described by. */
const reasonOf = (button: HTMLElement): string | null =>
  document.getElementById(button.getAttribute('aria-describedby') ?? '')?.textContent ?? null;
const joinButton = () => screen.getByRole('button', { name: /Join|Entrar/ });

describe('RoomRow: tags (OPW-04)', () => {
  it('shows the tags of a room, in the room language', () => {
    show({ tags: ['teleporter', 'chill'] });
    const tags = screen.getByRole('list', { name: 'Tags' });
    expect(
      within(tags)
        .getAllByRole('listitem')
        .map((tag) => tag.textContent),
    ).toStrictEqual(['Teleporter', 'Chill']);
  });

  it('shows no tag list for a room without tags', () => {
    show();
    expect(screen.queryByRole('list', { name: 'Tags' })).toBeNull();
  });

  it('words the tags in Portuguese', () => {
    show({ tags: ['no-leechers'] }, {}, {}, true, ['pt-BR']);
    expect(screen.getByText('Sem leechers')).toBeTruthy();
  });
});

describe('RoomRow: the Join column (OPW-03)', () => {
  it('has no Join action without the join props', () => {
    show({}, {}, {}, false);
    expect(screen.queryByRole('button', { name: /Join/ })).toBeNull();
  });

  it('offers Join, named by the room, when the row fits and takes a join', () => {
    show();
    expect(screen.getByRole('button', { name: 'Join mmbaalh-1' })).toHaveProperty('disabled', false);
  });

  it.each([
    ['a full room', { members: 8 }, {}, 'Full'],
    [
      'a PvP room that started',
      { activity: 'duel1v1', stage: 'active', members: 1, capacity: 2 },
      {},
      'Already started',
    ],
    ['a room of another ladder', { ladder: 'non-ladder' }, {}, 'Different ladder'],
    ['a room of another era', { era: 'rotw' }, {}, 'Different era'],
    ['an offline agent', {}, { agentOnline: false }, 'Your agent is offline'],
    ['a player already in a room', {}, { inRoom: true }, 'You are already in a room'],
    ['no character', {}, { character: null }, 'Read a character first'],
  ] as const)('is off with its reason for %s', (_name, over, account, reason) => {
    show({ ...over }, { ...account });
    const button = joinButton();
    expect(button).toHaveProperty('disabled', true);
    expect(reasonOf(button)).toBe(reason);
  });

  it('joins with the active character and reports the room', async () => {
    const user = userEvent.setup();
    const { api, onJoined } = show({}, {}, { 'POST /api/v1/rooms/r-1/join': () => jsonResponse(200, ROOM) });
    await user.click(joinButton());
    await waitFor(() => expect(onJoined).toHaveBeenCalledOnce());
    expect(JSON.parse(String(api.calls[0]?.init.body))).toStrictEqual({ characterId: 'c-sorc' });
  });

  it.each([
    ['a room that filled up', 409, { error: 'room-full' }, 'This room is full.'],
    ['a room that is gone', 404, { error: 'room-not-found' }, 'This room is no longer listed.'],
    [
      'an agent that went offline',
      422,
      { error: 'agent-offline' },
      'Your agent is offline. Open it on this PC and try again.',
    ],
  ])('shows the refusal on the row and keeps the list: %s', async (_name, status, body, text) => {
    const user = userEvent.setup();
    const { onJoined } = show({}, {}, { 'POST /api/v1/rooms/r-1/join': () => jsonResponse(status, body) });
    await user.click(joinButton());
    expect((await screen.findByRole('alert')).textContent).toBe(text);
    expect(onJoined).not.toHaveBeenCalled();
    expect(joinButton()).toHaveProperty('disabled', false);
  });

  it('shows the generic failure when the request does not get through', async () => {
    const user = userEvent.setup();
    show({}, {}, { 'POST /api/v1/rooms/r-1/join': () => jsonResponse(500) });
    await user.click(joinButton());
    expect((await screen.findByRole('alert')).textContent).toBe('The room could not be reached. Try again.');
  });

  it('is reached and operated from the keyboard', async () => {
    const user = userEvent.setup();
    const { onJoined } = show({}, {}, { 'POST /api/v1/rooms/r-1/join': () => jsonResponse(200, ROOM) });
    joinButton().focus();
    expect(joinButton()).toBe(document.activeElement);
    await user.keyboard('{Enter}');
    await waitFor(() => expect(onJoined).toHaveBeenCalledOnce());
  });

  it('is in Portuguese for a pt-BR browser', () => {
    show({ members: 8 }, {}, {}, true, ['pt-BR']);
    expect(screen.getByRole('button', { name: 'Entrar em mmbaalh-1' })).toBeTruthy();
    expect(reasonOf(screen.getByRole('button', { name: 'Entrar em mmbaalh-1' }))).toBe('Cheia');
  });
});
