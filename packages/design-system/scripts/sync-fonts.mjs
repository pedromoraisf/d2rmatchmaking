// Copies the Latin woff2 subsets and the licences of the three families from the @fontsource packages (devDependencies)
// into fonts/ (DSY-02). Run after changing a weight: `pnpm --filter @d2rmm/design-system sync-fonts`, then commit fonts/.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, '..', 'fonts');
const require = createRequire(import.meta.url);

/** The families and weights tokens.css declares. */
export const FAMILIES = [
  { package: 'cinzel', family: 'Cinzel', weights: [500, 600, 700] },
  { package: 'alegreya-sans', family: 'Alegreya Sans', weights: [400, 500, 700] },
  { package: 'saira-condensed', family: 'Saira Condensed', weights: [500, 600, 700] },
];

mkdirSync(out, { recursive: true });
for (const { package: pkg, weights } of FAMILIES) {
  const root = dirname(require.resolve(`@fontsource/${pkg}/package.json`));
  for (const weight of weights) {
    copyFileSync(
      join(root, 'files', `${pkg}-latin-${weight}-normal.woff2`),
      join(out, `${pkg}-latin-${weight}.woff2`),
    );
  }
  writeFileSync(join(out, `${pkg}-OFL.txt`), readFileSync(join(root, 'LICENSE'), 'utf8'));
}
process.stdout.write(`fonts: ${FAMILIES.length} families written to ${out}\n`);
