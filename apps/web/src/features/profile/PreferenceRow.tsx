// One row of the Preferences list: a label, a short help line and a control (PRF-12). Every preference is one of these,
// so a later feature adds its own row (the sightings switch, F4) without changing the list. The control is passed in
// and is named by the label.
import { useId, type ReactNode } from 'react';
import styles from './profile.module.css';

export interface PreferenceRowProps {
  /** The row's label; left out when the control brings its own visible label (a `Select`). */
  label?: ReactNode;
  help: ReactNode;
  /** Receives the id of the help line, for `aria-describedby`, and renders the control. */
  children: (helpId: string) => ReactNode;
}

export function PreferenceRow({ label, help, children }: PreferenceRowProps) {
  const helpId = useId();
  return (
    <li className={styles['row']}>
      <div className={styles['rowText']}>
        {label === undefined ? null : <p className={styles['rowLabel']}>{label}</p>}
        <p id={helpId} className={styles['rowHelp']}>
          {help}
        </p>
      </div>
      <div className={styles['rowControl']}>{children(helpId)}</div>
    </li>
  );
}
