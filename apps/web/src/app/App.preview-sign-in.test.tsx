// A preview's sign-in code (preview-sign-in PSI-09): the exchange runs once, before the session is read, and a refused
// code ends like a refused callback.
import { cleanup, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { createApiClient } from '../shared/api-client.ts';
import { jsonResponse, routeFetch } from '../test/fake-api.ts';
import { renderInLanguage } from '../test/render.tsx';
import { App } from './App.tsx';

afterEach(cleanup);

const config = {
  stagingEndpoints: false,
  minAgentVersion: '0.0.1',
  bnetSignIn: true,
  telemetryTier: 'production',
};
const ME = { accountId: 'acc-1', displayName: 'Alice', region: 'americas' };
const SIGNED_IN_ROUTES = {
  'GET /api/v1/agents/me': () => jsonResponse(200, { status: 'none' }),
  'GET /api/v1/me/room': () => jsonResponse(404),
  'GET /api/v1/me/characters': () => jsonResponse(200, { characters: [] }),
  'GET /api/v1/queue/tickets/me': () => jsonResponse(200, { ticket: null }),
  'GET /api/v1/ready-checks/me': () => jsonResponse(204),
};

describe('App with a preview sign-in code', () => {
  it('reads the session only after the exchange answered, and shows the player signed in', async () => {
    let exchanged = false;
    const { fetch, calls } = routeFetch({
      'GET /api/v1/config': () => jsonResponse(200, config),
      'POST /api/v1/auth/bnet/preview-exchange': () => {
        exchanged = true;
        return jsonResponse(200, ME);
      },
      'GET /api/v1/me': () => (exchanged ? jsonResponse(200, ME) : jsonResponse(401)),
      ...SIGNED_IN_ROUTES,
    });
    const client = createApiClient(fetch);

    renderInLanguage(
      <App
        client={client}
        previewSignIn={client.previewExchange('A'.repeat(43))}
        openStream={() => () => undefined}
      />,
    );

    await waitFor(() => expect(screen.getByText('Signed in as Alice')).toBeTruthy());
    const order = calls.map((call) => `${call.init.method ?? 'GET'} ${call.url}`);
    expect(order.indexOf('POST /api/v1/auth/bnet/preview-exchange')).toBeLessThan(
      order.indexOf('GET /api/v1/me'),
    );
    expect(order.filter((entry) => entry.includes('preview-exchange'))).toHaveLength(1);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('sends the code as the JSON body and nothing else', async () => {
    const { fetch, calls } = routeFetch({
      'POST /api/v1/auth/bnet/preview-exchange': () => jsonResponse(200, ME),
    });

    await createApiClient(fetch).previewExchange('B'.repeat(43));

    expect(calls[0]?.init.body).toBe(JSON.stringify({ code: 'B'.repeat(43) }));
    expect(calls[0]?.init.headers).toEqual({ 'Content-Type': 'application/json' });
  });

  it('shows the Battle.net failure and stays signed out when the API refuses the code', async () => {
    const { fetch } = routeFetch({
      'GET /api/v1/config': () => jsonResponse(200, config),
      'POST /api/v1/auth/bnet/preview-exchange': () => jsonResponse(400, { error: 'invalid-code' }),
      'GET /api/v1/me': () => jsonResponse(401),
    });
    const client = createApiClient(fetch);

    renderInLanguage(<App client={client} previewSignIn={client.previewExchange('C'.repeat(43))} />);

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Sign-in with Battle.net failed. Please try again.',
    );
    expect(screen.queryByText(/Signed in as/)).toBeNull();
  });

  it('exchanges nothing when the page holds no code', async () => {
    const { fetch, calls } = routeFetch({
      'GET /api/v1/config': () => jsonResponse(200, config),
      'GET /api/v1/me': () => jsonResponse(401),
    });

    renderInLanguage(<App client={createApiClient(fetch)} />);

    await screen.findByRole('link', { name: 'Sign in with Battle.net' });
    expect(calls.some((call) => call.url.includes('preview-exchange'))).toBe(false);
  });
});
