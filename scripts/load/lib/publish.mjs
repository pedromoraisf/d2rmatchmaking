// Decides whether a summary may be published and renders the baseline document from a whitelist of its fields (LB-16;
// design.md § Pure rules). Pure: a summary in, a plan out. The document carries no run id, no host path, no token and no
// error text: each line below names the summary field it reads, and nothing else is read.

const REFUSED = (reason) => ({ allowed: false, reason });

function numberText(value) {
  if (value === null) {
    return 'not measured';
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(`a published number must be a finite number or null, got ${String(value)}`);
  }
  return String(Number(value.toPrecision(6)));
}

function yesNo(value) {
  if (value === null) {
    return 'not measured';
  }
  return value ? 'yes' : 'no';
}

function dateOf(endedAt) {
  const time = typeof endedAt === 'string' ? Date.parse(endedAt) : Number.NaN;
  if (Number.isNaN(time)) {
    throw new TypeError('the summary has no valid end time');
  }
  return new Date(time).toISOString().slice(0, 10);
}

function textOf(name, value) {
  if (typeof value !== 'string' || value.includes('\n')) {
    throw new TypeError(`${name} must be one line of text`);
  }
  return value;
}

function stepRow(step) {
  const result = step.passed ? 'passed' : `failed: ${step.failedRule}`;
  return `| ${numberText(step.players)} | ${numberText(step.latencyP95Ms)} | ${numberText(step.errorRatio)} | ${numberText(step.bytesReceived)} | ${numberText(step.peakCpuPercent)} | ${numberText(step.peakMemoryBytes)} | ${result} |`;
}

/** The rows of the by-event table: each stream's event types, then the rest; empty when the run has no breakdown. */
function byEventLines(byEvent) {
  if (byEvent === null || byEvent === undefined) {
    return [];
  }
  const rows = [];
  for (const stream of ['site', 'agent']) {
    for (const [name, bytes] of Object.entries(byEvent[stream] ?? {})) {
      rows.push(`| ${stream} | \`${name}\` | ${numberText(bytes)} |`);
    }
  }
  rows.push(`| other | HTTP bodies, headers and framing | ${numberText(byEvent.other)} |`);
  return [
    '## Bytes per player-hour by event type',
    '',
    'At 100 players (`bytesByEventPerPlayerHour`). The stream rows are the frames as written; `other` is the rest of the metered bytes.',
    '',
    '| Stream | Event | Bytes per player-hour |',
    '| --- | --- | --- |',
    ...rows,
    '',
  ];
}

/** The rows of the split of "other": the answers' heads and bodies by route group, and the stream's overhead. */
function otherLines(split) {
  if (split === null || split === undefined) {
    return [];
  }
  const rows = [
    `| stream | keep-alive comments, response head, chunk framing | ${numberText(split.streamOverhead)} |`,
  ];
  for (const [part, by] of [
    ['headers', split.httpHeaders],
    ['body', split.httpBodies],
  ]) {
    for (const [group, bytes] of Object.entries(by ?? {})) {
      rows.push(`| ${group} | HTTP ${part} | ${numberText(bytes)} |`);
    }
  }
  return [
    '## What "other" holds, per player-hour',
    '',
    'At 100 players (`otherBreakdownPerPlayerHour`). The heads and bodies are what k6 read of each answer; the stream row is the rest of `other`.',
    '',
    '| Where | What | Bytes per player-hour |',
    '| --- | --- | --- |',
    ...rows,
    '',
  ];
}

/** One row per OTLP signal; none when the summary has no split (a summary written before it existed). */
function signalRows(split) {
  if (split === null || split === undefined) return [];
  return ['traces', 'metrics', 'logs'].map(
    (signal) =>
      `| Telemetry bytes per player-hour, ${signal} (\`telemetryBytesPerPlayerHourBySignal.${signal}\`) | ${numberText(split[signal])} |`,
  );
}

/** The document text of a full, passed summary. Each value is read by name from the summary. */
function documentOf(summary) {
  const date = dateOf(summary.endedAt);
  const commit = textOf('commit', summary.commit);
  const { cpus, memory, k6Memory } = summary.limits;
  const { k6, sseExtension, node, postgres, apiImage } = summary.versions;
  const ceiling = summary.ceilingReached ? 'yes' : 'no';
  return [
    '# Load baseline',
    '',
    `The first measured load of the main journey (NFR-14). Measured on ${date} at commit \`${commit}\` by \`pnpm test:load\`. The numbers come from \`reports/load/summary.json\` and are written by \`pnpm load:publish\`; do not edit them by hand.`,
    '',
    '## Numbers',
    '',
    '| Measure | Value |',
    '| --- | --- |',
    `| Most simultaneous players held (\`maxConcurrentPlayers\`) | ${numberText(summary.maxConcurrentPlayers)} |`,
    `| Most rooms in \`created\` or \`active\` at the end of that step (\`maxConcurrentRooms\`) | ${numberText(summary.maxConcurrentRooms)} |`,
    `| p95 state latency at 100 players, ms (\`p95StateLatencyMs\`) | ${numberText(summary.p95StateLatencyMs)} |`,
    `| Bytes per player-hour at 100 players (\`bytesPerPlayerHour\`) | ${numberText(summary.bytesPerPlayerHour)} |`,
    `| Within the 70 000 bytes per player-hour budget (\`withinEgressBudget\`) | ${yesNo(summary.withinEgressBudget)} |`,
    `| Matches a player plays per hour at 100 players (\`matchesPerPlayerHour\`) | ${numberText(summary.matchesPerPlayerHour)} |`,
    `| Bytes per match at 100 players (\`bytesPerMatch\`) | ${numberText(summary.bytesPerMatch)} |`,
    `| Telemetry bytes per player-hour (\`telemetryBytesPerPlayerHour\`) | ${numberText(summary.telemetryBytesPerPlayerHour)} |`,
    ...signalRows(summary.telemetryBytesPerPlayerHourBySignal),
    `| Telemetry bytes a month at 100 players (\`telemetryMonthlyBytes\`) | ${numberText(summary.telemetryMonthlyBytes)} |`,
    `| Telemetry share of the 5 GiB monthly budget, limit 0.10 (\`telemetryShareOfBudget\`) | ${numberText(summary.telemetryShareOfBudget)} |`,
    `| Within the telemetry limit of 0.10, report-only in F0 (\`withinTelemetryBudget\`) | ${yesNo(summary.withinTelemetryBudget)} |`,
    `| Relay allowance a month, reported beside the telemetry (\`relayAllowanceMonthlyBytes\`) | ${numberText(summary.relayAllowanceMonthlyBytes)} |`,
    `| Ceiling of 400 players reached (\`ceilingReached\`) | ${ceiling} |`,
    '',
    'Telemetry is report-only in F0 (AD-128): a share above 0.10 does not fail the run. Reducing telemetry is a condition of setting `OTEL_EXPORTER_OTLP_ENDPOINT` in production.',
    '',
    ...byEventLines(summary.bytesByEventPerPlayerHour),
    ...otherLines(summary.otherBreakdownPerPlayerHour),
    '## Limits',
    '',
    '| Limit | Value |',
    '| --- | --- |',
    `| API container CPUs (\`LOAD_CPUS\`) | ${textOf('limits.cpus', cpus)} |`,
    `| API container memory (\`LOAD_MEMORY\`) | ${textOf('limits.memory', memory)} |`,
    `| k6 container memory (\`LOAD_K6_MEMORY\`) | ${textOf('limits.k6Memory', k6Memory)} |`,
    '',
    '## Versions',
    '',
    '| Component | Version |',
    '| --- | --- |',
    `| k6 | ${textOf('versions.k6', k6)} |`,
    `| k6 SSE extension | ${textOf('versions.sseExtension', sseExtension)} |`,
    `| Node | ${textOf('versions.node', node)} |`,
    `| Postgres | ${textOf('versions.postgres', postgres)} |`,
    `| API image | ${textOf('versions.apiImage', apiImage)} |`,
    '',
    '## Steps',
    '',
    'An error ratio is the errors over the journey requests plus the iterations of the measuring window. A step passes at a p95 of 2000 ms or less and an error ratio below 1%, with the API container still running.',
    '',
    '| Players | p95 (ms) | Error ratio | Bytes received | Peak API CPU (%) | Peak API memory (bytes) | Result |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...summary.steps.map(stepRow),
    '',
  ].join('\n');
}

/**
 * Whether the summary may be published. Only a full run that passed with no tool error is published; the smoke profile
 * and every other summary are refused with a reason, and nothing is written.
 * @param {object | null | undefined} summary the parsed `reports/load/summary.json`, or nothing when the file is missing
 * @returns {{ allowed: true, text: string } | { allowed: false, reason: string }}
 */
export function publishPlan(summary) {
  if (summary === null || summary === undefined || typeof summary !== 'object') {
    return REFUSED('the summary is missing: run pnpm test:load first');
  }
  if (summary.profile === 'smoke') {
    return REFUSED('the summary is from the smoke profile, and only a full run is published');
  }
  if (summary.profile !== 'full') {
    return REFUSED('the summary is not from the full profile');
  }
  if (summary.passed !== true) {
    return REFUSED('the summary did not pass, and a failed run is not published');
  }
  if (typeof summary.error === 'string') {
    return REFUSED('the run stopped with a tool error, and it is not published');
  }
  return { allowed: true, text: documentOf(summary) };
}
