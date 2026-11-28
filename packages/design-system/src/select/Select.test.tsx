import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Select } from './Select.tsx';

const options = [
  <option key="n" value="normal">
    Normal
  </option>,
  <option key="h" value="hell">
    Hell
  </option>,
];

describe('Select (DSY-05, DSY-06, DSY-07)', () => {
  it('is a native select named by its label', () => {
    render(<Select label="Difficulty">{options}</Select>);
    const select = screen.getByRole('combobox', { name: 'Difficulty' });
    expect(select.tagName).toBe('SELECT');
  });

  it('takes focus by Tab and changes value', async () => {
    const user = userEvent.setup();
    render(<Select label="Difficulty">{options}</Select>);
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('combobox'));
    await user.selectOptions(screen.getByRole('combobox'), 'hell');
    expect((screen.getByRole('combobox') as HTMLSelectElement).value).toBe('hell');
  });

  it('reads its error with it and marks itself invalid', () => {
    render(
      <Select label="Difficulty" error="Choose one">
        {options}
      </Select>,
    );
    const select = screen.getByRole('combobox', { name: 'Difficulty' });
    expect(select.getAttribute('aria-invalid')).toBe('true');
    expect(select.getAttribute('aria-describedby')).toBe(screen.getByText('Choose one').id);
  });

  it('is not invalid without an error, and a disabled select is skipped', async () => {
    const user = userEvent.setup();
    render(
      <Select label="Difficulty" disabled>
        {options}
      </Select>,
    );
    expect(screen.getByRole('combobox').getAttribute('aria-invalid')).toBeNull();
    await user.tab();
    expect(document.activeElement).toBe(document.body);
  });
});
