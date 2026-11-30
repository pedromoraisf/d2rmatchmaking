import type { OlHTMLAttributes } from 'react';
import { cx } from '../internal/cx.ts';
import styles from './Stepper.module.css';

export type StepState = 'reached' | 'current' | 'upcoming';

export interface StepperStep {
  id: string;
  /** The step's text (already translated). */
  label: string;
  state: StepState;
}

export interface StepperProps extends Omit<OlHTMLAttributes<HTMLOListElement>, 'children'> {
  /** Names the list (already translated), e.g. "Room stages". */
  label: string;
  steps: readonly StepperStep[];
  /** The words that say what a step's state is, for assistive technology and for a reader without colour (already translated). */
  stateLabels: Readonly<Record<StepState, string>>;
}

/**
 * The stage of a process as ordered steps. A state is told by a shape (a filled mark, a ring, an empty mark) and a word
 * for assistive technology, never by colour alone; the current step carries `aria-current="step"`.
 */
export function Stepper({ label, steps, stateLabels, className, ...rest }: StepperProps) {
  return (
    <ol {...rest} aria-label={label} className={cx(styles['stepper'], className)}>
      {steps.map((step) => (
        <li
          key={step.id}
          className={cx(styles['step'], styles[step.state])}
          aria-current={step.state === 'current' ? 'step' : undefined}
        >
          <span className={styles['mark']} aria-hidden="true" />
          <span className={styles['label']}>{step.label}</span>
          <span className={styles['state']}>{stateLabels[step.state]}</span>
        </li>
      ))}
    </ol>
  );
}
