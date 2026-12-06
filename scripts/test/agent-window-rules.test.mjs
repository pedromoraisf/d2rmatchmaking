// AGW-15: no string of the window is written in a component. The shared ESLint config forbids literal strings in JSX
// (`i18next/no-literal-string`, packages/config/eslint.mjs); this test proves the rule is on, as an error, for every
// component folder of the window, and that it is not switched off for a file of the window by a later block. The rule's
// own behaviour is the plugin's; `pnpm lint` runs it on every file.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const agent = path.join(root, 'apps/agent');
const { ESLint } = createRequire(path.join(agent, 'package.json'))('eslint');

const COMPONENTS = [
  'src/app/App.tsx',
  'src/window/WindowFrame.tsx',
  'src/window/StateViews.tsx',
  'src/window/PairView.tsx',
  'src/window/TermsViews.tsx',
  'src/window/OptionsView.tsx',
  'src/diagnostics/DiagnosticsPanel.tsx',
  'src/views/ConsentView.tsx',
  'src/views/HotkeysView.tsx',
  'src/views/TelemetryView.tsx',
];

test('the literal-string rule is an error for every component of the window', async () => {
  const eslint = new ESLint({ cwd: agent });
  for (const file of COMPONENTS) {
    const config = await eslint.calculateConfigForFile(path.join(agent, file));
    const setting = config.rules['i18next/no-literal-string'];
    assert.ok(Array.isArray(setting), `${file} has the rule`);
    assert.ok(setting[0] === 'error' || setting[0] === 2, `${file}: the rule is an error`);
    assert.equal(setting[1]?.mode, 'jsx-only', `${file}: the rule reads JSX`);
  }
});
