// Steps of pairing-code-fix (PCF-01 to PCF-05): the code typed as the agent window shows it, and the API given a code
// written with separators. "the site shows", "the agent receives its token when it claims" and "the answer is" are the
// existing steps (agents, site, open-rooms).
import { When } from '../fixtures.ts';
import { submitPairingCode, type World } from '../support/world.ts';
import { typeShownCodeOnSite } from './agents.steps.ts';
import { keep } from './open-rooms.steps.ts';

/** Each form of the outline, written from the six digits the agent showed. */
const FORMS: Readonly<Record<string, (code: string) => string>> = {
  'in two groups of three with a space': (code) => `${code.slice(0, 3)} ${code.slice(3)}`,
  'in two groups of three with a hyphen': (code) => `${code.slice(0, 3)}-${code.slice(3)}`,
  'with spaces before, inside and after it': (code) => ` ${code.slice(0, 3)} ${code.slice(3)} `,
};

function shownCodeOf(world: World): string {
  const code = world.shownCode;
  if (code === undefined) {
    throw new Error('no pairing code is shown in this scenario');
  }
  return code;
}

/** Submits the text through the player's session, as the site does, and keeps the answer for "the answer is". */
async function submitAs(world: World, name: string, text: string): Promise<void> {
  const answer = await submitPairingCode(world.site, await world.sessionOf(name), text);
  const body = typeof answer.body === 'object' && answer.body !== null ? answer.body : {};
  keep(world, { status: answer.status, body: body as never });
}

When(/^"(.+)" types that code on the site as the agent window shows it$/, async ({ world }, name: string) => {
  await typeShownCodeOnSite(world, name);
});

When(/^"(.+)" submits that code to the API written (.+)$/, async ({ world }, name: string, form: string) => {
  const write = FORMS[form];
  if (write === undefined) {
    throw new Error(`unknown written form "${form}"`);
  }
  await submitAs(world, name, write(shownCodeOf(world)));
});

When(/^"(.+)" submits that code to the API with its last digit removed$/, async ({ world }, name: string) => {
  await submitAs(world, name, shownCodeOf(world).slice(0, -1));
});
