// The orchestration sequence (design.md § Orchestrator, § Work directory and credentials; LB-07, LB-08, LB-10 to LB-12,
// LB-19). Every port is a fake: `docker` records the argument arrays and answers like the CLI, `http` answers the
// provisioning routes and the health route, `fs` is in memory, the clock is immediate. No container and no network are used.
// Every test that runs the sequence has its own timeout, because a hang here would never fail on its own.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { playerFor } from '../../load/lib/players.mjs';
import { API_IMAGE_TAG, K6_IMAGE_TAG, OPENSSL_IMAGE } from '../../load/lib/images.mjs';
import { k6Tail, runLoad, samplesOf, secretOf } from '../../load/orchestrate.mjs';

const UID = 501;
const TMP = '/fake/tmp';
const ROOT = '/fake/repo';
const LOAD_DIR = '/fake/repo/scripts/load';
const RUN_ID = 'dddddddd';
const NAME = (role) => `d2rmm-load-${RUN_ID}-${role}`;
const VOLUME = `d2rmm-load-${RUN_ID}-tls`;
const PUBLIC_CA = '-----BEGIN CERTIFICATE-----\nMIIBPUBLICCA\n-----END CERTIFICATE-----\n';
/** A private-key block, assembled from pieces so that no scanner reads a key header in the source (a fake, never a key). */
const KEY_FAKE =
  '-----' + 'BEGIN ' + 'PRIVATE KEY' + '-----\nMIIB\n-----' + 'END ' + 'PRIVATE KEY' + '-----\n';
const SLOW_TEST_MS = 60_000;
const ALL_PLAYERS = Array.from({ length: 400 }, (_, index) => playerFor(RUN_ID, index));

/** The secrets of one player: distinct per index, so a leaked value is recognisable. */
function secretsOf(index) {
  return {
    session: `Sess${index}Value`,
    token: `d2rmm_a_Tok${index}Value`,
    claimSecret: `Clm${index}Secret`,
  };
}

/** The answer of one k6 step: passing numbers by default; a test changes what it needs. */
const PASSING_K6 = () => ({
  code: 0,
  errors: 0,
  requests: 1000,
  iterations: 100,
  agentAssignedFrames: 100,
  matchesPosted: 100,
  iterationsStarted: 100,
  droppedIterations: 0,
  meterBytes: 50_000_000,
  sinkBytes: 1000,
  windowSeconds: 90,
  samples: [400, 500, 600],
});

function fakeFs() {
  const files = new Map();
  const dirs = new Map();
  const notFound = (path) =>
    Object.assign(new Error(`ENOENT: no such file or directory, ${path}`), { code: 'ENOENT' });
  const under = (path, key) => key === path || key.startsWith(`${path}/`);
  return {
    files,
    dirs,
    async mkdtemp(prefix) {
      const path = `${prefix}AbC123`;
      dirs.set(path, { mode: 0o700 });
      return path;
    },
    async mkdir(path, options = {}) {
      dirs.set(path, { mode: options.mode ?? 0o777 });
    },
    async writeFile(path, text, options = {}) {
      files.set(path, { text: String(text), mode: options.mode ?? 0o666 });
    },
    async readFile(path) {
      const entry = files.get(path);
      if (entry === undefined) throw notFound(path);
      return entry.text;
    },
    async chmod(path, mode) {
      const entry = files.get(path) ?? dirs.get(path);
      if (entry === undefined) throw notFound(path);
      entry.mode = mode;
    },
    async copyFile(from, to) {
      files.set(to, { text: `copy of ${from}`, mode: 0o644 });
    },
    async rename(from, to) {
      const entry = files.get(from);
      if (entry === undefined) throw notFound(from);
      files.delete(from);
      files.set(to, entry);
    },
    async rm(path, options = {}) {
      let removed = false;
      for (const map of [files, dirs]) {
        for (const key of [...map.keys()]) {
          if (under(path, key)) {
            map.delete(key);
            removed = true;
          }
        }
      }
      if (!removed && options.force !== true) throw notFound(path);
    },
    async readdir(path) {
      return [...dirs.keys()]
        .filter((key) => key.startsWith(`${path}/`) && !key.slice(path.length + 1).includes('/'))
        .map((key) => key.slice(path.length + 1));
    },
    async lstat(path) {
      const entry = dirs.get(path) ?? files.get(path);
      if (entry === undefined) throw notFound(path);
      return {
        uid: UID,
        mode: entry.mode | 0o040000,
        isSymbolicLink: () => false,
        isFile: () => files.has(path),
      };
    },
  };
}

function nameOf(args) {
  const at = args.indexOf('--name');
  return at === -1 ? undefined : args[at + 1];
}

function mountOf(args, target, mode) {
  const suffix = `:${target}:${mode}`;
  const spec = args.find((arg) => arg.endsWith(suffix));
  return spec.slice(0, spec.length - suffix.length);
}

function samplesText(samples) {
  return samples
    .map((ms) => `time="2026-11-03T00:00:00Z" level=warning msg="LB_SAMPLE ${ms}" source=console`)
    .join('\n');
}

function fakeDocker(fs, options) {
  const state = {
    containers: new Set(options.staleContainers ?? []),
    networks: new Set(),
    volumes: new Set(options.existingVolumes ?? []),
    calls: [],
    k6Runs: 0,
    planModes: [],
    plans: [],
  };
  const ok = (stdout = '') => ({ code: 0, stdout, stderr: '' });
  const fail = (stderr, code = 1) => ({ code, stdout: '', stderr });

  return {
    state,
    async version() {
      state.calls.push(['version']);
      return options.version ?? ok('29.0.0');
    },
    async run(args) {
      state.calls.push(args);
      if (args[0] === 'network' && args[1] === 'create') {
        state.networks.add(args.at(-1));
        return ok();
      }
      if (args[0] === 'volume' && args[1] === 'create') {
        const name = args.at(-1);
        if (state.volumes.has(name)) return fail(`Error response from daemon: volume ${name} already exists`);
        state.volumes.add(name);
        return ok(name);
      }
      if (args.includes('version') && args.includes('--rm')) {
        return ok('k6 v2.3.0 (go1.27.1, linux/amd64) with k6/x/sse');
      }
      if (args.includes('/work/in/journey.mjs')) {
        state.k6Runs += 1;
        const name = nameOf(args);
        state.containers.add(name);
        const inDir = mountOf(args, '/work/in', 'ro');
        state.planModes.push(fs.files.get(`${inDir}/plan.json`)?.mode);
        state.plans.push(fs.files.get(`${inDir}/plan.json`)?.text);
        const answer = options.k6(state.k6Runs);
        if (answer.writeStep !== false) {
          const outDir = mountOf(args, '/work/out', 'rw');
          fs.files.set(`${outDir}/step.json`, {
            text: JSON.stringify({
              latencySamplesMs: [],
              errors: answer.errors,
              errorsByKind: answer.errors > 0 ? { 'created-late': answer.errors } : {},
              errorsByPlayerRange: [0, 0, 0, 0],
              requests: answer.requests,
              iterations: answer.iterations,
              agentAssignedFrames: answer.agentAssignedFrames,
              matchesPosted: answer.matchesPosted,
              iterationsStarted: answer.iterationsStarted,
              droppedIterations: answer.droppedIterations,
              meterBytes: answer.meterBytes,
              sinkBytes: answer.sinkBytes,
              ...(answer.sinkBytesBySignal === undefined
                ? {}
                : { sinkBytesBySignal: answer.sinkBytesBySignal }),
              windowSeconds: answer.windowSeconds,
              eventBytes: answer.eventBytes,
              roomsCreated: answer.roomsCreated,
            }),
            mode: 0o644,
          });
        }
        return { code: answer.code ?? 0, stdout: samplesText(answer.samples), stderr: '' };
      }
      const name = nameOf(args);
      if (name !== undefined) state.containers.add(name);
      if (name !== undefined && options.failRun?.has(name)) return fail(options.failRun.get(name));
      return ok(name ?? '');
    },
    async exec(name, args) {
      state.calls.push(['exec', name, ...args]);
      if (args.includes('psql')) return ok(String(options.rooms ?? 3));
      return ok();
    },
    async inspect(name) {
      state.calls.push(['inspect', name]);
      const restarted = options.restartAfterK6 === true && state.k6Runs > 0 && name.endsWith('-api');
      return {
        State: { Running: true, OOMKilled: false, StartedAt: restarted ? 'T1' : 'T0' },
        RestartCount: 0,
      };
    },
    async stats(name) {
      state.calls.push(['stats', name]);
      return [{ CPUPerc: '12.50%', MemUsage: '64MiB / 512MiB' }];
    },
    async imageExists(tag) {
      state.calls.push(['imageExists', tag]);
      return options.images?.includes(tag) ?? false;
    },
    async build(spec) {
      state.calls.push(['build', spec.tag]);
      return options.failBuild?.(spec) ?? ok();
    },
    async list(label) {
      state.calls.push(['list', label]);
      return options.sweepFound ?? [];
    },
    async rm(name) {
      state.calls.push(['rm', name]);
      if (options.failRemove?.has(name)) return fail('device or resource busy');
      if (state.containers.has(name)) {
        state.containers.delete(name);
        return ok();
      }
      return fail(`Error response from daemon: No such container: ${name}`);
    },
    async networkRm(name) {
      state.calls.push(['networkRm', name]);
      if (state.networks.has(name)) {
        state.networks.delete(name);
        return ok();
      }
      return fail(`Error response from daemon: No such network: ${name}`);
    },
    async volumeRm(name) {
      state.calls.push(['volumeRm', name]);
      if (state.volumes.has(name)) {
        state.volumes.delete(name);
        return ok();
      }
      return fail(`Error response from daemon: No such volume: ${name}`);
    },
    async cp(from, to) {
      state.calls.push(['cp', from, to]);
      fs.files.set(to, { text: options.caText ?? PUBLIC_CA, mode: 0o644 });
      return ok();
    },
  };
}

/** A fake `fetch`: the provisioning routes with real Responses, and the API's health route. */
function fakeHttp({ throwOn = null } = {}) {
  const indexOf = new Map(ALL_PLAYERS.map((player, index) => [player.address, index]));
  const claimPolls = new Map();
  const calls = [];
  async function http(url, init = {}) {
    const parsed = new URL(url);
    calls.push({ hostname: parsed.hostname, pathname: parsed.pathname, method: init.method ?? 'GET' });
    if (throwOn === parsed.pathname) throw new Error('socket hang up');
    if (parsed.pathname === '/healthz') return new Response('{"status":"ok"}', { status: 200 });
    const index = indexOf.get(init.headers?.['X-Forwarded-For']);
    const json = (status, body, headers = {}) =>
      new Response(body === undefined ? '' : JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json', ...headers },
      });
    if (parsed.pathname === '/v1/auth/test-login') {
      return json(
        200,
        {},
        { 'set-cookie': `__Host-d2rmm_session=${secretsOf(index).session}; Path=/; HttpOnly; Secure` },
      );
    }
    if (parsed.pathname === '/v1/agents/pairing-codes') {
      return json(201, { code: '123456', claimSecret: secretsOf(index).claimSecret });
    }
    if (parsed.pathname === '/v1/agents/pair') return json(200, {});
    if (parsed.pathname === '/v1/agents/pairing-codes/claim') {
      const polls = (claimPolls.get(index) ?? 0) + 1;
      claimPolls.set(index, polls);
      if (polls === 1) return json(202, { status: 'pending' });
      return json(200, { token: secretsOf(index).token });
    }
    // The identity the provisioner reads once per player (stream-budget T7b).
    if (parsed.pathname === '/v1/me/characters') {
      if (init.method === 'POST') return json(200, {});
      return json(200, { characters: [{ id: `char-${index}` }] });
    }
    if (parsed.pathname.startsWith('/v1/me/characters/')) return json(200, {});
    if (parsed.pathname === '/v1/me') return json(200, { accountId: `account-${index}` });
    return json(404, { error: 'not-found' });
  }
  return { http, calls };
}

function randomSource() {
  const issued = [];
  let counter = 0;
  return {
    issued,
    bytes(size) {
      counter += 1;
      const bytes = Uint8Array.from({ length: size }, (_, index) => (counter * 37 + index * 11) % 256);
      issued.push(bytes);
      return bytes;
    },
  };
}

const CLOCK = {
  iso: () => '2026-11-03T00:00:00.000Z',
  sleep: () => new Promise((resolve) => setImmediate(resolve)),
};

/** A run over fakes. `options` configure the docker fake, the http fake and the profile; the result carries the fakes. */
function scenario(options = {}) {
  const fs = fakeFs();
  const logs = [];
  const docker = fakeDocker(fs, {
    k6: options.k6 ?? PASSING_K6,
    failRemove: options.failRemove,
    failRun: options.failRun,
    failBuild: options.failBuild,
    images: options.images,
    sweepFound: options.sweepFound,
    staleContainers: options.staleContainers,
    existingVolumes: options.existingVolumes,
    caText: options.caText,
    version: options.version,
    rooms: options.rooms,
    restartAfterK6: options.restartAfterK6,
  });
  const httpFake = fakeHttp({ throwOn: options.throwOn });
  const random = randomSource();
  const scn = { fs, docker, logs, random, httpFake, cleanup: null };
  scn.input = {
    profile: options.profile ?? 'smoke',
    env: options.env ?? {},
    docker,
    http: httpFake.http,
    clock: CLOCK,
    fs,
    paths: { root: ROOT, loadDir: LOAD_DIR, tmpdir: TMP, commit: 'abc1234', uid: UID },
    random,
    randomInt: () => 3,
    log: (line) => logs.push(line),
    registerCleanup: (cleanup) => {
      scn.cleanup = cleanup;
    },
  };
  return scn;
}

/** What is still on the fakes after a run: containers, networks, and work directories of the run. */
function leftoversOf(scn) {
  const directories = [...scn.fs.dirs.keys()].filter((path) => path.startsWith(`${TMP}/d2rmm-load-`));
  return {
    containers: [...scn.docker.state.containers],
    networks: [...scn.docker.state.networks],
    volumes: [...scn.docker.state.volumes],
    directories,
  };
}

function assertClean(scn) {
  const leftovers = leftoversOf(scn);
  assert.deepEqual(
    leftovers,
    { containers: [], networks: [], volumes: [], directories: [] },
    'nothing of the run is left behind',
  );
}

test('sequence and cleanup on every exit path', { timeout: SLOW_TEST_MS }, async (t) => {
  await t.test('a passing smoke run writes the smoke summary and removes everything', async () => {
    const scn = scenario({ profile: 'smoke' });
    const result = await runLoad(scn.input);

    assert.equal(result.exitCode, 0);
    assert.equal(result.summary.passed, true);
    assert.equal(result.summary.profile, 'smoke');
    assert.equal(result.summary.steps.length, 1);
    assert.equal(result.summary.steps[0].players, 5);
    assert.equal(scn.fs.files.has(`${ROOT}/reports/load/smoke-summary.json`), true);
    assert.equal(
      scn.fs.files.has(`${ROOT}/reports/load/summary.json`),
      false,
      'the smoke run never writes summary.json',
    );
    assert.equal(scn.docker.state.planModes[0], 0o600, 'the plan is written at mode 0600');
    assertClean(scn);
  });

  await t.test(
    'prebuilt images are not built again when the flag is set and both exist (UPK-06)',
    async () => {
      const scn = scenario({
        profile: 'smoke',
        env: { LOAD_IMAGES_PREBUILT: '1' },
        images: [API_IMAGE_TAG, K6_IMAGE_TAG],
      });
      await runLoad(scn.input);
      assert.deepEqual(
        scn.docker.state.calls.filter((call) => call[0] === 'build'),
        [],
      );
    },
  );

  await t.test(
    'the flag with one image missing builds both, and no flag never asks Docker (UPK-06)',
    async () => {
      const half = scenario({
        profile: 'smoke',
        env: { LOAD_IMAGES_PREBUILT: '1' },
        images: [API_IMAGE_TAG],
      });
      await runLoad(half.input);
      assert.deepEqual(
        half.docker.state.calls.filter((call) => call[0] === 'build').map((call) => call[1]),
        [API_IMAGE_TAG, K6_IMAGE_TAG],
      );
      const plain = scenario({ profile: 'smoke', images: [API_IMAGE_TAG, K6_IMAGE_TAG] });
      await runLoad(plain.input);
      assert.equal(plain.docker.state.calls.filter((call) => call[0] === 'imageExists').length, 0);
      assert.equal(plain.docker.state.calls.filter((call) => call[0] === 'build').length, 2);
    },
  );

  await t.test(
    'the containers start in the order of the sequence and the images are built first',
    async () => {
      const scn = scenario({ profile: 'smoke' });
      await runLoad(scn.input);
      const builds = scn.docker.state.calls.filter((call) => call[0] === 'build').map((call) => call[1]);
      assert.deepEqual(builds, [API_IMAGE_TAG, K6_IMAGE_TAG]);
      const started = scn.docker.state.calls
        .filter((call) => Array.isArray(call) && call[0] === 'run' && call.includes('--name'))
        .map((call) => nameOf(call));
      assert.deepEqual(
        started,
        [
          NAME('cert'),
          NAME('postgres'),
          NAME('migrate'),
          NAME('sink'),
          NAME('api'),
          NAME('meter'),
          NAME('k6'),
        ],
        'the certificate container, Postgres, the migration, the sink, the API, the meter, then k6',
      );
      assert.deepEqual(
        scn.docker.state.calls.filter((call) => call[0] === 'cp').map((call) => call[1]),
        [`${NAME('cert')}:/tls/ca.crt`],
        'only the public CA leaves the certificate container',
      );
    },
  );

  await t.test('a failed step stops the run after it and names the step and the rule', async () => {
    const scn = scenario({
      profile: 'full',
      k6: (count) => (count === 2 ? { ...PASSING_K6(), errors: 60 } : PASSING_K6()),
    });
    const result = await runLoad(scn.input);

    assert.equal(result.exitCode, 1);
    assert.equal(result.summary.passed, false);
    assert.equal(result.summary.steps.length, 2, 'the 25 and the 50 step ran, nothing after the failure');
    assert.equal(scn.docker.state.k6Runs, 2);
    assert.deepEqual(result.summary.failure, { step: 50, rule: 'errors' });
    assert.equal(result.summary.maxConcurrentPlayers, 25);
    assertClean(scn);
  });

  await t.test('a restarted API fails the run with the container rule', async () => {
    const scn = scenario({ profile: 'smoke', restartAfterK6: true });
    const result = await runLoad(scn.input);
    assert.equal(result.exitCode, 1);
    assert.deepEqual(result.summary.failure, { step: 5, rule: 'container' });
    assertClean(scn);
  });

  await t.test(
    'a signal during the k6 step runs the same cleanup and ends with an error summary',
    async () => {
      let scn = null;
      scn = scenario({
        profile: 'smoke',
        k6: () => {
          scn.cleanup();
          return { code: 137, writeStep: false, samples: [] };
        },
      });
      const result = await runLoad(scn.input);

      assert.equal(result.exitCode, 1);
      assert.equal(result.summary.passed, false);
      assert.match(result.summary.error, /k6 ended with status 137/u);
      assertClean(scn);
    },
  );

  await t.test(
    'an uncaught error from a port ends the run with an error summary and removes everything',
    async () => {
      const scn = scenario({ profile: 'smoke', throwOn: '/v1/agents/pairing-codes' });
      const result = await runLoad(scn.input);

      assert.equal(result.exitCode, 1);
      assert.equal(result.summary.passed, false);
      assert.match(result.summary.error, /socket hang up/u);
      assertClean(scn);
    },
  );

  await t.test('a failing removal leaves the exit code non-zero and names the leftover', async () => {
    const scn = scenario({ profile: 'smoke', failRemove: new Set([NAME('api')]) });
    const result = await runLoad(scn.input);

    assert.equal(result.exitCode, 1, 'a leftover makes the run fail');
    assert.deepEqual(result.leftBehind, [NAME('api')]);
    assert.ok(
      scn.logs.some((line) => line.includes(NAME('api'))),
      'the leftover is named in the log',
    );
    assert.deepEqual(
      leftoversOf(scn).containers,
      [NAME('api')],
      'the failed removal stays visible to the maintainer',
    );
  });

  await t.test('a labelled stale resource of an earlier run is swept before the new run starts', async () => {
    const stale = 'd2rmm-load-zzzzzzzz-api';
    const staleDirectory = `${TMP}/d2rmm-load-zzzzzzzz-AbCdef`;
    const scn = scenario({
      profile: 'smoke',
      staleContainers: [stale],
      sweepFound: [{ kind: 'container', name: stale, labels: { 'd2rmm-load': 'zzzzzzzz' } }],
    });
    scn.fs.dirs.set(staleDirectory, { mode: 0o700 });
    const result = await runLoad(scn.input);

    assert.equal(result.exitCode, 0);
    assert.ok(scn.logs.some((line) => line.includes(`swept a stale container: ${stale}`)));
    assert.equal(scn.fs.dirs.has(staleDirectory), false, 'the stale work directory is removed');
  });

  await t.test('a missing Docker is refused with exit 2 before any container', async () => {
    const scn = scenario({ version: { code: 127, stdout: '', stderr: 'spawn docker ENOENT' } });
    const result = await runLoad(scn.input);

    assert.equal(result.exitCode, 2);
    assert.equal(result.summary, null);
    assert.match(result.refusal, /Docker is not installed/u);
    assert.deepEqual(scn.docker.state.containers.size, 0);
    assert.equal(scn.fs.files.size, 0, 'no file is written');
  });

  await t.test('an image that cannot be built is refused with exit 2 and names the image', async () => {
    const scn = scenario({
      failBuild: (spec) =>
        spec.tag === API_IMAGE_TAG ? { code: 1, stdout: '', stderr: 'pull access denied for node' } : null,
    });
    const result = await runLoad(scn.input);

    assert.equal(result.exitCode, 2);
    assert.match(result.refusal, new RegExp(API_IMAGE_TAG.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&'), 'u'));
    assert.equal(scn.docker.state.k6Runs, 0);
    assert.equal(
      scn.docker.state.calls.some((call) => call[0] === 'run'),
      false,
      'no container starts',
    );
  });

  await t.test('a target variable is refused with exit 2 before any Docker call', async () => {
    const scn = scenario({ env: { LOAD_TARGET: 'http://127.0.0.1:8787' } });
    const result = await runLoad(scn.input);

    assert.equal(result.exitCode, 2);
    assert.match(result.refusal, /LOAD_TARGET/u);
    assert.equal(scn.docker.state.calls.length, 0, 'the guard refuses before the first Docker call');
  });

  await t.test('a capture directory inside the repository is refused before any Docker call', async () => {
    const scn = scenario({ env: { LOAD_TELEMETRY_CAPTURE_DIR: `${ROOT}/captures` } });
    const result = await runLoad(scn.input);

    assert.equal(result.exitCode, 2);
    assert.match(result.refusal, /LOAD_TELEMETRY_CAPTURE_DIR/u);
    assert.equal(scn.docker.state.calls.length, 0, 'the guard refuses before the first Docker call');
  });
});

test('no secret in arguments or logs', { timeout: SLOW_TEST_MS }, async () => {
  const scn = scenario({ profile: 'smoke' });
  const result = await runLoad(scn.input);
  assert.equal(result.exitCode, 0, 'the passing run is the one whose arguments and logs are checked');
  assert.ok(scn.random.issued.length >= 2, 'the password and the bearer were generated from random bytes');

  const password = secretOf(scn.random.issued[0]);
  const bearer = secretOf(scn.random.issued[1]);
  const secrets = [password, bearer];
  for (let index = 0; index < 400; index += 1) {
    const values = secretsOf(index);
    secrets.push(values.session, values.token, values.claimSecret);
  }

  const argumentText = scn.docker.state.calls.map((call) => JSON.stringify(call)).join('\n');
  const logText = scn.logs.join('\n');
  const summaryText = JSON.stringify(result.summary);
  for (const secret of secrets) {
    assert.equal(argumentText.includes(secret), false, 'no secret in a docker argument');
    assert.equal(logText.includes(secret), false, 'no secret in a log line');
    assert.equal(summaryText.includes(secret), false, 'no secret in the summary');
  }
  assert.ok(logText.length > 0, 'the run logs its progress');
});

test('the TLS volume and the certificate container of a run', { timeout: SLOW_TEST_MS }, async (t) => {
  await t.test(
    'the volume is made first, the certificate container runs before Postgres, and the volume goes last',
    async () => {
      const scn = scenario({ profile: 'smoke' });
      const result = await runLoad(scn.input);
      assert.equal(result.exitCode, 0);

      const calls = scn.docker.state.calls;
      const at = (predicate) => calls.findIndex(predicate);
      const volumeMade = at((call) => call[0] === 'volume' && call[1] === 'create');
      const certStarted = at((call) => call[0] === 'run' && nameOf(call) === NAME('cert'));
      const copied = at((call) => call[0] === 'cp');
      const postgresStarted = at((call) => call[0] === 'run' && nameOf(call) === NAME('postgres'));
      const lastContainerRemoval = Math.max(
        ...calls.flatMap((call, index) => (call[0] === 'rm' ? [index] : [])),
      );
      const volumeRemoved = at((call) => call[0] === 'volumeRm');
      assert.ok(volumeMade < certStarted, 'the volume exists before the certificate container');
      assert.ok(
        certStarted < copied && copied < postgresStarted,
        'the CA is copied out before Postgres starts',
      );
      assert.ok(lastContainerRemoval < volumeRemoved, 'the volume is removed after the containers');
      assert.deepEqual(calls[volumeMade], ['volume', 'create', '--label', `d2rmm-load=${RUN_ID}`, VOLUME]);

      const cert = calls[certStarted];
      assert.ok(cert.includes(OPENSSL_IMAGE), 'the certificate container runs the pinned image');
      assert.equal(cert.includes('--rm'), false, 'the certificate container is kept until its CA is copied');
      assert.equal(
        calls.filter((call) => call[0] === 'run' && call.includes(OPENSSL_IMAGE)).length,
        1,
        'one certificate container per run',
      );
    },
  );

  await t.test('a TLS volume that already exists fails the run and nothing of it is removed', async () => {
    const scn = scenario({ profile: 'smoke', existingVolumes: [VOLUME] });
    const result = await runLoad(scn.input);

    assert.equal(result.exitCode, 1);
    assert.match(result.summary.error, /already exists/u);
    assert.equal(scn.docker.state.volumes.has(VOLUME), true, 'the existing volume is not removed');
    assert.equal(
      scn.docker.state.calls.some((call) => call[0] === 'volumeRm'),
      false,
      'no removal of a volume the run did not create',
    );
    assert.equal(
      scn.docker.state.calls.some((call) => call[0] === 'run' && nameOf(call) === NAME('cert')),
      false,
      'no certificate container starts',
    );
  });

  await t.test(
    'a copied CA that is not one certificate block fails the run and removes the certificate container',
    async () => {
      const scn = scenario({
        profile: 'smoke',
        caText: PUBLIC_CA + KEY_FAKE,
      });
      const result = await runLoad(scn.input);

      assert.equal(result.exitCode, 1);
      assert.match(result.summary.error, /carries a private key/u);
      assert.equal(scn.docker.state.k6Runs, 0, 'no step runs');
      assertClean(scn);
    },
  );
});

test(
  'a lost assignment and a dropped arrival count as errors of the step, and the plan carries the tail',
  { timeout: SLOW_TEST_MS },
  async (t) => {
    await t.test(
      'five matches posted, three iterations started and one dropped arrival are three errors',
      async () => {
        const scn = scenario({
          profile: 'smoke',
          k6: () => ({ ...PASSING_K6(), matchesPosted: 5, iterationsStarted: 3, droppedIterations: 1 }),
        });
        const result = await runLoad(scn.input);

        assert.equal(result.exitCode, 0, 'three errors in about a thousand requests still pass');
        assert.equal(result.summary.steps[0].errors, 3, 'two lost assignments and one dropped arrival');
        assert.equal(
          result.summary.steps[0].errorRatio,
          3 / (1000 + 100),
          'the ratio is the formula over the counted errors',
        );
        assert.equal(
          JSON.parse(scn.docker.state.plans[0]).offsets.tailSeconds,
          10,
          'the plan carries the 10 s tail',
        );
        assertClean(scn);
      },
    );

    await t.test('matches that all started an iteration add no error', async () => {
      const scn = scenario({
        profile: 'smoke',
        k6: () => ({
          ...PASSING_K6(),
          errors: 2,
          matchesPosted: 5,
          iterationsStarted: 5,
          droppedIterations: 0,
        }),
      });
      const result = await runLoad(scn.input);

      assert.equal(result.summary.steps[0].errors, 2, 'only the window errors of k6');
    });
  },
);

test(
  'a step makes the listed rooms before k6 starts and changes one every minute while it runs (RLS-18)',
  { timeout: SLOW_TEST_MS },
  async () => {
    // The fake clock sleeps no time at all, so a long k6 run is a count of the driver's ticks: 130 seconds of ticks is two minutes.
    const scn = scenario({
      profile: 'smoke',
      k6: () => PASSING_K6(),
    });
    let ticks = 0;
    scn.input.clock = {
      ...scn.input.clock,
      sleep: () => {
        ticks += 1;
        return new Promise((resolve) => setImmediate(resolve));
      },
    };
    const calls = scn.docker.state.calls;
    await runLoad(scn.input);

    const statements = calls
      .filter((call) => call[0] === 'exec' && call.includes('psql') && call.includes('-c'))
      .map((call) => String(call[call.indexOf('-c') + 1]));
    const seeds = statements.filter((text) => text.includes('insert into lobby.rooms'));
    const changes = statements.filter((text) => text.includes('update lobby.members'));
    assert.equal(seeds.length >= 1, true, 'the rooms are made');
    assert.equal(
      calls.findIndex((call) => call[0] === 'exec' && String(call).includes('insert into lobby.rooms')) <
        calls.findIndex((call) => call.includes('/work/in/journey.mjs')),
      true,
      'the rooms exist before the streams open',
    );
    assert.equal(changes.length, Math.floor(ticks / 90), 'one change every 90 seconds of ticks');
    assert.ok(
      statements.every((text) => !/password|token|secret|cookie/iu.test(text)),
      'no secret in the SQL',
    );
  },
);

test(
  'every step changes the listed rooms for real: the changes go on where the last step left off (RLS-18)',
  { timeout: SLOW_TEST_MS },
  async () => {
    // The rooms are rows of the run's database and outlive a step. A change that toggles a member to the state it already has
    // tells the players nothing, so a second step that starts its changes over from the first room sends the list nothing.
    const scn = scenario({ profile: 'full', env: { LOAD_MAX_STEPS: '3' } });
    const calls = scn.docker.state.calls;
    const updates = () =>
      calls
        .filter((call) => call[0] === 'exec' && call.includes('-c'))
        .map((call) => String(call[call.indexOf('-c') + 1]))
        .flatMap((text) => (text.includes('update lobby.members') ? [text] : []));
    const original = scn.docker.run.bind(scn.docker);
    const perStep = [];
    scn.docker.run = async (args) => {
      if (args.includes('/work/in/journey.mjs')) {
        const before = updates().length;
        // A step lasts until the driver has made two changes in it, as a 160-second step does.
        for (let turn = 0; turn < 500_000 && updates().length - before < 2; turn += 1) {
          await new Promise((resolve) => setImmediate(resolve));
        }
        perStep.push(updates().length - before);
      }
      return original(args);
    };
    await runLoad(scn.input);

    assert.equal(perStep.length, 3, 'three steps ran');
    assert.ok(
      perStep.every((count) => count >= 2),
      `each step made its changes (${perStep.join(', ')})`,
    );
    // Replay the changes on the member each one names: each must put it in a state it was not in.
    const present = new Map();
    for (const text of updates()) {
      const key = /room_id = '([^']+)' and account_id = '([^']+)'/.exec(text).slice(1).join('/');
      const now = text.includes('set left_at = null');
      assert.notEqual(present.get(key) ?? false, now, `a change that changes nothing: ${text}`);
      present.set(key, now);
    }
  },
);

test(
  'the bytes of each event type in the step file reach the step of the summary',
  { timeout: SLOW_TEST_MS },
  async () => {
    const eventBytes = {
      site: { 'room.assigned': 1_000_000, 'room.stage_changed': 500_000 },
      agent: { 'room.assigned': 400_000 },
    };
    const scn = scenario({ profile: 'smoke', k6: () => ({ ...PASSING_K6(), eventBytes }) });
    const result = await runLoad(scn.input);
    const step = result.summary.steps[0];

    assert.equal(step.bytesByEvent.site['room.assigned'], 1_000_000);
    assert.equal(step.bytesByEvent.site['room.stage_changed'], 500_000);
    assert.equal(step.bytesByEvent.agent['room.assigned'], 400_000);
    assert.equal(step.bytesByEvent.other, 50_000_000 - 1_900_000, 'the rest of the metered bytes');
    assertClean(scn);

    const without = await runLoad(scenario({ profile: 'smoke', k6: PASSING_K6 }).input);
    assert.equal(without.summary.steps[0].bytesByEvent, null, 'a step file with no counts gives none');
  },
);

test(
  'the rooms of a step are the ones that reached created in the window, as the journey counted them',
  { timeout: SLOW_TEST_MS },
  async () => {
    const counted = await runLoad(
      scenario({ profile: 'smoke', rooms: 3, k6: () => ({ ...PASSING_K6(), roomsCreated: 37 }) }).input,
    );
    assert.equal(counted.summary.steps[0].roomsCreated, 37, 'the journey count, not the sampled peak');
    assert.equal(counted.summary.maxConcurrentRooms, 37);

    const none = await runLoad(
      scenario({ profile: 'smoke', rooms: 3, k6: () => ({ ...PASSING_K6(), roomsCreated: 0 }) }).input,
    );
    assert.equal(
      none.summary.steps[0].roomsCreated,
      0,
      'zero rooms in the window is zero, not the sampled peak',
    );

    const older = await runLoad(scenario({ profile: 'smoke', rooms: 3, k6: PASSING_K6 }).input);
    assert.equal(
      older.summary.steps[0].roomsCreated,
      3,
      'a step file without the count falls back to the sampled peak',
    );
  },
);

test('LB_SAMPLE lines are the latency samples of a step', () => {
  assert.deepEqual(
    samplesOf(
      [
        'time="x" level=warning msg="LB_SAMPLE 412.5" source=console',
        'time="x" level=info msg="something else" source=console',
        'time="x" level=warning msg="LB_SAMPLE 2001" source=console',
      ].join('\n'),
    ),
    [412.5, 2001],
  );
});

test(
  'a provisioning failure names the route and the player, and the summary keeps the timings',
  { timeout: SLOW_TEST_MS },
  async () => {
    const failed = scenario({ profile: 'smoke', throwOn: '/v1/agents/pairing-codes' });
    const result = await runLoad(failed.input);
    assert.equal(result.exitCode, 1);
    assert.equal(result.summary.passed, false);
    assert.deepEqual(result.summary.steps, [], 'a step that never starts has no row');
    assert.match(
      result.summary.error,
      /step 5 stopped: pairing-codes of player \d+ did not answer \(kind network, \d+ ms\): socket hang up; provisionMsByRoute \{"test-login":\d+,"pairing-codes":\d+,"pair":0,"claim":0\}/u,
    );
    assertClean(failed);

    const passed = scenario({ profile: 'smoke' });
    const ran = await runLoad(passed.input);
    assert.equal(ran.exitCode, 0);
    const timings = ran.summary.steps[0].provisionMsByRoute;
    assert.deepEqual(Object.keys(timings), ['test-login', 'pairing-codes', 'pair', 'claim']);
    for (const ms of Object.values(timings)) {
      assert.ok(Number.isInteger(ms) && ms >= 0, 'each route carries whole milliseconds');
    }
  },
);

test('the sink bytes of each signal reach the step row, and a step file without them reads as zero', async () => {
  const split = { traces: 600, metrics: 100, logs: 300 };
  const withSplit = await runLoad(
    scenario({ profile: 'smoke', k6: () => ({ ...PASSING_K6(), sinkBytesBySignal: split }) }).input,
  );
  assert.deepEqual(withSplit.summary.steps[0].telemetryBytesBySignal, split);

  const without = await runLoad(scenario({ profile: 'smoke' }).input);
  assert.deepEqual(without.summary.steps[0].telemetryBytesBySignal, { traces: 0, metrics: 0, logs: 0 });
});

test('k6Tail: the failed step carries the last lines of k6 stderr, or says there was none', () => {
  const stderr = Array.from({ length: 30 }, (_, i) => `line ${i}`).join('\n');
  const tail = k6Tail({ stdout: 'out', stderr });
  assert.ok(tail.includes('line 29') && tail.includes('line 15') && !tail.includes('line 14 '));
  assert.ok(k6Tail({ stdout: 'only stdout', stderr: '' }).includes('only stdout'));
  assert.equal(k6Tail({ stdout: '', stderr: '' }), '; k6 wrote no output');
});

test('LOAD_TELEMETRY_CAPTURE_DIR is the sink capture directory, and a run without it has none', async () => {
  const sinkRunOf = (scn) => scn.docker.state.calls.find((call) => call.includes('--token-file'));
  const plain = scenario({ profile: 'smoke' });
  await runLoad(plain.input);
  assert.equal(sinkRunOf(plain).includes('--capture-dir'), false);

  const captured = scenario({ profile: 'smoke', env: { LOAD_TELEMETRY_CAPTURE_DIR: '/tmp/capture' } });
  await runLoad(captured.input);
  const args = sinkRunOf(captured);
  assert.ok(args.includes('/tmp/capture:/capture:rw'));
  assert.equal(args[args.indexOf('--capture-dir') + 1], '/capture');
});

test('LOAD_MAX_STEPS ends a local run after that many steps; unset, the ladder runs to its end', async () => {
  const limited = scenario({ profile: 'full', env: { LOAD_MAX_STEPS: '2' } });
  const result = await runLoad(limited.input);
  assert.equal(result.summary.steps.length, 2);
  assert.deepEqual(
    result.summary.steps.map((step) => step.players),
    [25, 50],
  );
});
