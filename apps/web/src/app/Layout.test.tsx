import { act, cleanup, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { renderInLanguage } from '../test/render.tsx';
import { setTier } from '../shared/telemetry-tier.ts';
import { AGENT_DOWNLOAD_URL, Layout } from './Layout.tsx';

afterEach(cleanup);

describe('Layout', () => {
  it('links the download button to the latest agent release', () => {
    renderInLanguage(<Layout>{null}</Layout>);
    const releaseUrl =
      'https://github.com/pedromoraisf/d2rmatchmaking/releases/latest/download/D2RMatchMaking-setup.exe';
    expect(screen.getByRole('link', { name: 'Download the agent' }).getAttribute('href')).toBe(releaseUrl);
    expect(AGENT_DOWNLOAD_URL).toBe(releaseUrl);
  });

  it('shows the non-affiliation notice in English', () => {
    renderInLanguage(<Layout>{null}</Layout>, ['en-US']);
    expect(
      screen.getByText(
        'D2R Match Making is a community project and is not affiliated with Blizzard Entertainment.',
      ),
    ).toBeTruthy();
  });

  it('shows the SmartScreen note next to the download link in English', () => {
    renderInLanguage(<Layout>{null}</Layout>, ['en-US']);
    const link = screen.getByRole('link', { name: 'Download the agent' });
    const note = screen.getByText(
      'The installer is not code-signed yet, so Windows SmartScreen may warn you before it runs.',
    );
    expect(link.parentElement?.contains(note)).toBe(true);
  });

  it('shows the SmartScreen note next to the download link in pt-BR', () => {
    renderInLanguage(<Layout>{null}</Layout>, ['pt-BR']);
    const link = screen.getByRole('link', { name: 'Baixar o agente' });
    const note = screen.getByText(
      'O instalador ainda não tem assinatura de código, por isso o Windows SmartScreen pode avisar antes de executá-lo.',
    );
    expect(link.parentElement?.contains(note)).toBe(true);
  });

  it('shows no SmartScreen note once the installer is signed, and keeps the download link', () => {
    renderInLanguage(<Layout installerSigned>{null}</Layout>, ['en-US']);
    expect(screen.getByRole('link', { name: 'Download the agent' })).toBeTruthy();
    expect(screen.queryByText(/SmartScreen/)).toBeNull();
  });

  it('shows no SmartScreen note in pt-BR either once the installer is signed', () => {
    renderInLanguage(<Layout installerSigned>{null}</Layout>, ['pt-BR']);
    expect(screen.getByRole('link', { name: 'Baixar o agente' })).toBeTruthy();
    expect(screen.queryByText(/SmartScreen/)).toBeNull();
  });

  it('shows the notice and the download button in pt-BR', () => {
    renderInLanguage(<Layout>{null}</Layout>, ['pt-BR']);
    expect(
      screen.getByText(
        'D2R Match Making é um projeto da comunidade e não é afiliado à Blizzard Entertainment.',
      ),
    ).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Baixar o agente' })).toBeTruthy();
  });

  it('keeps one h1 and the header, navigation, main and footer landmarks (SHL-05)', () => {
    renderInLanguage(<Layout>{null}</Layout>, ['en-US']);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('banner')).toBeTruthy();
    expect(screen.getByRole('navigation', { name: 'Sections' })).toBeTruthy();
    expect(screen.getByRole('main')).toBeTruthy();
    expect(screen.getByRole('contentinfo')).toBeTruthy();
  });

  it('marks the Open rooms entry as the current page, in English and pt-BR (DSY-08)', () => {
    renderInLanguage(<Layout>{null}</Layout>, ['pt-BR']);
    expect(screen.getByRole('link', { name: 'Salas abertas' }).getAttribute('aria-current')).toBe('page');
    cleanup();
    renderInLanguage(<Layout>{null}</Layout>, ['en-US']);
    expect(screen.getByRole('link', { name: 'Open rooms' }).getAttribute('aria-current')).toBe('page');
  });

  it('has no Ranking entry until F5 and a skip link to the main column (DSY-06, DSY-08)', () => {
    renderInLanguage(<Layout>{null}</Layout>, ['en-US']);
    expect(screen.queryByRole('link', { name: /ranking/i })).toBeNull();
    const skip = screen.getByRole('link', { name: 'Skip to content' });
    expect(skip.getAttribute('href')).toBe(`#${screen.getByRole('main').id}`);
  });

  it('puts the agent panel and the agent download in the status column', () => {
    const panel = 'Agent online';
    renderInLanguage(<Layout status={<p>{panel}</p>}>{null}</Layout>, ['en-US']);
    const status = screen.getByRole('complementary', { name: 'Status' });
    expect(within(status).getByText(panel)).toBeTruthy();
    expect(within(status).getByRole('link', { name: 'Download the agent' })).toBeTruthy();
  });

  it('shows the agent state and the account in the header, before the main column', () => {
    const agentState = 'No agent paired';
    const accountSlot = 'Account slot';
    const content = 'Player content';
    renderInLanguage(
      <Layout agent={<span>{agentState}</span>} account={<span>{accountSlot}</span>}>
        <p>{content}</p>
      </Layout>,
      ['en-US'],
    );
    const banner = screen.getByRole('banner');
    expect(within(banner).getByText(agentState)).toBeTruthy();
    expect(within(banner).getByText(accountSlot)).toBeTruthy();
    expect(within(screen.getByRole('main')).getByText(content)).toBeTruthy();
  });
});

describe('the recording notice (OBT-12)', () => {
  afterEach(() => {
    setTier('production');
  });

  it('shows nothing in the production tier', () => {
    renderInLanguage(<Layout>{null}</Layout>);
    expect(screen.queryByRole('note')).toBeNull();
  });

  it('says in English that everything is recorded in the full tier', () => {
    setTier('full');
    renderInLanguage(<Layout>{null}</Layout>, ['en-US']);
    expect(screen.getByRole('note').textContent).toContain('recorded for debugging');
  });

  it('says it in pt-BR', () => {
    setTier('full');
    renderInLanguage(<Layout>{null}</Layout>, ['pt-BR']);
    expect(screen.getByRole('note').textContent).toContain('gravado para depuração');
  });

  it('appears when the tier arrives after the first render', () => {
    renderInLanguage(<Layout>{null}</Layout>);
    expect(screen.queryByRole('note')).toBeNull();
    act(() => {
      setTier('full');
    });
    expect(screen.getByRole('note')).toBeTruthy();
  });
});
