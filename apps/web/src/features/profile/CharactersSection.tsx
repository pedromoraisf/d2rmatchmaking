// The characters the agent read (PRF-02 to PRF-04, FR-02): name, class, level, mode and unlocked difficulties; the
// player declares ladder and era once and may change the era later; a character without them says in words that it cannot queue. Nothing here adds a
// character by hand, the agent does.
import type { CharacterView } from '@d2rmm/contracts';
import { Panel, Tag } from '@d2rmm/design-system';
import { useTranslation } from 'react-i18next';
import type { ApiClient } from '../../shared/api-client.ts';
import { classKey, classMark, difficultyKey, eraKey, ladderKey, modeKey } from '../../shared/labels.ts';
import { DeclareForm } from './DeclareForm.tsx';
import { EraChange } from './EraChange.tsx';
import { characterState, UNDECLARED_REASON_KEY } from './profile-state.ts';
import styles from './profile.module.css';

const ACCENT = 'accent';
const OK = 'ok';
const NEUTRAL = 'neutral';

export interface CharactersSectionProps {
  characters: readonly CharacterView[];
  client: ApiClient;
  /** Called after a declaration or an era change is saved, so the list is read again. */
  onDeclared: () => void;
}

export function CharactersSection({ characters, client, onDeclared }: CharactersSectionProps) {
  const { t, i18n } = useTranslation();
  const joinWords = new Intl.ListFormat(i18n.language, { style: 'long', type: 'conjunction' });
  const heading = t('profile.characters.heading');
  return (
    <Panel heading={heading} aria-label={heading} headingLevel={2}>
      <p className={styles['muted']}>{t('profile.characters.intro')}</p>
      {characters.length === 0 ? (
        <p>{t('profile.characters.empty')}</p>
      ) : (
        <ul className={styles['cards']}>
          {characters.map((character) => {
            const ready = characterState(character) === 'ready';
            return (
              <li key={character.id} className={styles['card']}>
                <div className={styles['cardHead']}>
                  <span className={styles['mark']} aria-hidden="true">
                    {classMark(character.class)}
                  </span>
                  <div className={styles['cardId']}>
                    <p className={styles['cardName']}>{character.name}</p>
                    <p className={styles['muted']}>
                      <span>{t(classKey(character.class))}</span> ·{' '}
                      <span>{t('characters.level', { level: character.level })}</span> ·{' '}
                      <span>{t(modeKey(character.hardcore))}</span>
                    </p>
                  </div>
                  {ready ? <Tag tone={OK}>{t('profile.characters.ready')}</Tag> : null}
                </div>
                {/* The difficulties as tags; the sentence below says the same to a screen reader (SHL-04). */}
                <ul className={styles['tags']} aria-hidden="true">
                  {character.unlockedDifficulties.map((difficulty) => (
                    <li key={difficulty}>
                      <Tag tone={difficulty === 'hell' ? ACCENT : NEUTRAL}>
                        {t(difficultyKey(difficulty))}
                      </Tag>
                    </li>
                  ))}
                </ul>
                <p className={styles['srOnly']}>
                  {t('characters.unlocked', {
                    difficulties: joinWords.format(
                      character.unlockedDifficulties.map((difficulty) => t(difficultyKey(difficulty))),
                    ),
                  })}
                </p>
                {character.ladder !== null && character.era !== null ? (
                  <>
                    <p className={styles['declared']}>
                      <span>{t(ladderKey(character.ladder))}</span>
                      <span aria-hidden="true"> · </span>
                      <span>{t(eraKey(character.era))}</span>
                    </p>
                    {/* The ladder is declared once and has no control; only the era can change (ERC-07). */}
                    <EraChange
                      characterId={character.id}
                      characterName={character.name}
                      era={character.era}
                      client={client}
                      onChanged={onDeclared}
                    />
                  </>
                ) : (
                  <>
                    {/* In words, never by colour alone: this is why the character cannot queue (PRF-04). */}
                    <p className={styles['reason']}>{t(UNDECLARED_REASON_KEY)}</p>
                    <DeclareForm
                      characterId={character.id}
                      characterName={character.name}
                      client={client}
                      onDeclared={onDeclared}
                    />
                  </>
                )}
                <p className={styles['muted']}>
                  {t('characters.readAt', {
                    time: new Date(character.readAt).toLocaleString(i18n.language),
                  })}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}
