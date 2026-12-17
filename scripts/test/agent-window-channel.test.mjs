// The diagnostics panel by build channel (AGW-14, design.md): the window is built for each channel and the output is scanned.
// A production bundle holds none of the panel's code, strings or chunk; a preview or staging bundle holds all of it; an
// unknown channel fails the build; no source file decides the panel's presence from a setting.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const agent = path.join(root, 'apps/agent');
const src = path.join(agent, 'src');

// What only the panel carries: its marker attribute, its locale keys, its labels' keys and its chunk's name.
export const PANEL_MARKERS = [
  'data-diagnostics-panel',
  'diagnostics.panel.',
  'diagnostics.screen.',
  'hotkeyPress',
];

const filesOf = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const file = path.join(dir, name);
    return statSync(file).isDirectory() ? filesOf(file) : [file];
  });

/** What of the panel a built folder holds: the markers found in its files and the chunks named after the panel. */
export function panelTraces(dir) {
  const files = filesOf(dir);
  const markers = PANEL_MARKERS.filter((marker) =>
    files.some((file) => /\.(js|css|html)$/.test(file) && readFileSync(file, 'utf8').includes(marker)),
  );
  const chunks = files
    .filter((file) => /diagnostics/i.test(path.basename(file)))
    .map((f) => path.basename(f));
  return { markers, chunks };
}

function build(channel) {
  const outDir = mkdtempSync(path.join(tmpdir(), 'agent-window-'));
  const env = { ...process.env };
  delete env.D2RMM_CHANNEL;
  if (channel !== undefined) env.D2RMM_CHANNEL = channel;
  const run = spawnSync(
    path.join(agent, 'node_modules/.bin/vite'),
    ['build', '--outDir', outDir, '--emptyOutDir'],
    { cwd: agent, env, encoding: 'utf8' },
  );
  return { outDir, status: run.status, output: `${run.stdout}${run.stderr}` };
}

test('a production build, with no channel or with production, holds no trace of the diagnostics panel', () => {
  for (const channel of [undefined, 'production']) {
    const built = build(channel);
    try {
      assert.equal(built.status, 0, built.output);
      const traces = panelTraces(built.outDir);
      assert.deepEqual(traces, { markers: [], chunks: [] }, `channel ${channel ?? 'unset'}`);
    } finally {
      rmSync(built.outDir, { recursive: true, force: true });
    }
  }
});

test('a preview and a staging build hold the panel: its marker, its strings and its chunk', () => {
  for (const channel of ['preview', 'staging']) {
    const built = build(channel);
    try {
      assert.equal(built.status, 0, built.output);
      const traces = panelTraces(built.outDir);
      assert.deepEqual(traces.markers, PANEL_MARKERS, channel);
      assert.ok(traces.chunks.length > 0, `${channel} has the panel's chunk`);
    } finally {
      rmSync(built.outDir, { recursive: true, force: true });
    }
  }
});

test('an unknown channel fails the build, whatever its spelling', () => {
  for (const channel of ['prod', 'Production', 'STAGING', '', 'release']) {
    const built = build(channel);
    try {
      assert.notEqual(built.status, 0, `"${channel}" must not build`);
      assert.match(built.output, /D2RMM_CHANNEL/, channel);
    } finally {
      rmSync(built.outDir, { recursive: true, force: true });
    }
  }
});

test('the scan refuses a production-shaped folder that carries the panel (the rule must reject its fixture)', () => {
  const traces = panelTraces(path.join(root, 'scripts/test/fixtures/agent-window-channel/leaky'));
  assert.deepEqual(traces.markers, PANEL_MARKERS);
});

const sources = () =>
  filesOf(src).filter((file) => /\.(ts|tsx)$/.test(file) && !/\.(test|stories)\.tsx?$/.test(file));
const rel = (file) => path.relative(src, file).split(path.sep).join('/');

test('nothing outside the panel folder and panelLoader imports the panel, and only panelLoader imports it dynamically', () => {
  for (const file of sources()) {
    const name = rel(file);
    if (name.startsWith('diagnostics/')) continue;
    const text = readFileSync(file, 'utf8');
    const imports = [...text.matchAll(/(?:from\s+|import\s*\(\s*)['"]([^'"]+)['"]/g)].map((m) => m[1]);
    const toPanel = imports.filter((target) => /(^|\/)diagnostics\//.test(target));
    if (name === 'window/panelLoader.ts') {
      assert.equal(toPanel.length, 2, 'a type import and the dynamic import, nothing else');
      assert.match(text, /__DIAGNOSTICS_BUILD__\s*\?/, 'the loader is chosen by the build constant');
    } else {
      assert.deepEqual(toPanel, [], `${name} must not import the diagnostics panel`);
    }
  }
});

test('no source decides the panel from a setting, the address, storage or a key press', () => {
  const forbidden = [
    /import\.meta\.env/,
    /localStorage/,
    /sessionStorage/,
    /location\.(search|hash)/,
    /URLSearchParams/,
  ];
  for (const file of sources()) {
    const text = readFileSync(file, 'utf8');
    for (const pattern of forbidden) {
      assert.doesNotMatch(text, pattern, `${rel(file)} reads ${pattern}`);
    }
  }
  assert.ok(existsSync(path.join(src, 'window/panelLoader.ts')));
});
