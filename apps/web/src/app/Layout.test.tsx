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

describe('Layout, landing frame (SHM-01, SHM-04, SHM-09)', () => {
  it('keeps the brand as the page heading by default', () => {
    renderInLanguage(<Layout>{null}</Layout>);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('D2R Match Making');
  });

  it('makes the brand a link to / and no heading on the landing, with its own anchors and no status column', () => {
    renderInLanguage(<Layout landing>{null}</Layout>);
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
    const banner = screen.getByRole('banner');
    expect(within(banner).getByRole('link', { name: 'D2R Match Making' }).getAttribute('href')).toBe('/');
    expect(within(banner).getByRole('link', { name: 'How it works' }).getAttribute('href')).toBe(
      '#how-it-works',
    );
    expect(within(banner).getByRole('link', { name: 'The agent' }).getAttribute('href')).toBe('#agent');
    expect(within(banner).queryByRole('link', { name: 'Open rooms' })).toBeNull();
    expect(screen.queryByRole('complementary')).toBeNull();
  });

  it('draws the brand mark from the mascot file the site serves, hidden from assistive technology', () => {
    const { container } = renderInLanguage(<Layout>{null}</Layout>);
    const mark = container.querySelector('header img');
    expect(mark?.getAttribute('src')).toBe('/brand/d2rmm-mascot-primary.svg');
    expect(mark?.getAttribute('alt')).toBe('');
  });

  it('leaves the download out of the status column when the page carries it itself', () => {
    renderInLanguage(<Layout showDownload={false}>{null}</Layout>);
    expect(screen.queryByRole('link', { name: 'Download the agent' })).toBeNull();
  });

  it('shows the notice, the trademark line and the source link in the footer, in both languages', () => {
    renderInLanguage(<Layout landing>{null}</Layout>, ['pt-BR']);
    const footer = screen.getByRole('contentinfo');
    expect(within(footer).getByText(/não é afiliado à Blizzard/u)).toBeTruthy();
    expect(
      within(footer).getByText('Diablo é uma marca registrada da Blizzard Entertainment, Inc.'),
    ).toBeTruthy();
    expect(within(footer).getByRole('link', { name: 'Código-fonte · MIT' }).getAttribute('href')).toBe(
      'https://github.com/pedromoraisf/d2rmatchmaking',
    );
  });
});

describe('Layout, wide frame (LYF-02, LYF-04)', () => {
  it('puts the status panels before the content, in reading order too, when wide', () => {
    renderInLanguage(
      <Layout wide status={<p data-testid="panel" />}>
        <p data-testid="content" />
      </Layout>,
    );
    const panel = screen.getByTestId('panel');
    const content = screen.getByTestId('content');
    expect(panel.compareDocumentPosition(content) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('keeps the status column after the content when not wide', () => {
    renderInLanguage(
      <Layout status={<p data-testid="panel" />}>
        <p data-testid="content" />
      </Layout>,
    );
    const panel = screen.getByTestId('panel');
    const content = screen.getByTestId('content');
    expect(content.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('gives the landing a main without padding and the other pages the usual one', () => {
    const { unmount } = renderInLanguage(<Layout landing>{null}</Layout>);
    const flush = screen.getByRole('main').className;
    unmount();
    renderInLanguage(<Layout>{null}</Layout>);
    expect(screen.getByRole('main').className).not.toBe(flush);
  });
});
