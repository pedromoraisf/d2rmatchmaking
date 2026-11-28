import tokensCss from '../tokens.css?raw';
import { ratio } from '../src/contrast.ts';
import styles from './TokenTable.module.css';

// The tones the identity did not name and a component needed, with the contrast that justifies each, measured from the
// values in tokens.css (so the page cannot drift from the file).

const withoutComments = tokensCss.replace(/\/\*[\s\S]*?\*\//g, '');
const root = /^:root\s*\{([\s\S]*?)^\}/m.exec(withoutComments)?.[1] ?? '';
const value = (name: string): string => {
  const found = new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`).exec(root)?.[1];
  if (found === undefined) throw new Error(`${name} is not a colour of tokens.css`);
  return found;
};

const ROWS: { token: string; against: string; why: string }[] = [
  {
    token: '--color-blood-mid',
    against: '--color-bone',
    why: 'Text on the Accept button. The approved blood gives bone text only 4.48:1, under AA, so the button starts from this tone; blood itself stays for marks.',
  },
  {
    token: '--color-blood-deep',
    against: '--color-bone',
    why: 'The foot of the Accept gradient.',
  },
  {
    token: '--color-gold-deep',
    against: '--color-on-gold',
    why: 'The foot of the gold gradient: dark text on the primary button stays above AA.',
  },
];

export function DerivedTones() {
  return (
    <table className={styles['table']}>
      <thead>
        <tr>
          <th scope="col">Derived tone</th>
          <th scope="col">Text on it</th>
          <th scope="col">Contrast</th>
          <th scope="col">Why</th>
        </tr>
      </thead>
      <tbody>
        {ROWS.map(({ token, against, why }) => (
          <tr key={token}>
            <th scope="row">
              <code>{token}</code> <code>{value(token)}</code>
            </th>
            <td>
              <code>{against}</code>
            </td>
            <td>{ratio(value(token), value(against)).toFixed(2)}:1</td>
            <td>{why}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
