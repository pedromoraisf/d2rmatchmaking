// PRF-04, PRF-05: the card on the profile and the queue's reason say the same words in both languages, so a player who
// is refused sees the sentence that is on the card. The room list's reason for a character without ladder and era reads
// `UNDECLARED_REASON_KEY` too; this pins the two sentences that exist today.
import { describe, expect, it } from 'vitest';
import en from '../../shared/locales/en.json';
import ptBR from '../../shared/locales/pt-BR.json';
import { UNDECLARED_REASON_KEY } from './profile-state.ts';

describe('the reason an undeclared character cannot queue (PRF-04, PRF-05)', () => {
  it('names the key the profile and the lists share', () => {
    expect(UNDECLARED_REASON_KEY).toBe('profile.characters.undeclared');
  });

  it.each([
    ['en', en],
    ['pt-BR', ptBR],
  ])('the card and the queue reason are one sentence in %s', (_name, file) => {
    expect(file.profile.characters.undeclared).toBe(file.queue.reasons.undeclared);
  });
});
