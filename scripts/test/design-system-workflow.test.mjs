// The design-system workflow (DSY-12, DSY-13): the checks run on the right changes, every action is pinned by a full SHA,
// nothing in `run` takes a `${{ }}` value, no secret is used, and the visual job always uploads what it shot.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { parse } from 'yaml';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const text = readFileSync(path.join(root, '.github', 'workflows', 'design-system.yml'), 'utf8');
const workflow = parse(text);
const SHA = /@[0-9a-f]{40}(?:\s|$)/u;
const stepsOf = (job) => workflow.jobs[job].steps;
const runs = (job) =>
  stepsOf(job)
    .map((step) => step.run)
    .filter((run) => typeof run === 'string');

test('the four jobs exist, read-only, and run on pull requests and phase pushes that touch the package or its consumers', () => {
  assert.deepEqual(Object.keys(workflow.jobs), ['unit', 'stories', 'build-storybook', 'visual']);
  assert.deepEqual(workflow.permissions, { contents: 'read' });
  for (const trigger of ['pull_request', 'push']) {
    const paths = workflow.on[trigger].paths;
    for (const wanted of [
      'packages/design-system/**',
      'apps/web/**',
      'apps/agent/**',
      'scripts/design/**',
      'scripts/lib/design-tokens.mjs',
      'scripts/lib/design-stories.mjs',
      'scripts/test/design-*.test.mjs',
    ]) {
      assert.ok(paths.includes(wanted), `${trigger} watches ${wanted}`);
    }
  }
  assert.deepEqual(workflow.on.push.branches, ['main', 'phase/**']);
  assert.equal(workflow.on.workflow_dispatch.inputs['update-baselines'].type, 'boolean');
});

test('every action is pinned by a full commit SHA', () => {
  for (const job of Object.keys(workflow.jobs)) {
    for (const step of stepsOf(job).filter((s) => s.uses)) {
      assert.match(step.uses, SHA, `${job}: ${step.uses}`);
    }
  }
});

test('no run step takes a value from the event, and no secret is used', () => {
  for (const job of Object.keys(workflow.jobs)) {
    for (const run of runs(job)) assert.ok(!run.includes('${{'), `${job}: ${run}`);
  }
  assert.ok(!/secrets\./u.test(text), 'the workflow uses no secret');
});

test('unit runs the package checks and both harness checks; stories runs the story tests with Chromium', () => {
  const unit = runs('unit').join('\n');
  for (const wanted of [
    'design-system typecheck',
    'design-system lint',
    'design-system test',
    'check-tokens',
    'check-stories',
  ]) {
    assert.ok(unit.includes(wanted), `unit runs ${wanted}`);
  }
  const stories = runs('stories').join('\n');
  assert.match(stories, /playwright install --with-deps chromium/u);
  assert.match(stories, /test:stories/u);
});

test('on a pull request unit compares the legacy list with the base branch it fetches by name, with no default that passes', () => {
  const step = stepsOf('unit').find((s) => s.name === 'The legacy token list did not grow');
  assert.ok(step, 'a step compares the list with the base');
  assert.equal(step.if, "github.event_name == 'pull_request'");
  assert.equal(step.env.BASE_REF, '${{ github.base_ref }}');
  assert.match(step.run, /git fetch --no-tags --depth=1 origin/u);
  assert.match(step.run, /check-tokens\.mjs --base "origin\/\$\{BASE_REF\}"/u);
});

test('visual builds Storybook, compares, and always uploads the screenshots as visual-actual', () => {
  const visual = runs('visual').join('\n');
  assert.match(visual, /storybook:build/u);
  assert.match(visual, /test:visual/u);
  const upload = stepsOf('visual').find((s) => s.with?.name === 'visual-actual');
  assert.ok(upload, 'a step uploads visual-actual');
  assert.equal(upload.if, 'always()');
  assert.equal(upload.with.path, 'packages/design-system/visual/actual');
  const diff = stepsOf('visual').find((s) => s.with?.name === 'visual-diff');
  assert.equal(diff?.if, 'failure()');
});

test('baselines are written only when the dispatch asks, and are uploaded, never pushed', () => {
  const compare = stepsOf('visual').find((s) => typeof s.run === 'string' && s.run.includes('test:visual'));
  assert.equal(compare.env.UPDATE_BASELINES, '${{ inputs.update-baselines }}');
  // The bare flag means `changed` on recent Playwright: the dispatch asks for `all`, so every baseline is rewritten.
  assert.match(compare.run, /--update-snapshots=all(?!\S)/u);
  assert.doesNotMatch(compare.run, /--update-snapshots(?!=all)/u);
  const baselines = stepsOf('visual').find((s) => s.with?.name === 'visual-baselines');
  assert.ok(baselines, 'a step uploads the regenerated baselines');
  assert.ok(!/git (push|commit)/u.test(text), 'the workflow never commits or pushes');
});

test('build-storybook uploads the static build', () => {
  const upload = stepsOf('build-storybook').find((s) => s.with?.name === 'storybook-static');
  assert.equal(upload?.with.path, 'packages/design-system/storybook-static');
});
