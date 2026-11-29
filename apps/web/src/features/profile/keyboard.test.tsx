// PRF-14: the profile is operable by keyboard alone, in reading order, and a focused control shows a ring.
import { cleanup, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { AgentView, CharacterView, MeResponse } from '@d2rmm/contracts';
import { createApiClient } from '../../shared/api-client.ts';
import { renderInLanguage } from '../../test/render.tsx';
import { ProfilePage } from './ProfilePage.tsx';

afterEach(cleanup);

const zon: CharacterView = {
  id: 'character-zon',
  name: 'Zon',
  class: 'amazon',
  level: 60,
  hardcore: false,
  ladder: null,
  era: null,
  unlockedDifficulties: ['normal'],
  readAt: '2026-11-10T12:00:00.000Z',
};

const alice: MeResponse = { accountId: 'acc-1', displayName: 'Alice', region: 'americas' };
const agent: AgentView = {
  status: 'paired',
  agentId: 'agent-1',
  online: true,
  gameRunning: false,
  screen: 'UNKNOWN',
  lastSeenAt: '2026-11-29T12:00:00.000Z',
};

describe('the profile by keyboard (PRF-14)', () => {
  it('visits sign out, the agent controls, the two declaration groups, the language and the region, in that order', async () => {
    renderInLanguage(
      <ProfilePage
        session={alice}
        client={createApiClient(() => Promise.resolve(new Response(null, { status: 204 })))}
        agent={agent}
        pairing={null}
        onRevoked={() => undefined}
        characters={[zon]}
        onDeclared={() => undefined}
        onRegionChanged={() => undefined}
        onSignedOut={() => undefined}
      />,
    );
    const user = userEvent.setup();
    const visited: string[] = [];
    for (let step = 0; step < 7; step += 1) {
      await user.tab();
      const focused = document.activeElement as HTMLElement;
      visited.push(
        focused.getAttribute('aria-label') ??
          ((focused as HTMLInputElement).labels?.[0]?.textContent ?? focused.textContent ?? '').trim(),
      );
    }
    expect(visited).toStrictEqual([
      'Sign out',
      'Pair another PC',
      'Revoke agent',
      'Ladder',
      'Classic',
      'Language',
      'Region',
    ]);
    // A group of radio buttons is one stop, and Save is off until both groups are chosen, so it takes no focus yet.
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('every control that takes focus has a visible ring in the stylesheet', () => {
    const css = readFileSync(join(import.meta.dirname, 'profile.module.css'), 'utf8');
    expect(css).toMatch(/\.choice input:focus-visible\s*\{[^}]*outline:/u);
    expect(css).not.toMatch(/outline:\s*(none|0)/u);
  });
});
