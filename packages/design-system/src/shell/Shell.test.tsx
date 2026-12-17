import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { StatusDot } from '../status-dot/StatusDot.tsx';
import { Header } from './Header.tsx';
import { PageShell } from './PageShell.tsx';
import { ProfileChip } from './ProfileChip.tsx';

const header = (
  <Header
    brand={<a href="/">D2R Match Making</a>}
    navLabel="Main"
    nav={[{ key: 'rooms', label: 'Open rooms', href: '/rooms', current: true }]}
    agentStatus={
      <>
        <StatusDot status="online" label="Agent online" /> Agent online
      </>
    }
    profile={<ProfileChip name="Alice" initial="A" href="/profile" />}
  />
);

describe('PageShell and Header (DSY-05, DSY-06, DSY-08)', () => {
  it('marks the main landmark flush only when asked (LYF-04)', () => {
    const { rerender } = render(
      <PageShell header={header} skipLabel="Skip to content">
        <p>Rooms</p>
      </PageShell>,
    );
    const plain = screen.getByRole('main').className;
    rerender(
      <PageShell header={header} skipLabel="Skip to content" flush>
        <p>Rooms</p>
      </PageShell>,
    );
    expect(screen.getByRole('main').className).not.toBe(plain);
  });

  it('has a banner, a labelled navigation, the status, the profile chip and a main landmark', () => {
    render(
      <PageShell header={header} skipLabel="Skip to content">
        <p>Rooms</p>
      </PageShell>,
    );
    expect(screen.getByRole('banner')).toBeTruthy();
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).getAllByRole('link')).toHaveLength(1);
    expect(within(nav).getByRole('link', { name: 'Open rooms' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('img', { name: 'Agent online' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Alice' }).getAttribute('href')).toBe('/profile');
    expect(within(screen.getByRole('main')).getByText('Rooms')).toBeTruthy();
  });

  it('has no entry of its own: Ranking is not in the header until a screen passes it', () => {
    render(
      <PageShell header={header} skipLabel="Skip to content">
        x
      </PageShell>,
    );
    expect(screen.queryByRole('link', { name: /ranking/i })).toBeNull();
  });

  it('puts the skip link first in the tab order, pointing at the main landmark', async () => {
    const user = userEvent.setup();
    render(
      <PageShell header={header} skipLabel="Skip to content" mainId="content">
        x
      </PageShell>,
    );
    await user.tab();
    const skip = screen.getByRole('link', { name: 'Skip to content' });
    expect(document.activeElement).toBe(skip);
    expect(skip.getAttribute('href')).toBe('#content');
    expect(screen.getByRole('main').id).toBe('content');
  });

  it('moves focus to the main landmark when the skip link is used, without changing the URL', async () => {
    const user = userEvent.setup();
    render(
      <PageShell header={header} skipLabel="Skip to content">
        x
      </PageShell>,
    );
    const before = window.location.href;
    await user.tab();
    await user.keyboard('{Enter}');
    expect(document.activeElement).toBe(screen.getByRole('main'));
    expect(window.location.href).toBe(before);
  });

  it('tabs through the header in order: brand, entry, profile', async () => {
    const user = userEvent.setup();
    render(
      <PageShell header={header} skipLabel="Skip to content">
        x
      </PageShell>,
    );
    const order: string[] = [];
    for (let i = 0; i < 4; i += 1) {
      await user.tab();
      order.push(document.activeElement?.textContent ?? '');
    }
    expect(order).toEqual(['Skip to content', 'D2R Match Making', 'Open rooms', 'A' + 'Alice']);
  });

  it('shows the footer only when it is given', () => {
    const { rerender } = render(
      <PageShell header={header} skipLabel="s">
        x
      </PageShell>,
    );
    expect(screen.queryByRole('contentinfo')).toBeNull();
    rerender(
      <PageShell header={header} skipLabel="s" footer="Not affiliated with Blizzard">
        x
      </PageShell>,
    );
    expect(screen.getByRole('contentinfo').textContent).toBe('Not affiliated with Blizzard');
  });
});
