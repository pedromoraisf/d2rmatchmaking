// The era of a declared character, changed from the profile (era-change ERC-07). The ladder stays declared once and has no
// control here. A "Change" button opens three native radio buttons with the declared era chosen; Save stays off until a
// different era is chosen, Cancel is always on, and a refusal is worded in the player's language.
import { Button } from '@d2rmm/design-system';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { Era } from '@d2rmm/contracts';
import { useTranslation } from 'react-i18next';
import type { ApiClient } from '../../shared/api-client.ts';
import { eraKey } from '../../shared/labels.ts';
import { tracedAction } from '../../shared/telemetry.ts';
import styles from './profile.module.css';

const ERAS: readonly Era[] = ['classic', 'lod', 'rotw'];
const GHOST = 'ghost' as const;

export interface EraChangeProps {
  characterId: string;
  characterName: string;
  /** The era the character holds now. */
  era: Era;
  client: ApiClient;
  /** Called after the era is stored, so the list is read again. */
  onChanged: () => void;
}

export function EraChange({ characterId, characterName, era, client, onChanged }: EraChangeProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<Era>(era);
  const [sending, setSending] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const closedView = useRef<HTMLDivElement>(null);
  const chosenRadio = useRef<HTMLInputElement>(null);
  const wasOpen = useRef(false);

  // Focus follows the control: into the radios when the form opens, back to "Change" when it closes.
  useEffect(() => {
    if (open) {
      chosenRadio.current?.focus();
    } else if (wasOpen.current) {
      closedView.current?.querySelector('button')?.focus();
    }
    wasOpen.current = open;
  }, [open]);

  function close() {
    setOpen(false);
    setRefusal(null);
    setChosen(era);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (chosen === era || sending) {
      return;
    }
    setSending(true);
    const saved = await tracedAction('site.change-era', () => client.changeEra(characterId, chosen));
    setSending(false);
    if (saved.ok) {
      setOpen(false);
      setRefusal(null);
      onChanged();
      return;
    }
    // The choice stays open and the card keeps the era it had (ERC-07).
    setRefusal(
      saved.failure === 'refused' && saved.eraRefusal !== undefined
        ? `characters.era.refusals.${saved.eraRefusal}`
        : 'characters.era.failed',
    );
  }

  if (!open) {
    return (
      <div ref={closedView}>
        <Button
          variant={GHOST}
          aria-label={t('characters.era.changeLabel', { name: characterName })}
          onClick={() => {
            setChosen(era);
            setOpen(true);
          }}
        >
          {t('characters.era.change')}
        </Button>
      </div>
    );
  }

  return (
    <form
      className={styles['declare']}
      onSubmit={(event) => void submit(event)}
      aria-label={t('characters.era.changeLabel', { name: characterName })}
    >
      <fieldset className={styles['group']}>
        <legend className={styles['legend']}>{t('characters.era.legend')}</legend>
        {ERAS.map((value) => (
          <label key={value} className={styles['choice']}>
            <input
              ref={value === era ? chosenRadio : undefined}
              type="radio"
              name={`era-${characterId}`}
              value={value}
              checked={chosen === value}
              onChange={() => setChosen(value)}
            />
            {t(eraKey(value))}
          </label>
        ))}
      </fieldset>
      <div className={styles['actions']}>
        <Button type="submit" disabled={chosen === era || sending}>
          {t('profile.characters.save')}
        </Button>
        <Button type="button" variant={GHOST} onClick={close}>
          {t('characters.era.cancel')}
        </Button>
      </div>
      {refusal === null ? null : (
        <p role="alert" className={styles['alert']}>
          {t(refusal)}
        </p>
      )}
    </form>
  );
}
