// The landing page as a whole (SHM-01, SHM-05, SHM-07): one level 1 heading, one download link, and calls that follow the API.
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { renderInLanguage } from '../../test/render.tsx';
import { HomePage, type HomePageProps } from './HomePage.tsx';

afterEach(cleanup);

const PROPS: HomePageProps = {
  bnetSignIn: true,
  bnetLoginPath: '/api/v1/auth/bnet/login',
  downloadUrl: 'https://example.test/setup.exe',
  policyPath: '/code-signing',
  sourceUrl: 'https://example.test/src',
  installerSigned: false,
};

describe('HomePage', () => {
  it('has exactly one level 1 heading, the headline', () => {
    renderInLanguage(<HomePage {...PROPS} />);
    const headings = screen.getAllByRole('heading', { level: 1 });
    expect(headings).toHaveLength(1);
    expect(headings[0]?.textContent).toBe('Find your party. Skip the lobby.');
  });

  it('has exactly one link named "Download the agent"', () => {
    renderInLanguage(<HomePage {...PROPS} />);
    expect(screen.getAllByRole('link', { name: 'Download the agent' })).toHaveLength(1);
  });

  it('has the anchors the header and the calls point to', () => {
    const { container } = renderInLanguage(<HomePage {...PROPS} />);
    for (const id of ['how-it-works', 'download', 'agent']) {
      expect(container.querySelector(`#${id}`), id).not.toBeNull();
    }
  });

  it('shows both sign-in calls, to the same address, only when the API offers sign-in', () => {
    const { unmount } = renderInLanguage(<HomePage {...PROPS} />);
    expect(screen.getByRole('link', { name: 'Browse open rooms' }).getAttribute('href')).toBe(
      PROPS.bnetLoginPath,
    );
    expect(screen.getByRole('link', { name: 'Sign in to start' }).getAttribute('href')).toBe(
      PROPS.bnetLoginPath,
    );
    unmount();
    renderInLanguage(<HomePage {...PROPS} bnetSignIn={false} />);
    expect(screen.queryByRole('link', { name: 'Browse open rooms' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Sign in to start' })).toBeNull();
  });

  it('loads no image but the two mascot files of the site', () => {
    const { container } = renderInLanguage(<HomePage {...PROPS} />);
    const sources = [...container.querySelectorAll('img')].map((image) => image.getAttribute('src'));
    for (const source of sources) {
      expect(source).toMatch(/^\/brand\/d2rmm-mascot-(primary|wink)\.svg$/u);
    }
  });
});
