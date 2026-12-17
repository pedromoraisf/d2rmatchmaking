import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildSummary, exitCodeOf } from '../../load/lib/summary.mjs';

// 175 000 bytes over 100 players and a 90 s window is exactly 70 000 bytes per player-hour (the budget line).
const WITHIN_BUDGET_BYTES = 175000;
const SUMMARY_KEYS = [
  'maxConcurrentPlayers',
  'maxConcurrentRooms',
  'bytesPerPlayerHour',
  'bytesByEventPerPlayerHour',
  'otherBreakdownPerPlayerHour',
  'matchesPerPlayerHour',
  'bytesPerMatch',
  'p95StateLatencyMs',
  'passed',
  'failure',
  'error',
  'ceilingReached',
  'profile',
  'limits',
  'versions',
  'commit',
  'startedAt',
  'endedAt',
  'withinEgressBudget',
  'withinTelemetryBudget',
  'telemetryBytesPerPlayerHour',
  'telemetryBytesPerPlayerHourBySignal',
  'telemetryMonthlyBytes',
  'relayAllowanceMonthlyBytes',
  'telemetryShareOfBudget',
  'steps',
].sort();
const STEP_KEYS = [
  'players',
  'latencyP95Ms',
  'latencyCount',
  'errors',
  'requests',
  'iterations',
  'errorRatio',
  'bytesReceived',
  'bytesByEvent',
  'otherBreakdown',
  'streamWireRatio',
  'matchesPerPlayerHour',
  'bytesPerMatch',
  'telemetryBytes',
  'telemetryBytesBySignal',
  'windowSeconds',
  'peakCpuPercent',
  'peakMemoryBytes',
  'roomsCreated',
  'agentAssignedFrames',
  'matchesPosted',
  'iterationsStarted',
  'droppedIterations',
  'errorsByKind',
  'errorsByPlayerRange',
  'provisionMsByRoute',
  'containerOk',
  'passed',
  'failedRule',
].sort();

const passing = (players, overrides = {}) => ({
  players,
  latencyP95Ms: 300,
  latencyCount: 400,
  errors: 0,
  requests: 2000,
  iterations: 400,
  errorRatio: 0,
  bytesReceived: WITHIN_BUDGET_BYTES,
  telemetryBytes: 10000,
  telemetryBytesBySignal: { traces: 6000, metrics: 1000, logs: 3000 },
  windowSeconds: 90,
  peakCpuPercent: 40,
  peakMemoryBytes: 300 * 2 ** 20,
  roomsCreated: players,
  agentAssignedFrames: 400,
  matchesPosted: 400,
  iterationsStarted: 400,
  droppedIterations: 0,
  errorsByKind: {},
  errorsByPlayerRange: [0, 0, 0, 0],
  provisionMsByRoute: { 'test-login': 0, 'pairing-codes': 0, pair: 0, claim: 0 },
  containerOk: true,
  passed: true,
  failedRule: null,
  ...overrides,
});
const failing = (players, failedRule, overrides = {}) =>
  passing(players, { passed: false, failedRule, ...overrides });

const limits = { cpus: '0.5', memory: '512m', k6Memory: '1500m' };
const versions = {
  k6: '2.3.0',
  sseExtension: '0.2.0',
  node: '26.0.0',
  postgres: '17',
  openssl: 'alpine/openssl:latest',
  apiImage: 'd2rmm-load-api',
};
const times = { startedAt: '2026-11-03T10:00:00.000Z', endedAt: '2026-11-03T10:20:00.000Z' };

const run = (steps, overrides = {}) =>
  buildSummary({ profile: 'full', steps, limits, versions, commit: 'abc1234', times, ...overrides });

test('maxConcurrentPlayers', () => {
  assert.equal(run([passing(25), passing(50), passing(100)]).maxConcurrentPlayers, 100);
  assert.equal(
    run([passing(25), failing(50, 'latency'), passing(100)]).maxConcurrentPlayers,
    25,
    'a later pass does not count past a failed step',
  );
  assert.equal(run([failing(25, 'container')]).maxConcurrentPlayers, 0, 'the first step fails');
  assert.equal(run([]).maxConcurrentPlayers, 0, 'no step ran');
});

test('failure names the step and the rule', () => {
  const missed = run([passing(25), passing(50), failing(100, 'latency')]);
  assert.deepEqual(missed.failure, { step: 100, rule: 'latency' });
  assert.equal(missed.passed, false);
  assert.equal(exitCodeOf(missed), 1, 'a failed 100-player step exits non-zero');

  const early = run([failing(25, 'container')]);
  assert.deepEqual(early.failure, { step: 25, rule: 'container' });
  assert.equal(exitCodeOf(early), 1);
});

test('a telemetry share over the limit is reported and does not fail the run', () => {
  const over = run([passing(25), passing(50), passing(100, { telemetryBytes: 30000 })]);
  assert.equal(over.withinTelemetryBudget, false, 'a share above 0.10 is reported as outside the limit');
  assert.equal(over.passed, true, 'the run still passes (AD-128, report-only in F0)');
  assert.equal(over.failure, null, 'no failure is named for telemetry');
  assert.equal(exitCodeOf(over), 0, 'the exit code is zero');

  const within = run([passing(25), passing(50), passing(100, { telemetryBytes: 17500 })]);
  assert.equal(within.withinTelemetryBudget, true, 'a share below 0.10 is within the limit');
  assert.equal(within.passed, true);

  const noHundred = run([passing(25), passing(50)]);
  assert.equal(noHundred.withinTelemetryBudget, null, 'no 100-player step, nothing measured');
});

test('top-level numbers', () => {
  const summary = run([
    passing(25, { roomsCreated: 10 }),
    passing(50, { roomsCreated: 20 }),
    passing(100, { roomsCreated: 40, latencyP95Ms: 180 }),
    failing(150, 'latency', { roomsCreated: 60, latencyP95Ms: 2500, bytesReceived: 999999 }),
  ]);
  assert.equal(summary.maxConcurrentPlayers, 100);
  assert.equal(summary.maxConcurrentRooms, 40, 'the rooms of the highest passing step');
  assert.equal(summary.p95StateLatencyMs, 180, 'the p95 of the 100-player step, not of the failed step');
  assert.ok(
    Math.abs(summary.bytesPerPlayerHour - 70000) < 1e-6,
    'bytes per player-hour is read at the 100-player step',
  );
});

test('summary fields', () => {
  const summary = run([passing(25), passing(50), passing(100)]);
  assert.deepEqual(Object.keys(summary).sort(), SUMMARY_KEYS, 'every field has its exact name');
  assert.equal(summary.profile, 'full');
  assert.deepEqual(summary.limits, limits);
  assert.deepEqual(summary.versions, versions);
  assert.equal(summary.commit, 'abc1234');
  assert.equal(summary.startedAt, times.startedAt);
  assert.equal(summary.endedAt, times.endedAt);
  assert.equal(summary.withinEgressBudget, true);
  assert.equal(summary.relayAllowanceMonthlyBytes, 16 * 2 ** 20 * 30);
  assert.equal(summary.steps.length, 3, 'one row per step');
  for (const row of summary.steps) {
    assert.deepEqual(
      Object.keys(row).sort(),
      STEP_KEYS,
      'a step row has the StepResult fields and nothing else',
    );
  }

  const over = run([passing(25), passing(50), passing(100, { bytesReceived: 175001 })]);
  assert.equal(over.withinEgressBudget, false, 'above 70 000 is outside the budget');
});

test('unmeasured numbers, ceiling and a later failure', () => {
  const noHundred = run([passing(25), passing(50)], { profile: 'full' });
  assert.equal(noHundred.p95StateLatencyMs, null);
  assert.equal(noHundred.bytesPerPlayerHour, null);
  assert.equal(noHundred.telemetryBytesPerPlayerHour, null);
  assert.equal(noHundred.telemetryMonthlyBytes, null);
  assert.equal(noHundred.telemetryShareOfBudget, null);
  assert.equal(noHundred.withinEgressBudget, null);
  assert.equal(noHundred.maxConcurrentPlayers, 50);
  assert.equal(noHundred.passed, false, 'a full run without the 100-player step does not pass');
  assert.equal(exitCodeOf(noHundred), 1);

  const ceiling = run([25, 50, 100, 150, 200, 300, 400].map((players) => passing(players)));
  assert.equal(ceiling.ceilingReached, true);
  assert.equal(ceiling.maxConcurrentPlayers, 400);
  assert.equal(exitCodeOf(ceiling), 0);

  const later = run([passing(25), passing(50), passing(100), failing(150, 'errors')]);
  assert.equal(later.passed, true, 'a later failure after a passing 100-player step keeps the run passed');
  assert.equal(later.maxConcurrentPlayers, 100, 'the last passing step holds');
  assert.deepEqual(later.failure, { step: 150, rule: 'errors' });
  assert.equal(exitCodeOf(later), 0, 'a later failure exits zero');
  assert.equal(later.ceilingReached, false);

  const smoke = buildSummary({
    profile: 'smoke',
    steps: [passing(5)],
    limits,
    versions,
    commit: 'abc1234',
    times,
  });
  assert.equal(smoke.passed, true, 'the smoke run passes on its one step');
  assert.equal(smoke.maxConcurrentPlayers, 5);
  assert.equal(smoke.p95StateLatencyMs, null, 'the smoke run has no 100-player step');
  assert.equal(exitCodeOf(smoke), 0);
});

test('no secret text in the summary', () => {
  const leaky = (players, overrides = {}) =>
    passing(players, {
      cookie: '__Host-d2rmm_session=sess-value-42',
      token: 'd2rmm_a_agent_secret',
      password: 'hunter2',
      ...overrides,
    });
  const summary = run([leaky(25), leaky(50), leaky(100)], {
    error: null,
    commit: 'abc1234',
  });
  const text = JSON.stringify(summary);
  assert.doesNotMatch(text, /cookie|token|Bearer|password|d2rmm_a_|hunter2|sess-value-42/i);

  const failed = run([leaky(25, { passed: false, failedRule: 'errors' })], {
    error: 'k6 exited: Authorization Bearer d2rmm_a_leak',
  });
  assert.equal(failed.error, 'details withheld (secret text)', 'error text with a secret is withheld');
  assert.doesNotMatch(JSON.stringify(failed), /Bearer|d2rmm_a_|token|cookie|password/i);
  assert.equal(failed.passed, false);
  assert.equal(exitCodeOf(failed), 1);
});

test('step rows carry the accounting counts', () => {
  const summary = run([
    passing(25, { agentAssignedFrames: 90, matchesPosted: 25, iterationsStarted: 22, droppedIterations: 1 }),
  ]);
  const [row] = summary.steps;
  assert.equal(row.agentAssignedFrames, 90, 'the agent stream frames of the step');
  assert.equal(row.matchesPosted, 25, 'the matches posted (2xx) over the whole step');
  assert.equal(row.iterationsStarted, 22, 'the iterations started over the whole step');
  assert.equal(row.droppedIterations, 1, 'the arrivals k6 dropped');

  for (const field of ['agentAssignedFrames', 'matchesPosted', 'iterationsStarted', 'droppedIterations']) {
    assert.throws(
      () => run([passing(25, { [field]: 'd2rmm_a_leak' })]),
      TypeError,
      `${field} is a count: secret text is refused, never written`,
    );
    assert.throws(() => run([passing(25, { [field]: -1 })]), TypeError, `${field} is not negative`);
  }
});

test('step rows carry the error breakdown', () => {
  // C54: the kinds of a step add up to its errors, every kind is in the alphabet or folded into `other`, no secret text
  // reaches a kind, and a failing step carries its four player quarters (counts only).
  const kinds = { 'status:500:route:observation': 20, 'created-late': 3, 'lost-assignment': 2 };
  const failed = failing(25, 'errors', {
    errors: 25,
    matchesPosted: 402,
    iterationsStarted: 400,
    errorsByKind: kinds,
    errorsByPlayerRange: [6, 6, 6, 5],
  });
  const [row] = run([failed]).steps;
  assert.deepEqual(row.errorsByKind, kinds, 'the kinds of the step, as counted');
  assert.equal(
    Object.values(row.errorsByKind).reduce((sum, count) => sum + count, 0),
    row.errors,
    'the kinds add up to the step errors',
  );
  assert.deepEqual(row.errorsByPlayerRange, [6, 6, 6, 5], 'a failing step keeps its four quarters');

  const folded = run([
    failing(25, 'errors', {
      errors: 5,
      errorsByKind: {
        'status:500:route:observation': 1,
        d2rmm_a_leak: 1,
        'Bearer abc': 1,
        'token:abc123': 1,
        'Cookie:x1': 1,
      },
      errorsByPlayerRange: [1, 1, 1, 1],
    }),
  ]).steps[0];
  assert.deepEqual(
    folded.errorsByKind,
    { 'status:500:route:observation': 1, other: 4 },
    'outside the alphabet, or carrying secret text, a kind is folded into other; the count still adds up',
  );

  const named = run([
    failing(1, 'errors', { errors: 1, errorsByKind: { constructor: 1 }, errorsByPlayerRange: [1, 0, 0, 0] }),
  ]).steps[0];
  assert.deepEqual(
    named.errorsByKind,
    { constructor: 1 },
    'a kind named like an object property is a plain count',
  );

  const passed = run([passing(25, { errorsByPlayerRange: [1, 0, 0, 0] })]).steps[0];
  assert.equal(passed.errorsByPlayerRange, null, 'a passing step has no player quarters');

  assert.throws(
    () =>
      run([
        failing(25, 'errors', {
          errors: 4,
          errorsByKind: { 'created-late': 3 },
          errorsByPlayerRange: [1, 1, 1, 0],
        }),
      ]),
    TypeError,
    'kinds that do not add up to the errors are refused',
  );
  assert.throws(
    () => run([failing(25, 'errors', { errors: 4, errorsByKind: { 'created-late': -1, other: 5 } })]),
    TypeError,
    'a negative count is refused',
  );
  assert.throws(
    () => run([failing(25, 'errors', { errors: 4, errorsByKind: { 'created-late': 1.5, other: 2.5 } })]),
    TypeError,
    'a count is an integer',
  );
  for (const quarters of [[1, 1, 1], [1, -1, 2, 2], [1.5, 0, 0, 0], [4, 4, 4, 4], null]) {
    assert.throws(
      () =>
        run([
          failing(25, 'errors', {
            errors: 4,
            errorsByKind: { 'created-late': 4 },
            errorsByPlayerRange: quarters,
          }),
        ]),
      TypeError,
      `the quarters ${JSON.stringify(quarters)} are four counts that add up to at most the errors`,
    );
  }
});

test('a tool error is recorded and fails the run', () => {
  const summary = run([passing(25), passing(50), passing(100)], { error: 'docker stats stopped' });
  assert.equal(summary.error, 'docker stats stopped');
  assert.equal(summary.passed, false, 'a tool failure is not a pass');
  assert.equal(exitCodeOf(summary), 1);
});

test('provisionMsByRoute is the four routes in whole milliseconds', () => {
  const timings = { 'test-login': 3, 'pairing-codes': 7, pair: 11, claim: 250 };
  assert.deepEqual(run([passing(25, { provisionMsByRoute: timings })]).steps[0].provisionMsByRoute, timings);
  assert.throws(
    () => run([passing(25, { provisionMsByRoute: { 'test-login': 3, pair: 11, claim: 250 } })]),
    TypeError,
    'a route is missing',
  );
  assert.throws(
    () => run([passing(25, { provisionMsByRoute: { ...timings, cookie: 1 } })]),
    TypeError,
    'no other key is kept',
  );
  assert.throws(
    () => run([passing(25, { provisionMsByRoute: { ...timings, claim: 2.5 } })]),
    TypeError,
    'the milliseconds are whole',
  );
});

test('malformed step input is refused', () => {
  assert.throws(() => run([{ ...passing(25), passed: 'yes' }]), TypeError);
  assert.throws(() => run([failing(25, 'nonsense')]), TypeError, 'a failed step names a known rule');
  assert.throws(() => run([{ ...passing(25), passed: true, failedRule: 'latency' }]), TypeError);
  assert.throws(() => run([{ ...passing(25), players: 0 }]), TypeError);
  assert.throws(() => run('not an array'), TypeError);
  assert.throws(() => run([], { profile: 'nightly' }), TypeError);
});

const eventCounts = (site, agent) => ({
  site: { 'room.assigned': 60_000, 'room.stage_changed': 30_000, ...site },
  agent: { 'room.assigned': 20_000, ...agent },
});

test('a step with event counts reports them with the rest of the metered bytes as other', () => {
  const summary = run([passing(100, { bytesByEvent: eventCounts({}, {}) })]);
  const step = summary.steps[0];
  assert.equal(step.bytesByEvent.site['room.assigned'], 60_000);
  assert.equal(step.bytesByEvent.site['room.run_opened'], 0, 'an event with no frame counts zero');
  assert.equal(step.bytesByEvent.agent['room.assigned'], 20_000);
  assert.equal(step.bytesByEvent.other, WITHIN_BUDGET_BYTES - 110_000, 'the rest of the metered bytes');
});

test('other is never negative when the frames outweigh the metered bytes', () => {
  const step = run([passing(100, { bytesByEvent: eventCounts({ 'queue.updated': 900_000 }, {}) })]).steps[0];
  assert.equal(step.bytesByEvent.other, 0);
});

test('a step with no event counts reports none, so an older run still builds', () => {
  const summary = run([passing(100)]);
  assert.equal(summary.steps[0].bytesByEvent, null);
  assert.equal(summary.bytesByEventPerPlayerHour, null);
});

const httpCounts = (headers, bodies) => ({
  headers: {
    characters: 0,
    queue: 0,
    'ready-check': 0,
    'lobby-room': 0,
    agents: 0,
    rooms: 0,
    other: 0,
    ...headers,
  },
  bodies: {
    characters: 0,
    queue: 0,
    'ready-check': 0,
    'lobby-room': 0,
    agents: 0,
    rooms: 0,
    other: 0,
    ...bodies,
  },
});

test('other splits into the heads and bodies of the answers and the stream overhead (SBG-01)', () => {
  const summary = run([
    passing(100, {
      bytesByEvent: eventCounts({}, {}),
      httpBytes: httpCounts({ queue: 10_000, agents: 5_000 }, { queue: 20_000, characters: 7_000 }),
    }),
  ]);
  const breakdown = summary.steps[0].otherBreakdown;
  assert.equal(breakdown.httpHeaders.queue, 10_000);
  assert.equal(breakdown.httpBodies.characters, 7_000);
  const other = WITHIN_BUDGET_BYTES - 110_000;
  assert.equal(breakdown.streamOverhead, other - 42_000, 'the rest of other');
  // 90 s window, 100 players: 400 bytes of the step are 400 / 100 / 0.025 = 160 bytes a player-hour.
  const perHour = summary.otherBreakdownPerPlayerHour;
  assert.equal(perHour.httpHeaders.queue, 10_000 / 100 / 0.025);
  assert.equal(perHour.httpBodies.queue, 20_000 / 100 / 0.025);
});

test('the split has bytes in every step that has them, not only in the total', () => {
  const steps = [25, 50, 100].map((players) =>
    passing(players, {
      bytesByEvent: eventCounts({}, {}),
      httpBytes: httpCounts({ queue: players * 100 }, { queue: players * 50 }),
    }),
  );
  for (const step of run(steps).steps) {
    assert.equal(step.otherBreakdown.httpHeaders.queue, step.players * 100);
    assert.equal(step.otherBreakdown.httpBodies.queue, step.players * 50);
  }
});

test('the stream overhead is never negative when the answers outweigh other', () => {
  const step = run([
    passing(100, { bytesByEvent: eventCounts({}, {}), httpBytes: httpCounts({ queue: 900_000 }, {}) }),
  ]).steps[0];
  assert.equal(step.otherBreakdown.streamOverhead, 0);
});

test('a step with no HTTP counts reports no split, so an older run still builds', () => {
  const summary = run([passing(100, { bytesByEvent: eventCounts({}, {}) })]);
  assert.equal(summary.steps[0].otherBreakdown, null);
  assert.equal(summary.otherBreakdownPerPlayerHour, null);
});

test('a compressed stream: the frames outweigh the wire, so each event is scaled to what reached the wire (SBG-04)', () => {
  // The frames add up to 110 000 bytes, the HTTP answers to 30 000, and the metered total is 175 000: the streams cost 145 000
  // on the wire, more than their 110 000 frames, so nothing is scaled. Compressed, the same frames cost 40 000.
  const compressedTotal = 40_000 + 30_000;
  const step = run([
    passing(100, {
      bytesReceived: compressedTotal,
      bytesByEvent: eventCounts({}, {}),
      httpBytes: httpCounts({ queue: 10_000 }, { queue: 20_000 }),
    }),
  ]).steps[0];
  assert.equal(step.streamWireRatio, 40_000 / 110_000);
  const frames = Object.values(step.bytesByEvent.site).reduce((sum, bytes) => sum + bytes, 0);
  const agentFrames = Object.values(step.bytesByEvent.agent).reduce((sum, bytes) => sum + bytes, 0);
  assert.ok(
    Math.abs(frames + agentFrames - 40_000) < 1e-6,
    'the events add up to what the streams cost on the wire',
  );
  assert.ok(Math.abs(step.bytesByEvent.site['room.assigned'] - (60_000 * 40_000) / 110_000) < 1e-6);
  assert.equal(step.bytesByEvent.other, 30_000, 'other is the HTTP answers');
  assert.equal(step.otherBreakdown.streamOverhead, 0, 'the stream overhead is inside the compressed streams');
});

test('a plain stream is not scaled, and a step without the HTTP counts is never scaled', () => {
  const plain = run([
    passing(100, { bytesByEvent: eventCounts({}, {}), httpBytes: httpCounts({ queue: 1_000 }, {}) }),
  ]).steps[0];
  assert.equal(plain.streamWireRatio, 1);
  assert.equal(plain.bytesByEvent.site['room.assigned'], 60_000);
  const bare = run([passing(100, { bytesByEvent: eventCounts({ 'queue.updated': 900_000 }, {}) })]).steps[0];
  assert.equal(bare.streamWireRatio, 1);
  assert.equal(bare.bytesByEvent.other, 0);
});

test('a negative HTTP count is refused', () => {
  assert.throws(
    () =>
      run([passing(100, { bytesByEvent: eventCounts({}, {}), httpBytes: httpCounts({ queue: -1 }, {}) })]),
    TypeError,
  );
});

test('a negative or non-numeric event count is refused', () => {
  assert.throws(
    () => run([passing(100, { bytesByEvent: eventCounts({ 'room.assigned': -1 }, {}) })]),
    TypeError,
  );
  assert.throws(
    () => run([passing(100, { bytesByEvent: eventCounts({ 'room.assigned': 'x' }, {}) })]),
    TypeError,
  );
});

test('the 100-player step gives the bytes by event type per player-hour', () => {
  const summary = run([passing(25), passing(100, { bytesByEvent: eventCounts({}, {}) })]);
  // 60 000 bytes over 100 players in 90 s is 24 000 a player-hour.
  assert.ok(Math.abs(summary.bytesByEventPerPlayerHour.site['room.assigned'] - 24_000) < 1e-6);
  assert.ok(Math.abs(summary.bytesByEventPerPlayerHour.agent['room.assigned'] - 8_000) < 1e-6);
  const total =
    Object.values(summary.bytesByEventPerPlayerHour.site).reduce((a, b) => a + b, 0) +
    Object.values(summary.bytesByEventPerPlayerHour.agent).reduce((a, b) => a + b, 0) +
    summary.bytesByEventPerPlayerHour.other;
  assert.ok(
    Math.abs(total - summary.bytesPerPlayerHour) < 1e-6,
    'the event types and other add up to the total',
  );
});

test('matches per player-hour and bytes per match come from the iterations of the window', () => {
  // 400 iterations over 100 players in 90 s: 160 matches a player-hour; 70 000 bytes a player-hour is 437.5 a match.
  const step = run([passing(100)]).steps[0];
  assert.ok(Math.abs(step.matchesPerPlayerHour - 160) < 1e-9);
  assert.ok(Math.abs(step.bytesPerMatch - 437.5) < 1e-9);
  const summary = run([passing(100)]);
  assert.equal(summary.matchesPerPlayerHour, step.matchesPerPlayerHour);
  assert.equal(summary.bytesPerMatch, step.bytesPerMatch);
  const idle = run([passing(100, { iterations: 0 })]).steps[0];
  assert.equal(idle.matchesPerPlayerHour, 0);
  assert.equal(idle.bytesPerMatch, null, 'no iteration is no bytes per match');
});

test('the telemetry bytes per player-hour are split by signal for the 100-player step', () => {
  // 90 s window and 100 players: bytes x 0.4 is bytes per player-hour.
  const summary = run([passing(25), passing(100)]);
  const split = summary.telemetryBytesPerPlayerHourBySignal;
  assert.deepEqual(Object.keys(split), ['traces', 'metrics', 'logs']);
  assert.equal(split.traces, 2400);
  assert.equal(split.metrics, 400);
  assert.equal(split.logs, 1200);

  assert.equal(run([passing(25)]).telemetryBytesPerPlayerHourBySignal, null, 'no 100-player step, no split');
});

test('a step without the signal split reads as zero in each signal', () => {
  const bare = passing(100);
  delete bare.telemetryBytesBySignal;
  const summary = run([bare]);
  assert.deepEqual(summary.telemetryBytesPerPlayerHourBySignal, { traces: 0, metrics: 0, logs: 0 });
  assert.throws(
    () => run([passing(100, { telemetryBytesBySignal: { traces: -1, metrics: 0, logs: 0 } })]),
    /telemetryBytesBySignal\.traces/,
  );
});
