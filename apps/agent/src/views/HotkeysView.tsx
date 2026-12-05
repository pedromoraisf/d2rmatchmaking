// The hotkey part of the window (AST-01): the key the agent registers to accept a ready check, with a field to change it.
// The window holds no rule: the core refuses a combination and the window shows the reason it names.
import { Button } from '@d2rmm/design-system';
import { useState } from 'react';
import type { Translate } from '../shared/labels.ts';
import styles from './Options.module.css';

// The reasons the core gives for a refused combination; anything else reads as "could not save".
const REFUSALS = [
  'no-modifier',
  'needs-ctrl-or-alt',
  'reserved',
  'confirming-key',
  'unsupported-key',
] as const;

export function refusalKey(reason: unknown): string {
  return typeof reason === 'string' && (REFUSALS as readonly string[]).includes(reason)
    ? `hotkeys.refused.${reason}`
    : 'hotkeys.refused.not-saved';
}

interface HotkeysViewProps {
  hotkey: string;
  translate: Translate;
  // Resolves when the core stored the combination; rejects with the reason code when it refused it.
  onChange: (combination: string) => Promise<void>;
}

interface RowProps {
  current: string;
  translate: Translate;
  onChange: HotkeysViewProps['onChange'];
}

function HotkeyRow({ current, translate, onChange }: RowProps) {
  const [draft, setDraft] = useState(current);
  const [message, setMessage] = useState<{ key: string; failed: boolean } | null>(null);
  const label = translate('hotkeys.accept');
  const saveLabel = translate('hotkeys.save');
  const save = () => {
    onChange(draft).then(
      () => setMessage({ key: 'hotkeys.saved', failed: false }),
      (reason: unknown) => setMessage({ key: refusalKey(reason), failed: true }),
    );
  };
  return (
    <li>
      <label>
        {label}
        <input
          className={styles['field']}
          type="text"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
        />
      </label>
      <Button onClick={save}>{saveLabel}</Button>
      {message === null ? null : <p role={message.failed ? 'alert' : 'status'}>{translate(message.key)}</p>}
    </li>
  );
}

export function HotkeysView({ hotkey, translate, onChange }: HotkeysViewProps) {
  const heading = translate('hotkeys.heading');
  return (
    <section aria-labelledby="hotkeys-heading">
      <h2 id="hotkeys-heading">{heading}</h2>
      <ul>
        <HotkeyRow key={hotkey} current={hotkey} translate={translate} onChange={onChange} />
      </ul>
    </section>
  );
}
