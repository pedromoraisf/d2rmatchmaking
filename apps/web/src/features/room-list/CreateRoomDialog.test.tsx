import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CharacterView } from '@d2rmm/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApiClient } from '../../shared/api-client.ts';
import { jsonResponse, routeFetch } from '../../test/fake-api.ts';
import { renderInLanguage } from '../../test/render.tsx';
import { createBlock, CreateRoomDialog, type CreateRoomDialogProps } from './CreateRoomDialog.tsx';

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
    { accountId: 'acc-1', characterId: 'c-sorc', joinOrder: 1, role: 'host', class: null, level: null },
  ],
};

function show(
  extra: Partial<CreateRoomDialogProps> = {},
  routes: Record<string, () => Response> = {},
  languages: readonly string[] = ['en-US'],
) {
  const api = routeFetch(routes);
  const onCreated = vi.fn();
  const onClose = vi.fn();
  renderInLanguage(
    <CreateRoomDialog
      open
      onClose={onClose}
      character={SORC}
      agentOnline
      inRoom={false}
      client={createApiClient(api.fetch)}
      onCreated={onCreated}
      {...extra}
    />,
    languages,
  );
  return { api, onCreated, onClose };
}

const create = () => screen.getByRole('button', { name: 'Create' });

async function fill(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('radio', { name: 'Baal' }));
  await user.click(screen.getByRole('radio', { name: 'Hell' }));
}

describe('createBlock', () => {
  const base = { character: SORC, agentOnline: true, inRoom: false };
  it('has no reason for a character that can open a room', () => {
    expect(createBlock(base)).toBeNull();
  });
  it('gives the reasons in the order the API checks them', () => {
    expect(createBlock({ ...base, character: null })).toBe('noCharacter');
    expect(createBlock({ ...base, character: { ...SORC, ladder: null } })).toBe('undeclared');
    expect(createBlock({ ...base, character: { ...SORC, era: null } })).toBe('undeclared');
    expect(createBlock({ ...base, agentOnline: false })).toBe('agentOffline');
    expect(createBlock({ ...base, inRoom: true })).toBe('inRoom');
    expect(createBlock({ character: { ...SORC, ladder: null }, agentOnline: false, inRoom: true })).toBe(
      'undeclared',
    );
    expect(createBlock({ ...base, agentOnline: false, inRoom: true })).toBe('agentOffline');
  });
});

describe('CreateRoomDialog: what it offers', () => {
  it('shows the ladder, core and era of the character read-only', () => {
    show();
    expect(screen.getByRole('dialog', { name: 'Create a room' })).toBeTruthy();
    expect(screen.getByText(/Sorc, Sorceress: Ladder, Softcore, Expansion/)).toBeTruthy();
  });

  it('offers the eight activities and only the unlocked difficulties', () => {
    show({ character: { ...SORC, unlockedDifficulties: ['normal', 'nightmare'] } });
    const activities = screen.getByRole('group', { name: 'Activity' });
    expect(activities.querySelectorAll('input[type="radio"]')).toHaveLength(8);
    expect(screen.getByRole('radio', { name: 'Duel 2v2' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Arena 6' })).toBeTruthy();
    const difficulties = screen.getByRole('group', { name: 'Difficulty' });
    expect(
      [...difficulties.querySelectorAll('label')].map((label) => label.textContent?.trim()),
    ).toStrictEqual(['Normal', 'Nightmare']);
  });

  it('lets the player pick three tags and not a fourth', async () => {
    const user = userEvent.setup();
    show();
    for (const name of ['Teleporter', 'Chill', 'Fast runs']) {
      await user.click(screen.getByRole('checkbox', { name }));
    }
    expect(screen.getByRole('checkbox', { name: 'No leechers' })).toHaveProperty('disabled', true);
    expect(screen.getByRole('checkbox', { name: 'Teleporter' })).toHaveProperty('disabled', false);
    await user.click(screen.getByRole('checkbox', { name: 'Chill' }));
    expect(screen.getByRole('checkbox', { name: 'No leechers' })).toHaveProperty('disabled', false);
  });
});

describe('CreateRoomDialog: Create', () => {
  it('waits for an activity and a difficulty', async () => {
    const user = userEvent.setup();
    show();
    expect(create()).toHaveProperty('disabled', true);
    await user.click(screen.getByRole('radio', { name: 'Baal' }));
    expect(create()).toHaveProperty('disabled', true);
    await user.click(screen.getByRole('radio', { name: 'Hell' }));
    expect(create()).toHaveProperty('disabled', false);
  });

  it('sends the room with its tags and the active character, then reports it', async () => {
    const user = userEvent.setup();
    const { api, onCreated } = show({}, { 'POST /api/v1/rooms': () => jsonResponse(201, ROOM) });
    await fill(user);
    await user.click(screen.getByRole('checkbox', { name: 'Teleporter' }));
    await user.click(screen.getByRole('checkbox', { name: 'Fast runs' }));
    await user.click(create());
    await waitFor(() => expect(onCreated).toHaveBeenCalledOnce());
    expect(JSON.parse(String(api.calls[0]?.init.body))).toStrictEqual({
      activity: 'baal',
      difficulty: 'hell',
      tags: ['teleporter', 'fast-runs'],
      characterId: 'c-sorc',
    });
  });

  it.each([
    [
      'an undeclared character',
      { character: { ...SORC, ladder: null } },
      'Declare the ladder and era on your profile',
    ],
    ['an offline agent', { agentOnline: false }, 'Your agent is offline'],
    ['a player already in a room', { inRoom: true }, 'You are already in a room'],
  ])('is off with its reason for %s', async (_name, change: Partial<CreateRoomDialogProps>, reason) => {
    const user = userEvent.setup();
    show(change);
    expect(screen.getByText(reason)).toBeTruthy();
    if (change.character === undefined) {
      await fill(user);
    }
    expect(create()).toHaveProperty('disabled', true);
    expect(create().getAttribute('aria-describedby')).toBe(screen.getByText(reason).id);
  });

  it.each([
    [
      'too many rooms',
      429,
      { error: 'too-many-rooms' },
      'You opened too many rooms. Wait a few minutes and try again.',
    ],
    [
      'an agent that went offline',
      422,
      { error: 'agent-offline' },
      'Your agent is offline. Open it on this PC and try again.',
    ],
    ['another room', 409, { error: 'already-in-room' }, 'You are already in a room.'],
  ])('keeps the form open and shows the refusal: %s', async (_name, status, body, text) => {
    const user = userEvent.setup();
    const { onCreated } = show({}, { 'POST /api/v1/rooms': () => jsonResponse(status, body) });
    await fill(user);
    await user.click(create());
    expect((await screen.findByRole('alert')).textContent).toBe(text);
    expect(screen.getByRole('dialog', { name: 'Create a room' })).toBeTruthy();
    expect(onCreated).not.toHaveBeenCalled();
  });

  it('shows every reason of a not-fit refusal', async () => {
    const user = userEvent.setup();
    show(
      {},
      {
        'POST /api/v1/rooms': () =>
          jsonResponse(422, { error: 'not-fit', reasons: ['ladder-mismatch', 'era-mismatch'] }),
      },
    );
    await fill(user);
    await user.click(create());
    const alert = await screen.findByRole('alert');
    expect(alert.querySelectorAll('p')).toHaveLength(2);
  });

  it('shows the generic failure when the request does not get through', async () => {
    const user = userEvent.setup();
    show({}, { 'POST /api/v1/rooms': () => jsonResponse(500) });
    await fill(user);
    await user.click(create());
    expect((await screen.findByRole('alert')).textContent).toBe('The room could not be reached. Try again.');
  });
});

describe('CreateRoomDialog: closing, keyboard and language', () => {
  it('closes with Cancel and with Escape and creates nothing', async () => {
    const user = userEvent.setup();
    const { api, onClose } = show();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(api.calls).toHaveLength(0);
  });

  it('creates a room with the keyboard alone', async () => {
    const user = userEvent.setup();
    const { onCreated } = show({}, { 'POST /api/v1/rooms': () => jsonResponse(201, ROOM) });
    // Focus starts on the first activity; arrows choose within a group, Tab moves between groups and buttons.
    expect(screen.getByRole('radio', { name: 'Baal' })).toBe(document.activeElement);
    await user.keyboard(' ');
    await user.tab();
    await user.keyboard('{ArrowRight}{ArrowRight}');
    expect(screen.getByRole('radio', { name: 'Hell', checked: true })).toBeTruthy();
    // Six tags, Cancel, then Create.
    for (let stop = 0; stop < 8; stop += 1) {
      await user.tab();
    }
    expect(create()).toBe(document.activeElement);
    await user.keyboard('{Enter}');
    await waitFor(() => expect(onCreated).toHaveBeenCalledOnce());
  });

  it('is in Portuguese for a pt-BR browser', () => {
    show({}, {}, ['pt-BR']);
    expect(screen.getByRole('dialog', { name: 'Criar uma sala' })).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'Teleporte' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Criar' })).toBeTruthy();
  });
});
