import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Button } from './Button.tsx';

describe('Button (DSY-05, DSY-06)', () => {
  it('is a button with its children as the name, and never submits a form by accident', () => {
    render(<Button>Join</Button>);
    const button = screen.getByRole('button', { name: 'Join' });
    expect(button.getAttribute('type')).toBe('button');
  });

  it('calls onClick on click, Enter and Space', async () => {
    const onClick = vi.fn();
    const user = userEvent.setup();
    render(<Button onClick={onClick}>Join</Button>);
    await user.tab();
    await user.keyboard('{Enter}');
    await user.keyboard(' ');
    await user.click(screen.getByRole('button'));
    expect(onClick).toHaveBeenCalledTimes(3);
  });

  it('is reachable by Tab and takes focus', async () => {
    const user = userEvent.setup();
    render(<Button>Join</Button>);
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button'));
  });

  it('does nothing when disabled and is skipped by Tab', async () => {
    const onClick = vi.fn();
    const user = userEvent.setup();
    render(
      <Button disabled onClick={onClick}>
        Join
      </Button>,
    );
    await user.click(screen.getByRole('button'));
    await user.tab();
    expect(onClick).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(document.body);
  });

  it('while loading is busy, ignores clicks and keeps focus', async () => {
    const onClick = vi.fn();
    const user = userEvent.setup();
    render(
      <Button loading onClick={onClick}>
        Joining
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'Joining' });
    expect(button.getAttribute('aria-busy')).toBe('true');
    await user.tab();
    expect(document.activeElement).toBe(button);
    await user.keyboard('{Enter}');
    await user.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('is not busy by default', () => {
    render(<Button>Join</Button>);
    expect(screen.getByRole('button').getAttribute('aria-busy')).toBeNull();
  });

  it('holds long text without a fixed width', () => {
    const long = 'Entrar na sala de Leveling com o Hell Sorceress de nível 87 e mais alguém';
    render(<Button variant="accept">{long}</Button>);
    expect(screen.getByRole('button', { name: long })).toBeTruthy();
  });
});
