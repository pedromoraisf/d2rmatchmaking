import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exitCodeOf, handleInterrupts, leave, leaveAll } from '../staging/lib/cleanup.mjs';
import { createLog, summaryOf } from '../staging/lib/log.mjs';
import { buildPlan } from '../staging/lib/plan.mjs';

const quiet = { line() {} };

test('SBT-10 the steps run in order and a failed step does not stop the rest', async () => {
  const order = [];
  const result = await leave({
    name: 'bot-k7-1',
    log: quiet,
    steps: [
      ['room-or-ticket', async () => order.push('room')],
      [
        'agent',
        async () => {
          order.push('agent');
          throw new Error('boom');
        },
      ],
      ['session', async () => order.push('session')],
      ['streams', async () => order.push('streams')],
    ],
  });
  assert.deepEqual(order, ['room', 'agent', 'session', 'streams']);
  assert.deepEqual(result.failed, ['agent']);
  assert.equal(exitCodeOf([result]), 1);
  assert.equal(exitCodeOf([{ name: 'a', failed: [] }]), 0);
});

test('SBT-10 a step that never settles fails at the step limit, and the steps after it still run', async () => {
  const lines = [];
  const order = [];
  const result = await leave({
    name: 'bot-k7-1',
    log: { line: (event, fields) => lines.push({ event, ...fields }) },
    stepMs: 20,
    steps: [
      ['room-or-ticket', async () => order.push('room')],
      ['streams', () => new Promise(() => {})],
      ['after', async () => order.push('after')],
    ],
  });
  assert.deepEqual(order, ['room', 'after']);
  assert.deepEqual(result.failed, ['streams']);
  const failed = lines.find((line) => line.event === 'bot.left-step-failed');
  assert.equal(failed.step, 'streams');
  assert.match(failed.reason, /20 ms/);
});

test('SBT-10 the bots leave at the same time: one bot stuck on a step does not hold the others back', async () => {
  const finished = [];
  let releaseStuck;
  const stuck = new Promise((resolve) => {
    releaseStuck = resolve;
  });
  const leaving = leaveAll({
    log: quiet,
    stepMs: 5_000,
    bots: [
      { name: 'bot-k7-1', steps: [['streams', () => stuck]] },
      { name: 'bot-k7-2', steps: [['room-or-ticket', async () => finished.push('bot-k7-2')]] },
      { name: 'bot-k7-3', steps: [['room-or-ticket', async () => finished.push('bot-k7-3')]] },
    ],
  });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual(finished, ['bot-k7-2', 'bot-k7-3'], 'the others left while the first was still stuck');
  releaseStuck();
  const results = await leaving;
  assert.deepEqual(
    results.map((result) => result.name),
    ['bot-k7-1', 'bot-k7-2', 'bot-k7-3'],
  );
});

test('SBT-10 the first SIGINT or SIGTERM starts the leave; a second one, or the grace running out, ends the process', () => {
  const handlers = new Map();
  const exits = [];
  const timers = [];
  let aborted = 0;
  handleInterrupts({
    on: (signal, handler) => handlers.set(signal, handler),
    abort: () => {
      aborted += 1;
    },
    exit: (code) => exits.push(code),
    graceMs: 90_000,
    setTimer: (run, ms) => {
      timers.push({ run, ms });
      return { unref() {} };
    },
  });
  assert.deepEqual([...handlers.keys()], ['SIGINT', 'SIGTERM']);
  handlers.get('SIGINT')();
  assert.equal(aborted, 1, 'the first signal asks the bots to leave');
  assert.deepEqual(exits, [], 'and leaves them the time to do it');
  assert.equal(timers.length, 1);
  assert.equal(timers[0].ms, 90_000);
  handlers.get('SIGTERM')();
  assert.deepEqual(exits, [130], 'a second signal ends the process at once');
  timers[0].run();
  assert.deepEqual(exits, [130, 130], 'so does the grace running out');
});

test('SBT-11 a secret the run holds never reaches a log line or the summary', () => {
  const lines = [];
  const log = createLog({ write: (line) => lines.push(line) });
  log.secret('d2rmm_a_SECRETTOKENVALUE');
  log.secret('secretsession1abc');
  log.line('x', { note: 'token d2rmm_a_SECRETTOKENVALUE and secretsession1abc' });
  assert.ok(!lines.join('').includes('SECRETTOKENVALUE'));
  assert.ok(!lines.join('').includes('secretsession1abc'));
  const plan = buildPlan({ mode: 'pvp', difficulty: 'hell', ladder: 'ladder', era: 'rotw' }, 'k7');
  const summary = summaryOf({
    plan,
    outcomes: [
      {
        name: 'bot-k7-1',
        room: 'room-d2rmm_a_SECRETTOKENVALUE',
        stages: ['created', 'closed'],
        left: 'clean',
      },
    ],
    scrub: log.scrub,
  });
  assert.ok(!summary.includes('SECRETTOKENVALUE'));
  assert.match(summary, /bot-k7-1/);
  assert.match(summary, /created → closed/);
});
