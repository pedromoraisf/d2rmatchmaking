import { cleanup, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import type { CharacterView, RoomRow } from '@d2rmm/contracts';
import { renderInLanguage } from '../../test/render.tsx';
import { RoomListScreen } from './RoomListScreen.tsx';
import type { RoomListState } from './room-list-state.ts';

afterEach(cleanup);

const id = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const row = (n: number, over: Partial<RoomRow> = {}): RoomRow => ({
  id: id(n),
  origin: 'platform',
  gameName: `mmbaalhell-${String(n)}`,
  activity: 'baal',
  difficulty: 'hell',
  ladder: 'ladder',
  core: 'softcore',
  era: 'lod',
  stage: 'created',
  members: 3,
  capacity: 8,
  tags: [],
  ...over,
});
const ana: CharacterView = {
  id: id(50),
  name: 'Vukvuka',
  class: 'sorceress',
  level: 80,
  hardcore: false,
  unlockedDifficulties: ['normal', 'nightmare', 'hell'],
  ladder: 'ladder',
  era: 'lod',
  readAt: '2026-11-29T10:00:00.000Z',
};
const DUEL: Partial<RoomRow> = { activity: 'duel1v1', stage: 'active', members: 1, capacity: 2 };
const HARDCORE: Partial<RoomRow> = { core: 'hardcore' };
const MISMATCH: Partial<RoomRow> = { core: 'hardcore', era: 'rotw' };
const list = (...rooms: RoomRow[]): RoomListState => ({ seq: 1, rooms });

describe('RoomListScreen rows (RLU-02, RLU-04)', () => {
  it('shows the origin, name, facts, stage and party of a room', () => {
    renderInLanguage(<RoomListScreen list={list(row(1))} characters={[ana]} />);
    const rowEl = screen.getByRole('row', { name: /mmbaalhell-1/ });
    for (const text of [
      'D2RMM room',
      'mmbaalhell-1',
      'Baal',
      'Hell',
      'Ladder',
      'Softcore',
      'Expansion',
      'Created',
      '3 / 8',
    ]) {
      expect(within(rowEl).getByText(text)).toBeTruthy();
    }
    expect(within(rowEl).getByRole('img', { name: '3 of 8 players' })).toBeTruthy();
  });

  it('says a full room is full and a started duel does not accept a join now', () => {
    renderInLanguage(<RoomListScreen list={list(row(1, { members: 8 }), row(2, DUEL))} characters={[ana]} />);
    expect(within(screen.getByRole('row', { name: /mmbaalhell-1/ })).getByText('Full')).toBeTruthy();
    expect(
      within(screen.getByRole('row', { name: /mmbaalhell-2/ })).getByText('Not joinable now'),
    ).toBeTruthy();
  });

  it('says whether the character fits, and why not', () => {
    renderInLanguage(<RoomListScreen list={list(row(1), row(2, MISMATCH))} characters={[ana]} />);
    expect(
      within(screen.getByRole('row', { name: /mmbaalhell-1/ })).getByText('Your character fits'),
    ).toBeTruthy();
    expect(
      within(screen.getByRole('row', { name: /mmbaalhell-2/ })).getByText(
        'Your character does not fit: another ladder or mode, another era',
      ),
    ).toBeTruthy();
  });

  it('shows no fit without a character, and says why', () => {
    renderInLanguage(<RoomListScreen list={list(row(1))} characters={[]} />);
    expect(screen.queryByText('Your character fits')).toBeNull();
    expect(screen.getByText(/No character read yet/)).toBeTruthy();
  });
});

describe('RoomListScreen filters (RLU-03)', () => {
  const rooms = list(
    row(1),
    row(2, { activity: 'chaos', difficulty: 'nightmare' }),
    row(3, { core: 'hardcore' }),
    row(4, { members: 8 }),
  );

  it('narrows the list by activity and difficulty together', async () => {
    const user = userEvent.setup();
    renderInLanguage(<RoomListScreen list={rooms} characters={[ana]} />);
    await user.selectOptions(screen.getByLabelText('Activity'), 'baal');
    await user.selectOptions(screen.getByLabelText('Difficulty'), 'hell');
    expect(screen.queryByRole('row', { name: /mmbaalhell-2/ })).toBeNull();
    expect(screen.getAllByRole('row', { name: /mmbaalhell-/ })).toHaveLength(3);
  });

  it('keeps only rooms with a free slot', async () => {
    const user = userEvent.setup();
    renderInLanguage(<RoomListScreen list={rooms} characters={[ana]} />);
    await user.click(screen.getByRole('switch', { name: 'Only rooms with a free slot' }));
    expect(screen.queryByRole('row', { name: /mmbaalhell-4/ })).toBeNull();
    expect(screen.getAllByRole('row', { name: /mmbaalhell-/ })).toHaveLength(3);
  });

  it('keeps only the rooms the character can join', async () => {
    const user = userEvent.setup();
    renderInLanguage(<RoomListScreen list={rooms} characters={[ana]} />);
    await user.click(screen.getByRole('switch', { name: 'Only rooms my character can join' }));
    expect(
      screen.getAllByRole('row', { name: /mmbaalhell-|mmbaalhell/ }).map((r) => r.textContent),
    ).toHaveLength(2);
    expect(screen.queryByRole('row', { name: /mmbaalhell-3/ })).toBeNull();
  });

  it('clears every filter', async () => {
    const user = userEvent.setup();
    renderInLanguage(<RoomListScreen list={rooms} characters={[ana]} />);
    await user.selectOptions(screen.getByLabelText('Activity'), 'chaos');
    expect(screen.getAllByRole('row', { name: /mmbaalhell-/ })).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.getAllByRole('row', { name: /mmbaalhell-/ })).toHaveLength(4);
  });

  it('counts rooms and players of what matches', async () => {
    const user = userEvent.setup();
    renderInLanguage(<RoomListScreen list={rooms} characters={[ana]} />);
    expect(screen.getByText('4 rooms · 17 players inside')).toBeTruthy();
    await user.selectOptions(screen.getByLabelText('Activity'), 'chaos');
    expect(screen.getByText('1 rooms · 3 players inside')).toBeTruthy();
  });
});

describe('RoomListScreen keyboard (RLU-08)', () => {
  it('reaches every filter and the table with Tab, and the table is a labelled region', async () => {
    const user = userEvent.setup();
    renderInLanguage(<RoomListScreen list={list(row(1))} characters={[ana]} />);
    const stops = [
      'Play as',
      'Origin',
      'Activity',
      'Difficulty',
      'Ladder',
      'Mode',
      'Only rooms with a free slot',
      'Only rooms my character can join',
      'Clear',
    ];
    for (const name of stops) {
      await user.tab();
      expect(document.activeElement).toBe(
        document.activeElement?.tagName === 'SELECT'
          ? screen.getByLabelText(name)
          : screen.getByRole(name === 'Clear' ? 'button' : 'switch', { name }),
      );
    }
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('region', { name: 'Room list' }));
  });
});

describe('RoomListScreen language (RLU-07)', () => {
  it('speaks Portuguese', () => {
    renderInLanguage(<RoomListScreen list={list(row(1, HARDCORE))} characters={[ana]} />, ['pt-BR']);
    expect(screen.getByRole('heading', { name: 'Salas abertas' })).toBeTruthy();
    expect(screen.getByLabelText('Dificuldade')).toBeTruthy();
    expect(screen.getByText('Só salas com vaga livre')).toBeTruthy();
    expect(screen.getAllByText('Sala D2RMM').length).toBeGreaterThan(0);
    expect(screen.getByText(/Seu personagem não se encaixa/)).toBeTruthy();
  });
});

describe('RoomListScreen ended-room notice (ERL-02)', () => {
  it('says the player has no open room when told so, as a polite status', () => {
    renderInLanguage(<RoomListScreen list={list(row(1))} characters={[ana]} endedNotice />);
    const notice = screen.getByRole('status', { name: '' });
    expect(notice.textContent).toBe(
      'You have no open room: your last room has ended. Join a room from the list, create one or use quick match.',
    );
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says it in Portuguese', () => {
    renderInLanguage(<RoomListScreen list={list(row(1))} characters={[ana]} endedNotice />, ['pt-BR']);
    expect(screen.getByText(/Você não tem sala aberta: sua última sala foi encerrada/)).toBeTruthy();
  });

  it('shows no notice without the prop', () => {
    renderInLanguage(<RoomListScreen list={list(row(1))} characters={[ana]} />);
    expect(screen.queryByText(/You have no open room/)).toBeNull();
  });
});

describe('RoomListScreen ended-room notice (ERL-02)', () => {
  it('says the player has no open room when told so, as a polite status', () => {
    renderInLanguage(<RoomListScreen list={list(row(1))} characters={[ana]} endedNotice />);
    const notice = screen.getByText(
      'You have no open room: your last room has ended. Join a room from the list, create one or use quick match.',
    );
    expect(notice.getAttribute('role')).toBe('status');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says it in Portuguese', () => {
    renderInLanguage(<RoomListScreen list={list(row(1))} characters={[ana]} endedNotice />, ['pt-BR']);
    expect(screen.getByText(/Você não tem sala aberta: sua última sala foi encerrada/)).toBeTruthy();
  });

  it('shows no notice without the prop', () => {
    renderInLanguage(<RoomListScreen list={list(row(1))} characters={[ana]} />);
    expect(screen.queryByText(/You have no open room/)).toBeNull();
  });
});
