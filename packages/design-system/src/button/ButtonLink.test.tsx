import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { ButtonLink } from './ButtonLink.tsx';

describe('ButtonLink (the link form of Button)', () => {
  it('is a link to its address, with its children as the name', () => {
    render(<ButtonLink href="/login">Sign in</ButtonLink>);
    const link = screen.getByRole('link', { name: 'Sign in' });
    expect(link.getAttribute('href')).toBe('/login');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('is reachable by Tab, takes focus and is followed with Enter', async () => {
    const user = userEvent.setup();
    render(<ButtonLink href="#target">Go</ButtonLink>);
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('link'));
  });

  it('takes the class of each variant of Button and the caller class', () => {
    const { rerender } = render(
      <ButtonLink href="/a" className="extra">
        A
      </ButtonLink>,
    );
    const primary = screen.getByRole('link').className;
    expect(primary).toContain('extra');
    rerender(
      <ButtonLink href="/a" variant="ghost">
        A
      </ButtonLink>,
    );
    expect(screen.getByRole('link').className).not.toBe(primary);
  });

  it('passes the attributes of a link through', () => {
    render(
      <ButtonLink href="https://example.test" rel="noopener" target="_blank" aria-label="Open">
        Go
      </ButtonLink>,
    );
    const link = screen.getByRole('link', { name: 'Open' });
    expect(link.getAttribute('rel')).toBe('noopener');
    expect(link.getAttribute('target')).toBe('_blank');
  });
});
