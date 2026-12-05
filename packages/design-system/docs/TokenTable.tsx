import tokensCss from '../tokens.css?raw';
import styles from './TokenTable.module.css';

// The documentation pages read their values from tokens.css itself, so a page cannot drift from the file (DSY-10).

const withoutComments = tokensCss.replace(/\/\*[\s\S]*?\*\//g, '');
const root = /^:root\s*\{([\s\S]*?)^\}/m.exec(withoutComments)?.[1] ?? '';
const tokens: [string, string][] = [...root.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [
  m[1] ?? '',
  (m[2] ?? '').trim(),
]);

export type TokenKind = 'colour' | 'type' | 'size' | 'radius' | 'border' | 'duration' | 'plain';

function sample(kind: TokenKind, name: string) {
  const v = `var(${name})`;
  switch (kind) {
    case 'colour':
      return <span className={styles['swatch']} style={{ background: v }} />;
    case 'type':
      return (
        <span
          className={styles['type']}
          style={name.startsWith('--font-') ? { fontFamily: v } : { fontSize: v }}
        >
          Cinzel Alegreya Saira 0123456789
        </span>
      );
    case 'size':
      return <span className={styles['bar']} style={{ width: v }} />;
    case 'radius':
      return <span className={styles['box']} style={{ borderRadius: v }} />;
    case 'border':
      return <span className={styles['box']} style={{ borderWidth: v }} />;
    case 'duration':
      return <span className={styles['motion']} style={{ animationDuration: v }} />;
    default:
      return null;
  }
}

/** A table of the custom properties whose name starts with one of `prefixes`, with a rendered sample of each. */
export function TokenTable({ prefixes, kind }: { prefixes: string[]; kind: TokenKind }) {
  const rows = tokens.filter(([name]) => prefixes.some((p) => name.startsWith(p)));
  return (
    <table className={styles['table']}>
      <thead>
        <tr>
          <th scope="col">Token</th>
          <th scope="col">Value</th>
          <th scope="col">Sample</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([name, value]) => (
          <tr key={name}>
            <th scope="row">
              <code>{name}</code>
            </th>
            <td>
              <code>{value}</code>
            </td>
            <td>{sample(kind, name)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
