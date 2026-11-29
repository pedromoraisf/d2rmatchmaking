// The player's declaration of ladder and era for one character, made once (PRF-03, FR-02). Two groups of native radio
// buttons, usable by keyboard alone; Save stays off until both are chosen.
import { Button } from '@d2rmm/design-system';
import { useState, type FormEvent } from 'react';
import type { DeclaredLadder, Era } from '@d2rmm/contracts';
import { useTranslation } from 'react-i18next';
import type { ApiClient } from '../../shared/api-client.ts';
import { eraKey, ladderKey } from '../../shared/labels.ts';
import styles from './profile.module.css';

const LADDERS: readonly DeclaredLadder[] = ['ladder', 'non-ladder'];
const ERAS: readonly Era[] = ['classic', 'lod', 'rotw'];

export interface DeclareFormProps {
  characterId: string;
  characterName: string;
  client: ApiClient;
  /** Called after the declaration is saved, so the list is read again. */
  onDeclared: () => void;
}

export function DeclareForm({ characterId, characterName, client, onDeclared }: DeclareFormProps) {
  const { t } = useTranslation();
  const [ladder, setLadder] = useState<DeclaredLadder | null>(null);
  const [era, setEra] = useState<Era | null>(null);
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (ladder === null || era === null) {
      return;
    }
    setSending(true);
    const saved = await client.declareCharacter(characterId, { ladder, era });
    setSending(false);
    setFailed(!saved.ok);
    if (saved.ok) {
      onDeclared();
    }
  }

  return (
    <form
      className={styles['declare']}
      onSubmit={(event) => void submit(event)}
      aria-label={t('characters.declare.formLabel', { name: characterName })}
    >
      <fieldset className={styles['group']}>
        <legend className={styles['legend']}>{t('characters.declare.ladderLegend')}</legend>
        {LADDERS.map((value) => (
          <label key={value} className={styles['choice']}>
            <input
              type="radio"
              name={`declare-${characterId}-ladder`}
              value={value}
              checked={ladder === value}
              onChange={() => setLadder(value)}
            />
            {t(ladderKey(value))}
          </label>
        ))}
      </fieldset>
      <fieldset className={styles['group']}>
        <legend className={styles['legend']}>{t('characters.declare.eraLegend')}</legend>
        {ERAS.map((value) => (
          <label key={value} className={styles['choice']}>
            <input
              type="radio"
              name={`declare-${characterId}-era`}
              value={value}
              checked={era === value}
              onChange={() => setEra(value)}
            />
            {t(eraKey(value))}
          </label>
        ))}
      </fieldset>
      <div className={styles['actions']}>
        <Button type="submit" disabled={ladder === null || era === null || sending}>
          {t('profile.characters.save')}
        </Button>
      </div>
      {failed ? (
        <p role="alert" className={styles['alert']}>
          {t('characters.declare.failed')}
        </p>
      ) : null}
    </form>
  );
}
