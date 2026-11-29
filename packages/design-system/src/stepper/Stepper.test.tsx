import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Stepper, type StepperStep } from './Stepper.tsx';

const stateLabels = { reached: 'Reached', current: 'Current step', upcoming: 'To come' };
const steps: StepperStep[] = [
  { id: 'formed', label: 'Formed', state: 'reached' },
  { id: 'awaiting', label: 'Awaiting host', state: 'current' },
  { id: 'created', label: 'Created', state: 'upcoming' },
  { id: 'active', label: 'Active', state: 'upcoming' },
];

describe('Stepper (RSC-02)', () => {
  it('is a labelled ordered list with one item per step', () => {
    render(<Stepper label="Room stages" steps={steps} stateLabels={stateLabels} />);
    const list = screen.getByRole('list', { name: 'Room stages' });
    expect(list.tagName).toBe('OL');
    expect(within(list).getAllByRole('listitem')).toHaveLength(4);
  });

  it('exposes only the current step as the current step', () => {
    render(<Stepper label="Room stages" steps={steps} stateLabels={stateLabels} />);
    const items = screen.getAllByRole('listitem');
    expect(items.map((item) => item.getAttribute('aria-current'))).toEqual([null, 'step', null, null]);
  });

  it('says each step state in words as well as by shape', () => {
    render(<Stepper label="Room stages" steps={steps} stateLabels={stateLabels} />);
    const items = screen.getAllByRole('listitem');
    expect(items[0]?.textContent).toContain('Reached');
    expect(items[1]?.textContent).toContain('Current step');
    expect(items[3]?.textContent).toContain('To come');
  });

  it('is not interactive', () => {
    render(<Stepper label="Room stages" steps={steps} stateLabels={stateLabels} />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
  });
});
