import { act, cleanup, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { QueueTicketView } from '@d2rmm/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApiClient } from '../../shared/api-client.ts';
import { jsonResponse, routeFetch } from '../../test/fake-api.ts';
import { renderInLanguage } from '../../test/render.tsx';
import { SearchingBanner } from './SearchingBanner.tsx';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const NOW = Date.parse('2026-11-10T12:00:00.000Z');

function pvpTicket(secondsAgo: number): QueueTicketView {
  return {
    id: 'q-1',
    status: 'waiting',
    mode: 'pvp',
    options: {
      mode: 'pvp',
      characterId: 'c-sorc',
      difficulty: 'hell',
      region: 'americas',
      format: '2v2',
      rules: 'bm',
    },
    joinedAt: new Date(NOW - secondsAgo * 1000).toISOString(),
    band: { low: 1400, high: 1600 },
    poolSize: 3,
  };
}

const levelingTicket = (secondsAgo: number): QueueTicketView => ({
  ...pvpTicket(secondsAgo),
  mode: 'leveling',
  options: {
    mode: 'leveling',
    characterId: 'c-sorc',
    difficulty: 'nightmare',
    region: 'americas',
    activity: 'baal',
    role: 'teleporter',
    minLevel: 40,
  },
  band: null,
  poolSize: 1,
});

function show(ticket: QueueTicketView, routes: Record<string, () => Response> = {}, languages = ['en-US']) {
  const api = routeFetch(routes);
  const onLeft = vi.fn();
  const onLeaving = vi.fn();
  renderInLanguage(
    <SearchingBanner
      ticket={ticket}
      client={createApiClient(api.fetch)}
      onLeaving={onLeaving}
      onLeft={onLeft}
    />,
    languages,
  );
  return { api, onLeft, onLeaving };
}

describe('SearchingBanner', () => {
  it('shows what is searched, the time waited, the band and the pool for PvP', () => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date', 'setInterval', 'clearInterval'] });
    show(pvpTicket(65));
    expect(screen.getByText('Searching for a match')).toBeTruthy();
    expect(screen.getByText('PvP')).toBeTruthy();
    expect(screen.getByText('2v2')).toBeTruthy();
    expect(screen.getByText('BM')).toBeTruthy();
    expect(screen.getByText('Hell')).toBeTruthy();
    expect(screen.getByText('Waited 1:05')).toBeTruthy();
    expect(screen.getByText('Rating band 1400 to 1600')).toBeTruthy();
    expect(screen.getByText('3 players in this pool')).toBeTruthy();
  });

  it('shows the activity and no band for a leveling ticket', () => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date', 'setInterval', 'clearInterval'] });
    show(levelingTicket(5));
    expect(screen.getByText('Baal')).toBeTruthy();
    expect(screen.getByText('Nightmare')).toBeTruthy();
    expect(screen.queryByText('PvP')).toBeNull();
    expect(screen.queryByText(/Rating band/)).toBeNull();
  });

  it('keeps counting every second', async () => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date', 'setInterval', 'clearInterval'] });
    show(pvpTicket(5));
    expect(screen.getByText('Waited 0:05')).toBeTruthy();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(screen.getByText('Waited 0:08')).toBeTruthy();
  });

  it('is named by its title', () => {
    show(pvpTicket(5));
    expect(screen.getByRole('region', { name: 'Searching for a match' })).toBeTruthy();
  });

  it('leaves the queue with a DELETE, tells the page first and reports after', async () => {
    const { api, onLeft, onLeaving } = show(pvpTicket(5), {
      'DELETE /api/v1/queue/tickets/q-1': () => jsonResponse(204),
    });
    await userEvent.setup().click(screen.getByRole('button', { name: 'Leave queue' }));
    await vi.waitFor(() => expect(onLeft).toHaveBeenCalledOnce());
    expect(onLeaving).toHaveBeenCalledOnce();
    expect(api.calls[0]?.url).toBe('/api/v1/queue/tickets/q-1');
  });

  it('shows the failure when the queue cannot be left and keeps the banner', async () => {
    const { onLeft } = show(pvpTicket(5), { 'DELETE /api/v1/queue/tickets/q-1': () => jsonResponse(500) });
    await userEvent.setup().click(screen.getByRole('button', { name: 'Leave queue' }));
    expect((await screen.findByRole('alert')).textContent).toBe('The queue could not be left. Try again.');
    expect(onLeft).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Leave queue' })).toBeTruthy();
  });

  it('is reached and operated from the keyboard', async () => {
    const { onLeft } = show(pvpTicket(5), { 'DELETE /api/v1/queue/tickets/q-1': () => jsonResponse(204) });
    const user = userEvent.setup();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Leave queue' })).toBe(document.activeElement);
    await user.keyboard('{Enter}');
    await vi.waitFor(() => expect(onLeft).toHaveBeenCalledOnce());
  });

  it('is in Portuguese for a pt-BR browser', () => {
    show(pvpTicket(5), {}, ['pt-BR']);
    expect(screen.getByText('Procurando partida')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sair da fila' })).toBeTruthy();
  });
});
