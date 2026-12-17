// The landing's sections (SHM-01, SHM-05, SHM-06, SHM-07): what each one says, and the calls that depend on the API.
import { cleanup, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { renderInLanguage } from '../../test/render.tsx';
import { AgentSection } from './AgentSection.tsx';
import { DownloadSection } from './DownloadSection.tsx';
import { FeatureCards } from './FeatureCards.tsx';
import { FinalCall } from './FinalCall.tsx';
import { Hero } from './Hero.tsx';
import { HowItStarts } from './HowItStarts.tsx';
import { WhySection } from './WhySection.tsx';

afterEach(cleanup);

const LOGIN = '/api/v1/auth/bnet/login';
const DOWNLOAD = 'https://example.test/setup.exe';

describe('Hero', () => {
  it('has the one level 1 heading, the line and both calls when Battle.net sign-in is offered', () => {
    renderInLanguage(<Hero bnetSignIn bnetLoginPath={LOGIN} />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Find your party. Skip the lobby.');
    expect(screen.getByText('Matchmaking and open rooms · Diablo II: Resurrected')).toBeTruthy();
    expect(
      screen.getByText('Open rooms with the filters the game never had. You play. We organize.'),
    ).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Browse open rooms' }).getAttribute('href')).toBe(LOGIN);
    expect(screen.getByRole('link', { name: 'See how it works' }).getAttribute('href')).toBe('#how-it-works');
  });

  it('shows no sign-in call that leads nowhere when the API does not offer Battle.net sign-in', () => {
    renderInLanguage(<Hero bnetSignIn={false} bnetLoginPath={LOGIN} />);
    expect(screen.queryByRole('link', { name: 'Browse open rooms' })).toBeNull();
    expect(screen.getByRole('link', { name: 'See how it works' })).toBeTruthy();
  });

  it('speaks Portuguese', () => {
    renderInLanguage(<Hero bnetSignIn bnetLoginPath={LOGIN} />, ['pt-BR']);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Encontre seu grupo. Pule o lobby.');
  });
});

describe('WhySection and FeatureCards', () => {
  it('explains the lobby and lists what to filter by', () => {
    renderInLanguage(<WhySection />);
    expect(
      screen.getByRole('heading', { level: 2, name: 'A timeless classic, finally organized' }),
    ).toBeTruthy();
    expect(screen.getByText('Hell')).toBeTruthy();
    expect(screen.getByText('Only rooms with a free slot')).toBeTruthy();
  });

  it('shows the five features and no rating, season or ranking claim', () => {
    const { container } = renderInLanguage(<FeatureCards />);
    const titles = screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent);
    expect(titles).toEqual([
      'Open rooms with filters',
      'Quick match with a ready check',
      'Presence you can trust',
      'Game names, generated',
      'English and Portuguese',
    ]);
    expect(container.textContent).not.toMatch(/ELO|rating|season|ranking/iu);
  });
});

describe('AgentSection', () => {
  it('says what the agent never does', () => {
    renderInLanguage(<AgentSection />);
    const never = screen.getByRole('heading', { level: 3, name: 'What it never does' }).closest('section');
    expect(never).not.toBeNull();
    const items = within(never as HTMLElement)
      .getAllByRole('listitem')
      .map((item) => item.textContent);
    expect(items).toContain('Never reads or writes game memory.');
    expect(items).toContain('Never sends clicks or keys into the game.');
    expect(items).toContain('Never captures anything outside the game window.');
  });

  it('names the open source licence', () => {
    renderInLanguage(<AgentSection />);
    expect(screen.getByText(/MIT licence/u)).toBeTruthy();
  });
});

describe('HowItStarts', () => {
  it('lists the four steps in order', () => {
    renderInLanguage(<HowItStarts />);
    const steps = screen
      .getAllByRole('listitem')
      .map((item) => within(item).getByRole('heading').textContent);
    expect(steps).toEqual([
      'Sign in with Battle.net',
      'Download and install the agent',
      'Accept the capture terms and read the code',
      'Type the code here',
    ]);
  });

  it('is the target of the hero call and can take the focus', () => {
    const { container } = renderInLanguage(<HowItStarts />);
    const target = container.querySelector('#how-it-works');
    expect(target?.getAttribute('tabindex')).toBe('-1');
  });
});

describe('DownloadSection', () => {
  const props = { downloadUrl: DOWNLOAD, policyPath: '/code-signing', sourceUrl: 'https://example.test/src' };

  it('has one download link, with the SmartScreen note in the same paragraph while the installer is unsigned', () => {
    renderInLanguage(<DownloadSection {...props} installerSigned={false} />);
    const links = screen.getAllByRole('link', { name: 'Download the agent' });
    expect(links).toHaveLength(1);
    expect(links[0]?.getAttribute('href')).toBe(DOWNLOAD);
    const note = screen.getByText(
      'The installer is not code-signed yet, so Windows SmartScreen may warn you before it runs.',
    );
    expect(links[0]?.parentElement?.contains(note)).toBe(true);
  });

  it('drops the note once the installer is signed', () => {
    renderInLanguage(<DownloadSection {...props} installerSigned />);
    expect(screen.queryByText(/SmartScreen/u)).toBeNull();
  });

  it('links to the signing policy and the source', () => {
    renderInLanguage(<DownloadSection {...props} installerSigned={false} />);
    expect(screen.getByRole('link', { name: 'Code signing policy' }).getAttribute('href')).toBe(
      '/code-signing',
    );
    expect(screen.getByRole('link', { name: 'Source code · MIT' }).getAttribute('href')).toBe(
      'https://example.test/src',
    );
  });
});

describe('FinalCall', () => {
  it('signs in with the same address as the hero, and sends the visitor to the download', () => {
    renderInLanguage(<FinalCall bnetSignIn bnetLoginPath={LOGIN} />);
    expect(screen.getByRole('link', { name: 'Sign in to start' }).getAttribute('href')).toBe(LOGIN);
    expect(screen.getByRole('link', { name: 'Get the agent' }).getAttribute('href')).toBe('#download');
    expect(screen.queryByRole('link', { name: 'Download the agent' })).toBeNull();
  });

  it('offers no sign-in without Battle.net', () => {
    renderInLanguage(<FinalCall bnetSignIn={false} bnetLoginPath={LOGIN} />);
    expect(screen.queryByRole('link', { name: 'Sign in to start' })).toBeNull();
  });
});
