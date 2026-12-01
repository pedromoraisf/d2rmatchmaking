// The profile inside the site (PRF-01): a signed-in player reaches it at /profile, a visitor gets the landing page.
import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApiClient } from '../shared/api-client.ts';
import { jsonResponse, routeFetch } from '../test/fake-api.ts';
import { renderInLanguage } from '../test/render.tsx';
import { App } from './App.tsx';

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});
beforeEach(() => window.history.replaceState(null, '', '/profile'));

const config = {
  stagingEndpoints: false,
  minAgentVersion: '0.0.1',
  bnetSignIn: true,
  telemetryTier: 'production',
};

describe('App, the profile', () => {
  it('shows the profile to a signed-in player, and the header chip leads to it', async () => {
    const { fetch } = routeFetch({
      'GET /api/v1/config': () => jsonResponse(200, config),
      'GET /api/v1/me': () =>
        jsonResponse(200, { accountId: 'acc-1', displayName: 'PlayerOne', region: 'americas' }),
      'GET /api/v1/agents/me': () => jsonResponse(200, { status: 'none' }),
      'GET /api/v1/rooms/me': () => jsonResponse(404),
      'GET /api/v1/characters': () => jsonResponse(200, { characters: [] }),
      'GET /api/v1/queue/me': () => jsonResponse(200, { ticket: null }),
      'GET /api/v1/ready-checks/me': () => jsonResponse(404),
    });
    renderInLanguage(<App client={createApiClient(fetch)} openStream={() => () => undefined} />);
    await screen.findByRole('heading', { level: 2, name: 'Profile' });
    expect(screen.getByRole('link', { name: /Signed in as PlayerOne/ }).getAttribute('href')).toBe(
      '/profile',
    );
    expect(screen.queryByText('Find your party. Skip the lobby.')).toBeNull();
  });

  it('shows the landing page and no account data to a visitor', async () => {
    const { fetch } = routeFetch({
      'GET /api/v1/config': () => jsonResponse(200, config),
      'GET /api/v1/me': () => jsonResponse(401),
    });
    renderInLanguage(<App client={createApiClient(fetch)} />);
    await screen.findByText('Find your party. Skip the lobby.');
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Profile' })).toBeNull());
    expect(screen.queryByText('Signed in with Battle.net')).toBeNull();
  });

  it('changes the era of a declared character and reads the characters again (era-change ERC-07)', async () => {
    let era = 'lod';
    const sorc = () => ({
      id: 'c-sorc',
      name: 'Sorc',
      class: 'sorceress',
      level: 85,
      hardcore: false,
      unlockedDifficulties: ['normal'],
      ladder: 'ladder',
      era,
      readAt: '2026-11-10T12:00:00.000Z',
    });
    const { fetch, calls } = routeFetch({
      'GET /api/v1/config': () => jsonResponse(200, config),
      'GET /api/v1/me': () =>
        jsonResponse(200, { accountId: 'acc-1', displayName: 'PlayerOne', region: 'americas' }),
      'GET /api/v1/agents/me': () => jsonResponse(200, { status: 'none' }),
      'GET /api/v1/rooms/me': () => jsonResponse(404),
      'GET /api/v1/me/characters': () => jsonResponse(200, { characters: [sorc()] }),
      'GET /api/v1/queue/me': () => jsonResponse(200, { ticket: null }),
      'GET /api/v1/ready-checks/me': () => jsonResponse(404),
      'PUT /api/v1/me/characters/c-sorc/era': () => {
        era = 'rotw';
        return new Response(null, { status: 204 });
      },
    });
    renderInLanguage(<App client={createApiClient(fetch)} openStream={() => () => undefined} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Change the era of Sorc' }));
    await userEvent.click(screen.getByRole('radio', { name: 'Reign of the Warlock' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(screen.getByText('Reign of the Warlock', { exact: true })).toBeTruthy());
    expect(screen.queryByRole('radio')).toBeNull();
    expect(
      calls.filter((call) => call.url === '/api/v1/me/characters' && call.init.method !== 'PUT').length,
    ).toBeGreaterThan(1);
  });
});
