// AGW-09: the capture terms in both languages: what the agent reads and never does, "I agree", the full text with a way
// back, withdrawal once agreed, and the line when the store refuses.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FullTermsView, TermsView } from './TermsViews.tsx';
import { LANGUAGES } from './testSupport.ts';

afterEach(cleanup);

const READS = ['gameName', 'characters', 'screen'];
const NEVER = ['memory', 'input', 'outside'];

describe.each(LANGUAGES)('the capture terms in %s', (_language, t) => {
  it('lists what the agent reads and never does, and agrees on the button (AGW-09)', () => {
    const onAgree = vi.fn();
    const onReadFull = vi.fn();
    render(<TermsView translate={t} failed={false} onAgree={onAgree} onReadFull={onReadFull} />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(t('window.terms.title'));
    for (const item of READS) expect(screen.getByText(t(`window.terms.reads.${item}`))).toBeTruthy();
    for (const item of NEVER) expect(screen.getByText(t(`window.terms.never.${item}`))).toBeTruthy();
    expect(onAgree).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: t('window.terms.agree') }));
    expect(onAgree).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: t('window.terms.readFull') }));
    expect(onReadFull).toHaveBeenCalledOnce();
  });

  it('says so, and stays, when the consent could not be saved', () => {
    render(<TermsView translate={t} failed onAgree={vi.fn()} onReadFull={vi.fn()} />);
    expect(screen.getByRole('alert').textContent).toBe(t('consent.notSaved'));
    expect(screen.getByRole('button', { name: t('window.terms.agree') })).toBeTruthy();
  });

  it('shows the full text with a way back, before consent is given', () => {
    const onBack = vi.fn();
    const onAgree = vi.fn();
    render(
      <FullTermsView
        translate={t}
        consent={false}
        failed={false}
        onBack={onBack}
        onAgree={onAgree}
        onWithdraw={vi.fn()}
      />,
    );
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(t('window.terms.fullTitle'));
    for (const key of ['consent.captured', 'consent.sent', 'consent.neverLeaves'])
      expect(screen.getByText(t(key))).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: t('window.terms.back') }));
    expect(onBack).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: t('window.terms.agree') }));
    expect(onAgree).toHaveBeenCalledOnce();
  });

  it('offers to withdraw, not to agree, once consent is given', () => {
    const onWithdraw = vi.fn();
    render(
      <FullTermsView
        translate={t}
        consent
        failed={false}
        onBack={vi.fn()}
        onAgree={vi.fn()}
        onWithdraw={onWithdraw}
      />,
    );
    expect(screen.queryByRole('button', { name: t('window.terms.agree') })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: t('consent.withdraw') }));
    expect(onWithdraw).toHaveBeenCalledOnce();
  });

  it('is reachable by keyboard: every control is a button in the tab order', () => {
    render(<TermsView translate={t} failed={false} onAgree={vi.fn()} onReadFull={vi.fn()} />);
    for (const button of screen.getAllByRole('button')) expect(button.tabIndex).toBeGreaterThanOrEqual(0);
  });
});
