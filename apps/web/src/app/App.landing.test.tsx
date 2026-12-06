// The landing page inside the site (SHM-01, SHM-05, SHM-09): a signed-out visitor sees it, a signed-in player and the
// loading state do not, and the page keeps one level 1 heading.
import { cleanup, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { createApiClient } from '../shared/api-client.ts';
import { jsonResponse, routeFetch } from '../test/fake-api.ts';
import { renderInLanguage } from '../test/render.tsx';
import { App } from './App.tsx';

afterEach(cleanup);

const HEADLINE = 'Find your party. Skip the lobby.';
const config = {
  stagingEndpoints: false,
  minAgentVersion: '0.0.1',
  bnetSignIn: true,
  telemetryTier: 'production',
};

describe('App, the landing', () => {
  it('shows the landing to a visitor, with the Battle.net link in the header and one download link', async () => {
    const { fetch } = routeFetch({
      'GET /api/v1/config': () => jsonResponse(200, config),
      'GET /api/v1/me': () => jsonResponse(401),
    });
    renderInLanguage(<App client={createApiClient(fetch)} />);
    await screen.findByText(HEADLINE);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(HEADLINE);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getAllByRole('link', { name: 'Sign in with Battle.net' })).toHaveLength(1);
    expect(screen.getAllByRole('link', { name: 'Download the agent' })).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'Browse open rooms' }).getAttribute('href')).toBe(
      '/api/v1/auth/bnet/login',
    );
  });

  it('does not show the landing while the session is being read', () => {
    renderInLanguage(<App client={createApiClient(() => new Promise<Response>(() => undefined))} />);
    expect(screen.queryByText(HEADLINE)).toBeNull();
    expect(screen.getByText('Loading…')).toBeTruthy();
  });

  it('does not show the landing to a signed-in player', async () => {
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
    await waitFor(() => expect(screen.getByText('Signed in as PlayerOne')).toBeTruthy());
    expect(screen.queryByText(HEADLINE)).toBeNull();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });

  it('speaks the visitor browser language', async () => {
    const { fetch } = routeFetch({
      'GET /api/v1/config': () => jsonResponse(200, config),
      'GET /api/v1/me': () => jsonResponse(401),
    });
    renderInLanguage(<App client={createApiClient(fetch)} />, ['pt-BR']);
    await screen.findByText('Encontre seu grupo. Pule o lobby.');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Encontre seu grupo. Pule o lobby.');
  });
});
