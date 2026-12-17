import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Region } from '@d2rmm/contracts';
import { createApiClient, type Fetcher } from '../../shared/api-client.ts';
import { renderInLanguage } from '../../test/render.tsx';
import { PreferencesSection } from './PreferencesSection.tsx';

afterEach(cleanup);

const AMERICAS = 'americas';

function renderRegion(options: { region?: Region; status?: number; languages?: readonly string[] } = {}) {
  const sent: { url: string; method: string | undefined; body: unknown }[] = [];
  const fetcher: Fetcher = (url, init) => {
    sent.push({ url, method: init.method, body: JSON.parse(String(init.body ?? '{}')) });
    return Promise.resolve(new Response(null, { status: options.status ?? 204 }));
  };
  const onRegionChanged = vi.fn();
  renderInLanguage(
    <PreferencesSection
      region={options.region ?? AMERICAS}
      client={createApiClient(fetcher)}
      onRegionChanged={onRegionChanged}
    />,
    options.languages,
  );
  return { sent, onRegionChanged };
}

const select = () => screen.getByRole('combobox', { name: /Region|Região/ }) as HTMLSelectElement;

describe('the region row (PRF-11)', () => {
  it('shows the account region and the three regions', () => {
    renderRegion({ region: 'europe' });
    expect(select().value).toBe('europe');
    expect([...select().options].map((option) => option.text)).toStrictEqual(['Americas', 'Europe', 'Asia']);
    expect(screen.getByText('The room list and quick match use your region.')).toBeTruthy();
  });

  it('stores the chosen region and tells the site', async () => {
    const { sent, onRegionChanged } = renderRegion();
    await userEvent.setup().selectOptions(select(), 'europe');
    await waitFor(() => expect(onRegionChanged).toHaveBeenCalledWith('europe'));
    expect(sent).toStrictEqual([{ url: '/api/v1/me/region', method: 'PUT', body: { region: 'europe' } }]);
  });

  it('sends nothing when the same region is chosen again', async () => {
    const { sent } = renderRegion({ region: 'asia' });
    await userEvent.setup().selectOptions(select(), 'asia');
    expect(sent).toStrictEqual([]);
  });

  it('keeps the old region on screen and says so when the save fails', async () => {
    const { onRegionChanged } = renderRegion({ status: 500 });
    await userEvent.setup().selectOptions(select(), 'asia');
    expect((await screen.findByRole('alert')).textContent).toBe('The region was not saved. Try again.');
    expect(select().value).toBe('americas');
    expect(onRegionChanged).not.toHaveBeenCalled();
  });

  it('speaks Portuguese (PRF-13)', () => {
    renderRegion({ languages: ['pt-BR'] });
    expect([...select().options].map((option) => option.text)).toStrictEqual(['Américas', 'Europa', 'Ásia']);
    expect(screen.getByText('A lista de salas e o quick match usam a sua região.')).toBeTruthy();
  });
});
