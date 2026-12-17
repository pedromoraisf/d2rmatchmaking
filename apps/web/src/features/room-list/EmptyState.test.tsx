import { cleanup, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderInLanguage } from '../../test/render.tsx';
import { EmptyState } from './EmptyState.tsx';
import { RoomListScreen } from './RoomListScreen.tsx';

afterEach(cleanup);

describe('EmptyState (RLU-05)', () => {
  it('shows both calls disabled, with the reason shown and tied to both', () => {
    renderInLanguage(<EmptyState />);
    const create = screen.getByRole('button', { name: 'Create a room' });
    const quick = screen.getByRole('button', { name: 'Quick match' });
    expect((create as HTMLButtonElement).disabled).toBe(true);
    expect((quick as HTMLButtonElement).disabled).toBe(true);
    const reason = screen.getByText(/Not available yet/);
    expect(create.getAttribute('aria-describedby')).toBe(reason.id);
    expect(quick.getAttribute('aria-describedby')).toBe(reason.id);
  });

  it('enables a call once its feature connects it, and runs it', async () => {
    const onCreate = vi.fn();
    const onQuickMatch = vi.fn();
    renderInLanguage(<EmptyState onCreate={onCreate} onQuickMatch={onQuickMatch} />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Create a room' }));
    await userEvent.setup().click(screen.getByRole('button', { name: 'Quick match' }));
    expect(onCreate).toHaveBeenCalledOnce();
    expect(onQuickMatch).toHaveBeenCalledOnce();
    expect(screen.queryByText(/Not available yet/)).toBeNull();
  });

  it('keeps only Quick match off, with its own reason, once Create a room is connected', () => {
    renderInLanguage(<EmptyState onCreate={vi.fn()} />);
    const create = screen.getByRole('button', { name: 'Create a room' }) as HTMLButtonElement;
    const quick = screen.getByRole('button', { name: 'Quick match' }) as HTMLButtonElement;
    expect(create.disabled).toBe(false);
    expect(create.getAttribute('aria-describedby')).toBeNull();
    expect(quick.disabled).toBe(true);
    const reason = screen.getByText(
      'Quick match is not available yet: it opens with the quick match feature.',
    );
    expect(quick.getAttribute('aria-describedby')).toBe(reason.id);
    expect(screen.queryByText(/room and quick match features/)).toBeNull();
  });

  it('is what the list shows when no room matches', () => {
    renderInLanguage(<RoomListScreen list={{ seq: 1, rooms: [] }} characters={[]} />);
    expect(screen.getByText('No room matches these filters')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Create a room' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Quick match' })).toBeTruthy();
  });

  it('speaks Portuguese', () => {
    renderInLanguage(<EmptyState />, ['pt-BR']);
    expect(screen.getByRole('button', { name: 'Criar sala' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Partida rápida' })).toBeTruthy();
    expect(screen.getByText(/Ainda indisponível/)).toBeTruthy();
  });
});
