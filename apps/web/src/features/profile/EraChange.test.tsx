import { cleanup, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Era } from '@d2rmm/contracts';
import { createApiClient, type Fetcher } from '../../shared/api-client.ts';
import { renderInLanguage } from '../../test/render.tsx';
import { EraChange } from './EraChange.tsx';

afterEach(cleanup);

const CHARACTER_ID = 'character-sorc';
const CHARACTER_NAME = 'Sorc';
const DECLARED: Era = 'lod';

function renderChange(
  options: {
    status?: number;
    body?: unknown;
    languages?: readonly string[];
    era?: Era;
  } = {},
) {
  const sent: { url: string; init: RequestInit }[] = [];
  const fetcher: Fetcher = (url, init) => {
    sent.push({ url, init });
    return Promise.resolve(
      new Response(options.body === undefined ? null : JSON.stringify(options.body), {
        status: options.status ?? 204,
        headers: options.body === undefined ? {} : { 'content-type': 'application/json' },
      }),
    );
  };
  const onChanged = vi.fn();
  renderInLanguage(
    <EraChange
      characterId={CHARACTER_ID}
      characterName={CHARACTER_NAME}
      era={options.era ?? DECLARED}
      client={createApiClient(fetcher)}
      onChanged={onChanged}
    />,
    options.languages,
  );
  return { sent, onChanged };
}

const change = () => screen.getByRole('button', { name: 'Change the era of Sorc' });

describe('EraChange (era-change ERC-07)', () => {
  it('shows one Change button and no radio until the player asks', () => {
    renderChange();
    expect(change().textContent).toBe('Change');
    expect(screen.queryByRole('radio')).toBeNull();
  });

  it('opens the three eras with the declared one chosen, Save off and Cancel on', async () => {
    renderChange();
    await userEvent.click(change());

    expect(screen.getAllByRole('radio').map((radio) => radio.getAttribute('value'))).toStrictEqual([
      'classic',
      'lod',
      'rotw',
    ]);
    expect((screen.getByRole('radio', { name: 'Expansion' }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Cancel' }) as HTMLButtonElement).disabled).toBe(false);
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'Expansion' }));
  });

  it('turns Save on only for a different era, and off again when the declared one is chosen back', async () => {
    renderChange();
    await userEvent.click(change());
    const save = screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;

    await userEvent.click(screen.getByRole('radio', { name: 'Reign of the Warlock' }));
    expect(save.disabled).toBe(false);
    await userEvent.click(screen.getByRole('radio', { name: 'Expansion' }));
    expect(save.disabled).toBe(true);
  });

  it('changes the era by keyboard alone, puts only the era in the request and asks to read again', async () => {
    const { sent, onChanged } = renderChange();
    const user = userEvent.setup();
    change().focus();
    await user.keyboard('{Enter}');
    await user.keyboard('{ArrowDown}');
    expect((screen.getByRole('radio', { name: 'Reign of the Warlock' }) as HTMLInputElement).checked).toBe(
      true,
    );
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Save' }));
    await user.keyboard('{Enter}');

    expect(sent).toHaveLength(1);
    expect(sent[0]?.url).toBe('/api/v1/me/characters/character-sorc/era');
    expect(sent[0]?.init.method).toBe('PUT');
    expect(JSON.parse(String(sent[0]?.init.body))).toStrictEqual({ era: 'rotw' });
    expect(onChanged).toHaveBeenCalledOnce();
    expect(screen.queryByRole('radio')).toBeNull();
    expect(document.activeElement).toBe(change());
  });

  it('Cancel closes the form without a request and restores the declared era on the next open', async () => {
    const { sent, onChanged } = renderChange();
    await userEvent.click(change());
    await userEvent.click(screen.getByRole('radio', { name: 'Classic' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('radio')).toBeNull();
    expect(sent).toStrictEqual([]);
    expect(onChanged).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(change());
    await userEvent.click(change());
    expect((screen.getByRole('radio', { name: 'Expansion' }) as HTMLInputElement).checked).toBe(true);
  });

  it('says in words that the character is in use, keeps the choice open and does not read again', async () => {
    const { onChanged } = renderChange({ status: 409, body: { error: 'character-in-use' } });
    await userEvent.click(change());
    await userEvent.click(screen.getByRole('radio', { name: 'Classic' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect((await screen.findByRole('alert')).textContent).toBe(
      'This character is in the queue, a ready check or a room. Leave it first, then change the era.',
    );
    expect((screen.getByRole('radio', { name: 'Classic' }) as HTMLInputElement).checked).toBe(true);
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('says the character must be declared first on a not-declared refusal', async () => {
    renderChange({ status: 409, body: { error: 'not-declared' } });
    await userEvent.click(change());
    await userEvent.click(screen.getByRole('radio', { name: 'Classic' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Declare the ladder and era of this character first.',
    );
  });

  it.each([
    ['a 404', { status: 404 }],
    ['an unreadable 409', { status: 409 }],
    ['a 409 with another reason', { status: 409, body: { error: 'other' } }],
  ])('says it was not saved after %s', async (_label, answer) => {
    renderChange(answer);
    await userEvent.click(change());
    await userEvent.click(screen.getByRole('radio', { name: 'Classic' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect((await screen.findByRole('alert')).textContent).toBe('The era was not saved. Try again.');
  });

  it('speaks Portuguese (ERC-09)', async () => {
    renderChange({ languages: ['pt-BR'], status: 409, body: { error: 'character-in-use' } });
    await userEvent.click(screen.getByRole('button', { name: 'Alterar a era de Sorc' }));
    expect(screen.getByRole('radio', { name: 'Expansão' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeTruthy();
    await userEvent.click(screen.getByRole('radio', { name: 'Clássico' }));
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Este personagem está na fila');
  });
});
