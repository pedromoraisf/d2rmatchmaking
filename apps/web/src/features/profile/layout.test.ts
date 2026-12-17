// PRF-14: the profile fills a phone. A stylesheet cannot be measured here (the 390 and 360 px check is the acceptance
// scenario `@PRF-14`), so this pins the rules that keep it from scrolling sideways: the column never has a fixed width,
// its grid items may shrink, long text wraps, and the rows and groups wrap instead of overflowing.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(import.meta.dirname, 'profile.module.css'), 'utf8');
const rule = (selector: string): string => {
  const match = new RegExp(`(?:^|\\n)${selector.replace('.', '\\.')}\\s*\\{([^}]*)\\}`, 'u').exec(css);
  if (match === null) throw new Error(`no rule for ${selector}`);
  return match[1] ?? '';
};

describe('the profile stylesheet on a phone (PRF-14)', () => {
  it('the page is a fluid column with a maximum, never a fixed width', () => {
    const page = rule('.page');
    expect(page).toMatch(/width:\s*100%/u);
    expect(page).toMatch(/max-width:\s*48rem/u);
    expect(page).toMatch(/min-width:\s*0/u);
  });

  it('declares no width in pixels, apart from the hidden text for screen readers', () => {
    expect(css.replace(/\.srOnly\s*\{[^}]*\}/u, '')).not.toMatch(/width:\s*\d+px/u);
  });

  it.each(['.row', '.group', '.cardHead', '.actions'])('%s wraps instead of overflowing', (selector) => {
    expect(rule(selector)).toMatch(/flex-wrap:\s*wrap/u);
  });

  it.each(['.name', '.cardName'])('%s breaks a long word', (selector) => {
    expect(rule(selector)).toMatch(/overflow-wrap:\s*anywhere/u);
  });

  it.each(['.card', '.rowText', '.cardId'])('%s may shrink inside its grid or row', (selector) => {
    expect(rule(selector)).toMatch(/min-width:\s*0/u);
  });
});
