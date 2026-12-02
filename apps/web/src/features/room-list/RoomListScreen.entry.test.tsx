// Creating and joining on the list screen (OPW-01, OPW-03, OPW-05): the head's call, the empty state's call and the Join column
// exist only when the page gives the screen what entering a room needs.
import { cleanup, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CharacterView, RoomRow } from '@d2rmm/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApiClient } from '../../shared/api-client.ts';
import { routeFetch } from '../../test/fake-api.ts';
import { renderInLanguage } from '../../test/render.tsx';
import { RoomListScreen } from './RoomListScreen.tsx';
import type { RoomListState } from './room-list-state.ts';

afterEach(cleanup);

const ANA: CharacterView = {
  id: 'c-ana',
  name: 'Vukvuka',
  class: 'sorceress',
  level: 80,
  hardcore: false,
  unlockedDifficulties: ['normal', 'nightmare', 'hell'],
  ladder: 'ladder',
  era: 'lod',
  readAt: '2026-11-29T10:00:00.000Z',
};
const ROW: RoomRow = {
  id: 'r-1',
  origin: 'platform',
  gameName: 'mmbaalhell-1',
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
const entry = () => ({
  client: createApiClient(routeFetch({}).fetch),
  agentOnline: true,
  inRoom: false,
  onEntered: vi.fn(),
});
const list = (...rooms: RoomRow[]): RoomListState => ({ seq: 1, rooms });

describe('RoomListScreen with room entry', () => {
  it('has no Create button and no Join column without it', () => {
    renderInLanguage(<RoomListScreen list={list(ROW)} characters={[ANA]} />);
    expect(screen.queryByRole('button', { name: 'Create a room' })).toBeNull();
    expect(screen.queryByRole('columnheader', { name: 'Join' })).toBeNull();
  });

  it('has the head button and the Join column with it', () => {
    renderInLanguage(<RoomListScreen list={list(ROW)} characters={[ANA]} entry={entry()} />);
    expect(screen.getByRole('button', { name: 'Create a room' })).toHaveProperty('disabled', false);
    expect(screen.getByRole('columnheader', { name: 'Join' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Join mmbaalhell-1' })).toBeTruthy();
  });

  it('opens the form from the head button and closes it with Escape', async () => {
    const user = userEvent.setup();
    renderInLanguage(<RoomListScreen list={list(ROW)} characters={[ANA]} entry={entry()} />);
    await user.click(screen.getByRole('button', { name: 'Create a room' }));
    expect(screen.getByRole('dialog', { name: 'Create a room' })).toBeTruthy();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('enables the empty state call, as its only Create button, and opens the form from it', async () => {
    const user = userEvent.setup();
    renderInLanguage(<RoomListScreen list={list()} characters={[ANA]} entry={entry()} />);
    // The empty state carries the call; the head's button is for a list that has rooms.
    const call = screen.getByRole('button', { name: 'Create a room' });
    expect(call).toHaveProperty('disabled', false);
    await user.click(call);
    expect(screen.getByRole('dialog', { name: 'Create a room' })).toBeTruthy();
  });

  it('keeps the empty state call disabled without it', () => {
    renderInLanguage(<RoomListScreen list={list()} characters={[ANA]} />);
    expect(screen.getByRole('button', { name: 'Create a room' })).toHaveProperty('disabled', true);
  });
});
