import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CharacterView, QueueTicketView } from '@d2rmm/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApiClient } from '../../shared/api-client.ts';
import { jsonResponse, routeFetch } from '../../test/fake-api.ts';
import { renderInLanguage } from '../../test/render.tsx';
import { QuickMatchDialog, type QuickMatchDialogProps } from './QuickMatchDialog.tsx';
import type { QuickMatchFilters } from './quick-match-request.ts';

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

const TICKET: QueueTicketView = {
  id: 'q-1',
  status: 'waiting',
  mode: 'leveling',
  options: {
    mode: 'leveling',
    characterId: 'c-sorc',
    difficulty: 'hell',
    region: 'americas',
    activity: 'baal',
    role: 'teleporter',
    minLevel: 70,
  },
  joinedAt: '2026-11-10T12:00:00.000Z',
  band: null,
  poolSize: 1,
};

const REGION = 'americas' as const;
const BAAL_HELL: QuickMatchFilters = { activity: 'baal', difficulty: 'hell' };

function show(
  filters: QuickMatchFilters,
  routes: Record<string, () => Response> = {},
  extra: Partial<QuickMatchDialogProps> = {},
  languages: readonly string[] = ['en-US'],
) {
  const api = routeFetch(routes);
  const onJoined = vi.fn();
  const onClose = vi.fn();
  renderInLanguage(
    <QuickMatchDialog
      open
      onClose={onClose}
      filters={filters}
      character={SORC}
      region={REGION}
      client={createApiClient(api.fetch)}
      onJoined={onJoined}
      {...extra}
    />,
    languages,
  );
  return { api, onJoined, onClose };
}

const search = () => screen.getByRole('button', { name: 'Search' });

describe('QuickMatchDialog: what it asks', () => {
  it('shows the filters and the character read-only and asks the role and the minimum level only', () => {
    show(BAAL_HELL);
    expect(screen.getByRole('dialog', { name: 'Quick match' })).toBeTruthy();
    expect(screen.getByText(/Sorc, Sorceress, level 80/)).toBeTruthy();
    expect(screen.getByText(/Baal/)).toBeTruthy();
    expect(screen.getByText(/Hell/)).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Role' })).toBeTruthy();
    expect(screen.getByRole('spinbutton', { name: /Minimum level/ })).toHaveProperty('value', '70');
    expect(screen.queryByRole('group', { name: 'Activity' })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Difficulty' })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Format' })).toBeNull();
  });

  it('asks the format and the rules for PvP', () => {
    show({ activity: 'pvp', difficulty: 'hell' });
    expect(screen.getByRole('group', { name: 'Format' })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Rules' })).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Role' })).toBeNull();
    expect(search()).toHaveProperty('disabled', true);
  });

  it('asks the activity and the difficulty when both filters are open, then the mode questions', async () => {
    const user = userEvent.setup();
    show({ activity: null, difficulty: null });
    expect(screen.getByRole('group', { name: 'Activity' })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Difficulty' })).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Role' })).toBeNull();
    await user.click(screen.getByRole('radio', { name: 'Baal' }));
    expect(screen.getByRole('group', { name: 'Role' })).toBeTruthy();
  });

  it('disables a locked difficulty and says why', () => {
    renderLocked();
    const hell = screen.getByRole('radio', { name: /Hell/ });
    expect(hell).toHaveProperty('disabled', true);
    expect(hell.closest('label')?.textContent).toContain('Locked on this character');
  });

  it('resets the minimum level to the floor of a new difficulty', async () => {
    const user = userEvent.setup();
    show({ activity: 'baal', difficulty: null });
    await user.click(screen.getByRole('radio', { name: 'Hell' }));
    const level = screen.getByRole('spinbutton', { name: /Minimum level/ });
    expect(level).toHaveProperty('value', '70');
    await user.clear(level);
    await user.type(level, '75');
    await user.click(screen.getByRole('radio', { name: 'Nightmare' }));
    expect(screen.getByRole('spinbutton', { name: /Minimum level/ })).toHaveProperty('value', '40');
  });
});

function renderLocked() {
  show(
    { activity: 'baal', difficulty: null },
    {},
    { character: { ...SORC, unlockedDifficulties: ['normal', 'nightmare'] } },
  );
}

describe('QuickMatchDialog: Search', () => {
  it('waits for every answer, then sends the ticket with the player region', async () => {
    const user = userEvent.setup();
    const { api, onJoined } = show(BAAL_HELL, {
      'POST /api/v1/queue/tickets': () => jsonResponse(201, TICKET),
    });
    expect(search()).toHaveProperty('disabled', true);
    await user.click(screen.getByRole('radio', { name: 'Teleporter' }));
    expect(search()).toHaveProperty('disabled', false);
    await user.click(search());
    await waitFor(() => expect(onJoined).toHaveBeenCalledWith(TICKET));
    expect(JSON.parse(String(api.calls[0]?.init.body))).toStrictEqual({
      mode: 'leveling',
      characterId: 'c-sorc',
      difficulty: 'hell',
      region: 'americas',
      activity: 'baal',
      role: 'teleporter',
      minLevel: 70,
    });
  });

  it('keeps Search off under the floor and shows the reason', async () => {
    const user = userEvent.setup();
    show(BAAL_HELL);
    await user.click(screen.getByRole('radio', { name: 'Killer' }));
    const level = screen.getByRole('spinbutton', { name: /Minimum level/ });
    await user.clear(level);
    await user.type(level, '69');
    expect(search()).toHaveProperty('disabled', true);
    expect(screen.getByText('The minimum level is under the level for this difficulty')).toBeTruthy();
  });

  it('stays closed to a character that cannot queue, with the reason', () => {
    show(BAAL_HELL, {}, { character: { ...SORC, era: null } });
    expect(search()).toHaveProperty('disabled', true);
    expect(screen.getByText('Declare ladder and era to queue with this character')).toBeTruthy();
  });

  it.each([
    ['pool full', 409, { error: 'queue-full' }, 'This queue is full right now. Try again in a little while.'],
    [
      'agent offline',
      409,
      { error: 'agent-offline' },
      'Your agent is offline. Open it on this PC and try again.',
    ],
    ['already queued', 409, { error: 'already-queued' }, 'You already have a ticket in the queue.'],
    [
      'a penalty',
      409,
      { error: 'ready-check-penalty', secondsLeft: 125 },
      'You did not answer a ready check. You can queue again in 2:05.',
    ],
  ])('keeps the step open and shows the refusal: %s', async (_name, status, body, text) => {
    const user = userEvent.setup();
    const { onJoined } = show(BAAL_HELL, { 'POST /api/v1/queue/tickets': () => jsonResponse(status, body) });
    await user.click(screen.getByRole('radio', { name: 'Teleporter' }));
    await user.click(search());
    expect((await screen.findByRole('alert')).textContent).toBe(text);
    expect(screen.getByRole('dialog', { name: 'Quick match' })).toBeTruthy();
    expect(onJoined).not.toHaveBeenCalled();
  });

  it('shows the generic failure when the request does not get through', async () => {
    const user = userEvent.setup();
    show(BAAL_HELL, { 'POST /api/v1/queue/tickets': () => jsonResponse(500) });
    await user.click(screen.getByRole('radio', { name: 'Teleporter' }));
    await user.click(search());
    expect((await screen.findByRole('alert')).textContent).toBe(
      'The queue did not accept the request. Try again.',
    );
  });
});

describe('QuickMatchDialog: closing and keyboard', () => {
  it('closes with Cancel and with Escape and queues nothing', async () => {
    const user = userEvent.setup();
    const { api, onClose } = show(BAAL_HELL);
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(api.calls).toHaveLength(0);
  });

  it('is reachable and answerable with the keyboard alone', async () => {
    const user = userEvent.setup();
    const { onJoined } = show(BAAL_HELL, { 'POST /api/v1/queue/tickets': () => jsonResponse(201, TICKET) });
    // Focus moves in when the step opens, on the first answer; Space chooses it, Tab goes on to the level, Cancel and Search.
    expect(screen.getByRole('radio', { name: 'Teleporter' })).toBe(document.activeElement);
    await user.keyboard(' ');
    expect(screen.getByRole('radio', { name: 'Teleporter', checked: true })).toBeTruthy();
    await user.tab();
    expect(screen.getByRole('spinbutton', { name: /Minimum level/ })).toBe(document.activeElement);
    await user.tab();
    await user.tab();
    expect(search()).toBe(document.activeElement);
    await user.keyboard('{Enter}');
    await waitFor(() => expect(onJoined).toHaveBeenCalledTimes(1));
  });

  it('is in Portuguese for a pt-BR browser', () => {
    show(BAAL_HELL, {}, {}, ['pt-BR']);
    expect(screen.getByRole('dialog', { name: 'Partida rápida' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Buscar' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeTruthy();
  });
});
