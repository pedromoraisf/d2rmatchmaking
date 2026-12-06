import { cleanup, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CharacterView } from '@d2rmm/contracts';
import { createApiClient, type Fetcher } from '../../shared/api-client.ts';
import { renderInLanguage } from '../../test/render.tsx';
import { CharactersSection } from './CharactersSection.tsx';

afterEach(cleanup);

const base: Pick<CharacterView, 'class' | 'level' | 'hardcore' | 'unlockedDifficulties' | 'readAt'> = {
  class: 'sorceress',
  level: 85,
  hardcore: false,
  unlockedDifficulties: ['normal', 'nightmare'],
  readAt: '2026-11-10T12:00:00.000Z',
};
const sorc: CharacterView = { ...base, id: 'character-sorc', name: 'Sorc', ladder: 'ladder', era: 'rotw' };
const zon: CharacterView = {
  ...base,
  id: 'character-zon',
  name: 'Zon',
  class: 'amazon',
  level: 60,
  ladder: null,
  era: null,
};
const half: CharacterView = { ...zon, id: 'character-half', name: 'Half', ladder: 'ladder' };

const REASON = 'Declare ladder and era to queue with this character';

function clientAnswering(status: number) {
  const sent: { url: string; init: RequestInit }[] = [];
  const fetcher: Fetcher = (url, init) => {
    sent.push({ url, init });
    return Promise.resolve(new Response(null, { status }));
  };
  return { client: createApiClient(fetcher), sent };
}

function renderSection(
  characters: readonly CharacterView[],
  options: { status?: number; languages?: readonly string[]; onDeclared?: () => void } = {},
) {
  const { client, sent } = clientAnswering(options.status ?? 204);
  const onDeclared = options.onDeclared ?? vi.fn();
  renderInLanguage(
    <CharactersSection characters={characters} client={client} onDeclared={onDeclared} />,
    options.languages,
  );
  return { sent, onDeclared };
}

const card = (name: string) => screen.getByText(name).closest('li') as HTMLElement;

describe('CharactersSection', () => {
  it('says how a character appears when there are none, and offers no way to add one by hand (PRF-02)', () => {
    renderSection([]);
    expect(
      screen.getByText('Enter a game with it once. The agent sees it and it shows up here.'),
    ).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('shows name, class, level, mode, the unlocked difficulties and the read time (PRF-02)', () => {
    renderSection([sorc]);
    const sorcCard = within(card('Sorc'));
    expect(sorcCard.getByText('Sorceress')).toBeTruthy();
    expect(sorcCard.getByText('Level 85')).toBeTruthy();
    expect(sorcCard.getByText('Softcore')).toBeTruthy();
    expect(sorcCard.getByText('Unlocked: Normal and Nightmare')).toBeTruthy();
    expect(sorcCard.getByText(/^Last read /)).toBeTruthy();
  });

  it('a declared character is ready, shows its declaration read-only and offers no way to change the ladder (PRF-03, ERC-07)', () => {
    renderSection([sorc]);
    const sorcCard = within(card('Sorc'));
    expect(sorcCard.getByText('Ready to queue')).toBeTruthy();
    expect(sorcCard.getByText('Ladder', { exact: true })).toBeTruthy();
    expect(sorcCard.getByText('Reign of the Warlock', { exact: true })).toBeTruthy();
    expect(sorcCard.queryByText(REASON)).toBeNull();
    expect(sorcCard.queryByRole('radio')).toBeNull();
    // The era alone can change (era-change): its Change button is the only control on the card.
    expect(sorcCard.getAllByRole('button').map((button) => button.textContent)).toStrictEqual(['Change']);
    expect(sorcCard.queryByRole('button', { name: /ladder/i })).toBeNull();
  });

  it.each([
    ['no ladder and no era', zon],
    ['an era but no ladder, or the reverse', half],
  ])('a character with %s says in words why it cannot queue (PRF-04)', (_name, character) => {
    renderSection([character]);
    const cardOf = within(card(character.name));
    expect(cardOf.getByText(REASON)).toBeTruthy();
    expect(cardOf.queryByText('Ready to queue')).toBeNull();
  });

  it('keeps Save off until both ladder and era are chosen (PRF-03)', async () => {
    const { sent } = renderSection([zon]);
    const save = screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    await userEvent.click(screen.getByRole('radio', { name: 'Non-ladder' }));
    expect(save.disabled).toBe(true);
    await userEvent.click(screen.getByRole('radio', { name: 'Reign of the Warlock' }));
    expect(save.disabled).toBe(false);
    expect(sent).toStrictEqual([]);
  });

  it('declares by keyboard alone and asks the site to read the characters again (PRF-03)', async () => {
    const { sent, onDeclared } = renderSection([zon]);
    const user = userEvent.setup();
    screen.getByRole('radio', { name: 'Non-ladder' }).focus();
    await user.keyboard(' ');
    screen.getByRole('radio', { name: 'Expansion' }).focus();
    await user.keyboard(' ');
    expect((screen.getByRole('radio', { name: 'Expansion' }) as HTMLInputElement).checked).toBe(true);
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Save' }));
    await user.keyboard('{Enter}');
    expect(sent).toHaveLength(1);
    expect(sent[0]?.url).toBe('/api/v1/me/characters/character-zon');
    expect(sent[0]?.init.method).toBe('PATCH');
    expect(JSON.parse(String(sent[0]?.init.body))).toStrictEqual({ ladder: 'non-ladder', era: 'lod' });
    expect(onDeclared).toHaveBeenCalledOnce();
  });

  it('says it was not saved when the API refuses, and does not read again', async () => {
    const { onDeclared } = renderSection([zon], { status: 404 });
    await userEvent.click(screen.getByRole('radio', { name: 'Ladder' }));
    await userEvent.click(screen.getByRole('radio', { name: 'Classic' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'The ladder and era were not saved. Try again.',
    );
    expect(onDeclared).not.toHaveBeenCalled();
  });

  it('is one labelled region with its heading', () => {
    renderSection([sorc]);
    const region = screen.getByRole('region', { name: 'Your characters' });
    expect(within(region).getByRole('heading', { level: 2, name: 'Your characters' })).toBeTruthy();
  });

  it('speaks Portuguese (PRF-13)', () => {
    renderSection([zon], { languages: ['pt-BR'] });
    expect(screen.getByRole('region', { name: 'Seus personagens' })).toBeTruthy();
    expect(screen.getByText('Declare a escada e a era para entrar na fila com este personagem')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Salvar' })).toBeTruthy();
  });
});
