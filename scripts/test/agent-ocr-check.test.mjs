// The maintainer's Windows OCR check (scripts/agent/ocr-check.mjs): the folder's problems and the nextest arguments are pure;
// nothing here runs the OCR engine or reads a screenshot.
import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';

import { SCREENSHOTS, folderProblems, nextestArgs } from '../agent/ocr-check.mjs';

const folder = path.join('/shots', 'party');
const everyFileExists = () => true;
const isFolder = () => true;

test('the check names the three Party screenshots and the two character screenshots it reads', () => {
  assert.deepEqual(SCREENSHOTS, [
    'maintainer-party-revealed.png',
    'maintainer-party-revealed-tooltip.png',
    'maintainer-party-masked.png',
    'maintainer-select-screen.png',
    'maintainer-select-difficulty.png',
  ]);
});

test('a folder with the five screenshots has no problem', () => {
  assert.deepEqual(folderProblems(folder, everyFileExists, isFolder), []);
});

test('no folder argument is a problem, and asks for one', () => {
  assert.deepEqual(folderProblems(undefined, everyFileExists, isFolder), [
    'give the folder of the three screenshots as the argument',
  ]);
  assert.deepEqual(folderProblems('', everyFileExists, isFolder), [
    'give the folder of the three screenshots as the argument',
  ]);
});

test('a path that is missing or is not a folder is a problem', () => {
  assert.deepEqual(
    folderProblems(folder, () => false, isFolder),
    [`${folder} is not a folder`],
  );
  assert.deepEqual(
    folderProblems(folder, everyFileExists, () => false),
    [`${folder} is not a folder`],
  );
});

test('each missing screenshot is named, so the maintainer knows which file to copy', () => {
  const onlyRevealed = (file) =>
    file === folder || file === path.join(folder, 'maintainer-party-revealed.png');
  assert.deepEqual(folderProblems(folder, onlyRevealed, isFolder), [
    `maintainer-party-revealed-tooltip.png is missing from ${folder}`,
    `maintainer-party-masked.png is missing from ${folder}`,
    `maintainer-select-screen.png is missing from ${folder}`,
    `maintainer-select-difficulty.png is missing from ${folder}`,
  ]);
});

test('the nextest run executes only the ignored ocr_check test of the app package', () => {
  const args = nextestArgs();
  assert.equal(args[0], 'nextest');
  assert.equal(args[1], 'run');
  assert.deepEqual(args.slice(args.indexOf('-p'), args.indexOf('-p') + 2), ['-p', 'd2rmm-agent']);
  assert.deepEqual(args.slice(args.indexOf('--run-ignored'), args.indexOf('--run-ignored') + 2), [
    '--run-ignored',
    'only',
  ]);
  assert.equal(args[args.indexOf('-E') + 1], 'test(ocr_check)', 'the filter names the check test');
  assert.ok(args.includes('--no-capture'), 'the per-file PASS and FAIL lines are printed');
});

test('the nextest run points at the agent workspace manifest', () => {
  const manifest = nextestArgs()[nextestArgs().indexOf('--manifest-path') + 1];
  assert.ok(
    manifest.endsWith(path.join('apps', 'agent', 'src-tauri', 'Cargo.toml')),
    `the manifest is the agent's: ${manifest}`,
  );
});

// game-search-reading GSR-11: the game-search prints are optional until delivered. The folder check names the five fixed files
// only, so a folder without a `maintainer-gamesearch-*` print has no problem and one with them has none either.
test('a game-search print is optional: the folder check requires only the five fixed screenshots', () => {
  assert.equal(
    SCREENSHOTS.some((name) => name.includes('gamesearch')),
    false,
  );
  const withGameSearch = (file) =>
    file === folder ||
    SCREENSHOTS.some((name) => file === path.join(folder, name)) ||
    file === path.join(folder, 'maintainer-gamesearch-en-window-list-top.png');
  assert.deepEqual(folderProblems(folder, withGameSearch, isFolder), []);
  const withoutGameSearch = (file) =>
    file === folder || SCREENSHOTS.some((name) => file === path.join(folder, name));
  assert.deepEqual(folderProblems(folder, withoutGameSearch, isFolder), []);
});
