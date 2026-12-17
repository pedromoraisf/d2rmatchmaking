// AGW-16, NFR-13: every text and mark pair the window's own styles use passes AA, measured on the resolved tokens of the
// design system. The components carry their own manifests (packages/design-system); these are the pairs of
// `WindowFrame.module.css`, `DiagnosticsPanel.module.css` and `Options.module.css`.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { failures } from '../../packages/design-system/src/contrast.ts';
import { resolveToken, rootTokens } from '../../packages/design-system/src/test-support/tokens.ts';

const PAIRS = [
  // the frame, the status line, the lines of text and the version
  { fg: '--color-text', bg: '--color-surface-page', kind: 'text' },
  { fg: '--color-text-muted', bg: '--color-surface-page', kind: 'text' },
  { fg: '--color-text-accent', bg: '--color-surface-page', kind: 'text' },
  // the error line of the terms screens: text in the text colour, the error mark as a bar beside it (a colour is never alone)
  { fg: '--color-status-error', bg: '--color-surface-page', kind: 'mark' },
  // text on a panel (the full terms, the options rows, the diagnostics panel)
  { fg: '--color-text', bg: '--color-surface-panel', kind: 'text' },
  { fg: '--color-text-muted', bg: '--color-surface-panel', kind: 'text' },
  { fg: '--color-text-accent', bg: '--color-surface-panel', kind: 'text' },
  // the hotkey field, its edge and its focus ring
  { fg: '--color-text', bg: '--color-surface-raised', kind: 'text' },
  { fg: '--color-border-control', bg: '--color-surface-page', kind: 'mark' },
  { fg: '--color-focus', bg: '--color-surface-page', kind: 'mark' },
];

test('every colour pair of the agent window passes its WCAG AA minimum', () => {
  const tokens = rootTokens();
  const bad = failures(PAIRS, (token) => {
    assert.ok(tokens.has(token), `${token} is not in tokens.css`);
    return resolveToken(token, tokens);
  });
  assert.deepEqual(
    bad.map((f) => `${f.pair.fg} on ${f.pair.bg}: ${f.ratio.toFixed(2)} < ${f.minimum}`),
    [],
  );
});
