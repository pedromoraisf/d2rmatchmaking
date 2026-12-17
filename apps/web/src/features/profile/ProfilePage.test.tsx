import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MeResponse } from '@d2rmm/contracts';
import { createApiClient, type Fetcher } from '../../shared/api-client.ts';
import { renderInLanguage } from '../../test/render.tsx';
import { ProfilePage } from './ProfilePage.tsx';

afterEach(cleanup);

const STEPS = 'pairing steps';

const alice: MeResponse = { accountId: 'acc-1', displayName: 'Alice', region: 'americas' };

function renderPage(status = 204, languages: readonly string[] = ['en-US']) {
  const requests: string[] = [];
  const fetcher: Fetcher = (url, init) => {
    requests.push(`${init.method ?? 'GET'} ${url}`);
    return Promise.resolve(new Response(null, { status }));
  };
  const onSignedOut = vi.fn();
  renderInLanguage(
    <ProfilePage
      session={alice}
      client={createApiClient(fetcher)}
      agent={null}
      pairing={<p>{STEPS}</p>}
      onRevoked={() => undefined}
      characters={[]}
      onDeclared={() => undefined}
      onRegionChanged={() => undefined}
      onSignedOut={onSignedOut}
    />,
    languages,
  );
  return { requests, onSignedOut };
}

describe('ProfilePage', () => {
  it('names the account and how the player signed in', () => {
    renderPage();
    expect(screen.getByRole('heading', { level: 2, name: 'Profile' })).toBeTruthy();
    expect(screen.getByText('Alice')).toBeTruthy();
    expect(screen.getByText('Signed in with Battle.net')).toBeTruthy();
  });

  it('signs out and tells the site', async () => {
    const { onSignedOut, requests } = renderPage();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(onSignedOut).toHaveBeenCalledOnce());
    expect(requests).toStrictEqual(['POST /api/v1/auth/logout']);
  });

  it('keeps the player on the page and says so when signing out fails', async () => {
    const { onSignedOut } = renderPage(500);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Sign out' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Signing out failed. Try again.');
    expect(onSignedOut).not.toHaveBeenCalled();
  });

  it('treats a session that is already gone (401) as signed out', async () => {
    const { onSignedOut } = renderPage(401);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(onSignedOut).toHaveBeenCalledOnce());
  });

  it('says where the accept hotkey is set and offers no field to change it (PRF-10)', () => {
    renderPage();
    const preferences = screen.getByRole('region', { name: 'Preferences' });
    expect(
      within(preferences).getByText(
        'Set in the agent, in Agent options from the tray menu. The default is Ctrl+Shift+A.',
      ),
    ).toBeTruthy();
    expect(within(preferences).queryByRole('textbox')).toBeNull();
    expect(within(preferences).queryByLabelText(/hotkey/i)).toBeNull();
  });

  it('draws no placeholder for the sightings switch (PRF-12)', () => {
    renderPage();
    const preferences = screen.getByRole('region', { name: 'Preferences' });
    expect(within(preferences).queryByText(/sighting|coming soon/i)).toBeNull();
    expect(within(preferences).queryByRole('switch')).toBeNull();
    expect(within(preferences).queryByRole('checkbox')).toBeNull();
  });

  it('speaks Portuguese', () => {
    renderPage(204, ['pt-BR']);
    expect(screen.getByText('Conectado com a Battle.net')).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Preferências' })).toBeTruthy();
  });
});
