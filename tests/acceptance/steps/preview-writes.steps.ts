// Steps of preview-writes (PVW-01 to PVW-05): a write and a browser telemetry batch sent with the player's session from the
// address of a feature preview. Black box: HTTP to the staging API (or to the API with the mode off), the preview's address
// sent as the request's `Origin`. The sign-in, the characters and "the answer is" steps are the existing ones.
import { MeResponse, MyCharactersResponse } from '@d2rmm/contracts';
import { expect } from '@playwright/test';
import { Given, Then, When } from '../fixtures.ts';
import { SESSION_COOKIE, type World } from '../support/world.ts';
import { declarationOf, declareAs, registerAs, registrationOf, rememberIdsOf } from './characters.steps.ts';

/** What the scenario calls the site's own address. */
const OWN_ADDRESS = "the site's own address";
const PREVIEW = 'https://feat-f3-demo.d2rmatchmaking.pages.dev';
const RELAY_PATH = '/v1/telemetry/traces';

function originOf(world: World, text: string): string {
  return text === OWN_ADDRESS ? world.site.site : text;
}

// PVW-01, PVW-03, PVW-04: the player declares from an address.
When(
  /^(\w+) declares "([^"]+)" as (ladder|non-ladder), (.+) from "([^"]+)"$/,
  async ({ world }, actor: string, characterName: string, ladder: string, era: string, origin: string) => {
    await declareAs(world, actor, characterName, declarationOf(ladder, era), {
      origin: originOf(world, origin),
      withSession: true,
    });
  },
);

// PVW-05: the same write from a preview's address, without the session.
When(
  /^(\w+) declares "([^"]+)" as (ladder|non-ladder), (.+) from a preview's address without a session$/,
  async ({ world }, actor: string, characterName: string, ladder: string, era: string) => {
    await declareAs(world, actor, characterName, declarationOf(ladder, era), {
      origin: PREVIEW,
      withSession: false,
    });
  },
);

// PVW-05: a route with no body schema answers its guard first, so a body that is not JSON is 403.
When(
  /^(\w+) signs out from a preview's address with a body that is not JSON$/,
  async ({ world }, name: string) => {
    const session = await world.sessionOf(name);
    const response = await fetch(`${world.site.api}/v1/auth/logout`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain', Origin: PREVIEW, Cookie: `${SESSION_COOKIE}=${session}` },
      body: 'not json',
      signal: AbortSignal.timeout(10_000),
    });
    world.last = { status: response.status, body: await response.json().catch(() => undefined) };
  },
);

Then(/^(\w+) is still signed in$/, async ({ world }, name: string) => {
  const session = await world.sessionOf(name);
  const response = await fetch(`${world.site.api}/v1/me`, {
    headers: { Cookie: `${SESSION_COOKIE}=${session}` },
    signal: AbortSignal.timeout(10_000),
  });
  expect(response.status, 'the account is still read with the session').toBe(200);
});

Then(
  /^"([^"]+)" is declared as (ladder|non-ladder), (.+)$/,
  async ({ world }, characterName: string, ladder: string, era: string) => {
    const owner = world.lastOwner;
    if (owner === undefined) {
      throw new Error('no player has a character in this scenario');
    }
    const session = await world.sessionOf(owner);
    const response = await fetch(`${world.site.api}/v1/me/characters`, {
      headers: { Cookie: `${SESSION_COOKIE}=${session}` },
      signal: AbortSignal.timeout(10_000),
    });
    expect(response.status, 'the character list answer').toBe(200);
    const listed = MyCharactersResponse.parse(await response.json()).characters.find(
      (character) => character.name.toLowerCase() === characterName.toLowerCase(),
    );
    const wanted = declarationOf(ladder, era);
    expect(listed?.ladder, 'the declared ladder').toBe(wanted.ladder);
    expect(listed?.era, 'the declared era').toBe(wanted.era);
  },
);

// PVW-02, PVW-03: the browser's batch of spans, sent with the player's session cookie from an address.
When(
  /^(\w+)'s browser sends a batch of spans from "([^"]+)"$/,
  async ({ world }, name: string, origin: string) => {
    const session = await world.sessionOf(name);
    const response = await fetch(`${world.site.api}${RELAY_PATH}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: originOf(world, origin),
        Cookie: `${SESSION_COOKIE}=${session}`,
      },
      body: JSON.stringify({ resourceSpans: [] }),
      signal: AbortSignal.timeout(10_000),
    });
    world.last = { status: response.status, body: await response.json().catch(() => undefined) };
  },
);

Then('the relay accepts the batch', ({ world }) => {
  expect(world.last?.status, 'the relay answer').toBe(202);
});

Then(/^the relay refuses the batch with (\d+)$/, ({ world }, code: string) => {
  expect(world.last?.status, 'the relay answer').toBe(Number(code));
});

/** The value of a named cookie among Set-Cookie headers. */
function cookieOf(setCookies: readonly string[], name: string): string | undefined {
  return setCookies
    .find((value) => value.startsWith(`${name}=`))
    ?.slice(name.length + 1)
    .split(';')[0];
}

/**
 * Signs a BattleTag in on an API whose site address nothing serves: the login, the provider's authorize redirect, and the
 * callback opened on the API itself (the Pages proxy that would carry `<site>/api/...` to it is not there).
 */
async function signInOnApi(world: World, battletag: string): Promise<{ accountId: string; session: string }> {
  const { api, site } = world.site;
  world.stack.battleNet.willSignIn(battletag);
  const login = await fetch(`${api}/v1/auth/bnet/login`, {
    redirect: 'manual',
    signal: AbortSignal.timeout(10_000),
  });
  const state = cookieOf(login.headers.getSetCookie(), '__Host-d2rmm_oauth');
  const authorizeUrl = login.headers.get('location');
  if (login.status !== 302 || state === undefined || authorizeUrl === null) {
    throw new Error(`the Battle.net login of "${battletag}" answered ${login.status}`);
  }
  const authorized = await fetch(authorizeUrl, { redirect: 'manual', signal: AbortSignal.timeout(10_000) });
  const callbackUrl = authorized.headers.get('location');
  if (authorized.status !== 302 || callbackUrl === null) {
    throw new Error(`the Battle.net authorize of "${battletag}" answered ${authorized.status}`);
  }
  const callback = await fetch(callbackUrl.replace(`${site}/api`, api), {
    redirect: 'manual',
    headers: { Cookie: `__Host-d2rmm_oauth=${state}` },
    signal: AbortSignal.timeout(10_000),
  });
  const session = cookieOf(callback.headers.getSetCookie(), SESSION_COOKIE);
  if (callback.status !== 302 || session === undefined) {
    throw new Error(`the Battle.net callback of "${battletag}" answered ${callback.status} with no session`);
  }
  const me = await fetch(`${api}/v1/me`, {
    headers: { Cookie: `${SESSION_COOKIE}=${session}` },
    signal: AbortSignal.timeout(10_000),
  });
  expect(me.status, 'the account after the sign-in').toBe(200);
  return { accountId: MeResponse.parse(await me.json()).accountId, session };
}

// PVW-04: a player of the API that has the preview mode off, signed in with Battle.net (that API has no test sign-in).
Given(
  /^"(\w+)" is signed in with Battle\.net on that API and has a character "([^"]+)" the agent read$/,
  async ({ world }, name: string, characterName: string) => {
    const signedIn = await signInOnApi(world, `${name}#0001`);
    const player = world.player(name);
    player.accountId = signedIn.accountId;
    player.session = signedIn.session;
    await world.pairAgent(name);
    const batch = registrationOf({
      name: characterName,
      level: '88',
      mode: 'hardcore',
      characterClass: 'Paladin',
      difficulties: 'Normal, Nightmare and Hell',
    });
    const answer = await registerAs(world, name, batch);
    expect(answer.status, `the registration of "${characterName}" is accepted`).toBe(204);
    await rememberIdsOf(world, name);
  },
);
