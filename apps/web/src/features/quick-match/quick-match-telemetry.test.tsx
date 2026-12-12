import { cleanup, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CharacterView, QueueTicketView } from '@d2rmm/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApiClient } from '../../shared/api-client.ts';
import { jsonResponse, routeFetch } from '../../test/fake-api.ts';
import { renderInLanguage } from '../../test/render.tsx';
import { QuickMatchDialog } from './QuickMatchDialog.tsx';
import { SearchingBanner } from './SearchingBanner.tsx';

// The traced actions of quick match (QMT-10, AGENTS.md rule 10): one span for the search and one for leaving the queue, named
// `site.<area>.<action>`; rendering, opening or closing the step makes none. The ready check's outcomes are counted by the API
// (RDY-10): the site has spans, not instruments.
const traced = vi.hoisted(() => [] as string[]);

vi.mock('../../shared/telemetry.ts', () => ({
  tracedAction: async <T,>(name: string, run: () => Promise<T>) => {
    traced.push(name);
    return run();
  },
}));

afterEach(() => {
  cleanup();
  traced.length = 0;
});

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
  mode: 'pvp',
  options: {
    mode: 'pvp',
    characterId: 'c-sorc',
    difficulty: 'hell',
    region: 'americas',
    format: 'duel',
    rules: 'gm',
  },
  joinedAt: '2026-11-10T12:00:00.000Z',
  band: null,
  poolSize: 1,
};

const PVP_HELL = { activity: 'pvp', difficulty: 'hell' } as const;
const REGION = 'americas' as const;

describe('quick match telemetry', () => {
  it('traces the search and nothing before it', async () => {
    const user = userEvent.setup();
    const { fetch } = routeFetch({
      'POST /api/v1/queue/tickets': () => jsonResponse(201, { id: 'q-1', status: 'waiting' }),
    });
    renderInLanguage(
      <QuickMatchDialog
        open
        onClose={vi.fn()}
        filters={PVP_HELL}
        character={SORC}
        region={REGION}
        client={createApiClient(fetch)}
        onJoined={() => Promise.resolve()}
      />,
    );
    await user.click(screen.getByRole('radio', { name: 'Duel' }));
    await user.click(screen.getByRole('radio', { name: 'GM' }));
    expect(traced).toStrictEqual([]);
    await user.click(screen.getByRole('button', { name: 'Search' }));
    await vi.waitFor(() => expect(traced).toStrictEqual(['site.quick-match.search']));
  });

  it('traces leaving the queue', async () => {
    const { fetch } = routeFetch({ 'DELETE /api/v1/queue/tickets/q-1': () => jsonResponse(204) });
    renderInLanguage(<SearchingBanner ticket={TICKET} client={createApiClient(fetch)} onLeft={vi.fn()} />);
    expect(traced).toStrictEqual([]);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Leave queue' }));
    await vi.waitFor(() => expect(traced).toStrictEqual(['site.quick-match.leave']));
  });
});
