# Lessons

Read this file at the start of every session and before writing a plan. Each lesson is one rule and why it exists.
Add one when the same thing failed twice, when a reviewer or CI caught a class of mistake, or when a blocker was
recorded in a phase's `decisions.md` (ADR 029). Keep each lesson to a rule and a reason; delete a lesson that stops
being true.

## Working loop

- **After three failures of the same thing, stop.** Record the blocker (what failed, the last error, what each attempt
  changed) in the phase's `decisions.md`, add a lesson here if it teaches one, and move to work that does not depend
  on it. Why: in F0 the third and later attempts rarely fixed anything; they repeated the same diagnosis.
- **Change the cause before a retry, never the test or the check.** An unchanged rerun proves nothing.
- **Run a command once before writing it into `tasks.md` as a gate or a proof.** Why: `cargo mutants --locked` is not a
  cargo-mutants flag (`--cargo-arg=--locked` is), and the wrong command in an approved plan cost a full retry cycle in
  agent-hexagonal-migration.
- **Never poll.** Run long work (builds, test suites, `gh pr checks --watch`) in the background and continue on its
  notification. Why: one F0 worker made 1,204 status checks in 76 minutes.
- **Prove a load-gate fix on the per-step numbers before spending a nightly run.** A fix to the load driver comes
  with a unit test (or a local run) showing the measured event has bytes in every step, not only in the total. Why: in
  F3 `room-list` the RLS-18 load gate failed three times; after the third fix `rooms.changed` still had bytes at 25
  players and 0 B at every later step, which the run logs showed and no test had checked.
- **Format files before the format check runs.** Files written by an agent or a tool (reports, `verification.md`) fail
  `pnpm format:check` until Prettier runs on them. Why: a verification gate was spent on formatting alone.

- **A feature's `acceptance.feature` reaches the phase branch together with its steps, in the feature PR.** Why:
  playwright-bdd runs with `missingSteps: 'fail-on-gen'`, so a spec committed to `phase/F1` before its steps would
  fail generation in every other PR's acceptance run (found before the first F1 dispatch).

- **After the last edit to a step file, run `bddgen` over the whole suite and the feature's scenarios again before the
  commit.** Why: a fixtures argument renamed to quiet ESLint (`_fixtures` instead of a destructuring pattern) after the
  scenario had passed broke generation for every feature, and only CI saw it (#223, 2026-11-28).

- **In a fresh worktree, build the agent window once (`pnpm --filter @d2rmm/agent build`) before pushing.** Why: the
  pre-push `cargo clippy` needs `apps/agent/dist` (Tauri `frontendDist`) and fails without it, which looks like a code
  failure (characters, Batch 1).

- **A binary handed to a human is started by CI first.** Every installer CI uploads or releases is smoke-started
  (`--self-check`) before the upload. Why: on 2026-11-19 the PR test installer was built without `D2RMM_API_BASE`, every
  check was green, and the agent exited silently on the maintainer's PC (a GUI-subsystem exe prints nothing).

- **Remove a worker's worktree once its branch is pushed and its report is read.** Each worktree holds 5–7 GB of Rust
  `target/`. Why: on 2026-11-11 six finished worktrees filled the maintainer's disk; a worker could not build, and
  Docker and Postgres failed with I/O errors until Docker Desktop was restarted (characters-reading, lobby-rooms).

- **A task that adds a Rust crate to the agent runs `cargo deny --locked check` in its gate**, and the security reviewer
  reads `apps/agent/src-tauri/deny.toml`. Why: `tauri-plugin-global-shortcut` is banned there, and PR #52 passed the
  worker's gates and both reviews before CI refused it (ready-check, 2026-11-11).

- **A task that adds or changes a route runs the whole API integration suite in its gate**, not only the module's
  tests. Why: `openapi.int.test.ts` pins every route, and three new character routes reached CI unlisted (#44).

- **Never commit a game screenshot, not even blurred, not even on a feature branch.** Why: on 2026-11-11 three of the
  maintainer's D2R screenshots (other players' names blurred) were committed as OCR fixtures and pushed to the public
  `feat/F1-agent-game-name` (commit 614337d). The repository is public and the runner may not force push, so they stay
  in that branch's history (the maintainer chose to keep the record). Real screenshots are read from a local path by an
  `xtask` command; fixtures are drawn. `scripts/check-images.mjs` now refuses captures at commit time and in CI.

- **When `docker pull` (or a Testcontainers start) hangs with no output, look for a stuck `docker-credential-desktop
get`.** Pull the public images with an empty config (`DOCKER_CONFIG=<dir holding {}> docker pull postgres:17-alpine`,
  same for `testcontainers/ryuk`) and run the suite with the same `DOCKER_CONFIG`; never touch `~/.docker`. Why: on
  2026-11-12 the room-view fix waited more than 10 minutes twice on the macOS credential helper before any test ran.
  An empty config also hides `buildx` (the legacy builder then fails on `--platform`), so for image builds such as
  `pnpm test:load` write `{ "cliPluginsExtraDirs": ["/Applications/Docker.app/Contents/Resources/cli-plugins"] }`
  instead of `{}` (F1 review, 2026-11-12).

- **Format and commit a worktree's files from inside that worktree, after `pnpm install` there.** `.prettierignore`
  skips `.claude/worktrees/`, so `prettier --write <worktree path>` run from the main checkout changes nothing and
  says nothing, and without `node_modules` Lefthook does not run. Why: the merge of `phase/F1` into PR #50 reached CI
  unformatted and `verify` failed (2026-11-12).

- **A task that changes the load journey (`scripts/load/k6/`) runs `pnpm test:load` and
  `node --test scripts/load/check/full-summary.check.mjs` before its PR.** Why: journeys-e2e made the k6 journey close
  each room within its iteration, and "rooms open at the step end" silently became 0. Only the phase review's full run
  saw it (F1 review, 2026-11-12).

- **Do not push to a phase branch while the CI of a merge that touches the API is still running.** `ci` cancels the older
  run on a newer push, `api.yml` then refuses to deploy staging ("ci verdict … wait"), and a docs-only push does not start
  `api.yml` again (its `paths:`), so staging silently stays on the old API. Wait for the merge's CI and staging deploy, or
  merge the next API change on top. Why: the docs push of brief Revision 3 (beb06181) cancelled the CI of the #252 merge,
  and the preview-writes fix reached staging only with the #254 merge (F3, 2026-12-01).

## Tests

- **A temporary name in a Rust test needs an identifier that is unique per process.** `cargo nextest` runs each test in a
  process of its own, so a counter in the process is 0 in all of them, and the Windows clock ticks every 100 ns: two
  processes that start together got the same `{nanos}-{number}` directory and one test read the file of another
  (`config_store` expected no file and read the `{}` body of a sibling). Name scratch directories with
  `crate::scratch::scratch_directory` (`<prefix>-<uuid per process>-<nanos>-<number>`), or a `Uuid` of their own. Not
  `std::process::id()`: the agent crates may not use `std::process` (`agent-architecture.test.mjs`, "forbids unsafe code
  and process use"), and the sensor is not to be loosened. Why: job agent 141806945443 (Windows, #242, which does not
  touch the file), `a_file_over_the_size_limit_reads_as_a_body_the_rules_refuse`; the same pattern was in
  `telemetry/switch.rs`; the first fix used the pid and failed that sensor (job 141813922619).
- **No tight wall-clock limits in unit tests.** The maintainer's machine has 8 GB and runs the suites in parallel; a test
  that fails only there and passes in CI is the machine, not the code. Why: the gate watchdog test (1 s margin) and a
  gate-precision timing test failed only under local load.
- **A fixture must be an input the production code accepts.** Read the guard before writing the fixture. Why: an 8x8
  test image produced no observation because the core reads only supported resolutions (1920x1080), and the T46 gate
  failed three times on it.
- **Extract a decision into a pure function and unit-test its boundaries** (rule 12): request validation, status
  mappings, tracing attributes. Why: mutants in `bodyRefusal` and in `shared-kernel/tracing.ts` survived until the rule
  had its own unit tests.
- **When a privacy rule drops personal data, test every attribute key a library can carry it under**, not only the key
  the spec names. Why: observability-e2e, verification finding 1.
- **Read OpenTelemetry metrics in tests with `reader.collect()` on a non-exporting `MetricReader`**, not from an
  in-memory exporter after `forceFlush()`. Why: the exporter returned more series than the view kept (T8).
- **Work done before the first request spends the sampler's shared budget.** Every root span (a statement with no
  parent, a timer job, a boot query) takes a token from the 40-token burst (AD-100). Migrating a fresh database inside the
  traced process records about 47 roots before the first request, and a request that arrives after the budget is spent
  loses its server span. Migrate in an untraced process before the traced one starts. Why: the CI failure of
  `instrument.int.test.ts` (run 42965570821) showed the migration statements and no server span.
- **A reset that truncates must first stop everything that writes by itself** (streams, site-closed timers, the relay),
  not clear them after the truncate. A write alive during the truncate holds a row lock the truncate queues behind, and
  its next statement queues behind the truncate: Postgres ends that as a deadlock (40P01) after its 1 s timeout, and the
  API answers 503. Why: CI run 45038986776, one 1.0 s `reset ... answered 503` on SNM-03 that did not repeat locally
  (376 passed); the artifact was not readable, so the cause is inferred from the 1.0 s and the order of the reset.
- **A read deadlocks with the reset's truncate too, not only a write.** A statement that joins several tables takes their
  locks in its own order, the truncate takes them in the order of its list, and the two meet in a deadlock (40P01, 1 s,
  503). The room list's window (`listing-projector`) reads `lobby.rooms`, `lobby.runs` and `lobby.members` one second
  after any room event, outside `BackgroundWork`, so a window left by the last scenario met the next scenario's reset.
  Anything that reads or writes by itself must be paused by the reset (`roomList.pause()`), and a new reader or timer
  needs its own line there. Why: acceptance job 141614607377 (`reset ... answered 503 ... 40P01` on SNM-03); the artifact
  could not be downloaded, so the cause was proved on the database: `listLive` against the reset's truncate, 300 races,
  5 deadlocks and no other error. The first lesson above blamed streams and timers only; this reader was the one left.
- **Every API of the acceptance stack must be quiet before any of them truncates.** The stack runs two API processes
  (staging and plain), and a third (preview-off) once a scenario asks for it, on one database per worker. The reset
  used to quiet and truncate them one after the other, so the API not yet reset kept sweeping, relaying and flushing the
  room list while the first truncated: a job of the other process met the truncate in a deadlock (40P01, 503), and
  pausing only the API being reset (the previous fix) left that process. `reset-apis.ts` now quiesces every API, resets
  every API and resumes every API (`/__test/quiesce`, `/__test/reset`, `/__test/resume`), and an API started later joins
  the list. A new process on the database must join that list. Why: the quick-match full acceptance (#248) ended 684
  passed, 1 failed, `screen-recognition` `reset-failed ... 40P01`, after the room list fix was merged; proved in
  `test-controls.int.test.ts` with a job in flight in a second API (the reset of the first alone answers 503 40P01; with
  quiesce first it waits for the job and answers 204).
- **The reset must wait for the database to go quiet, not only for the API's own jobs.** A request an agent or a site
  sent just before its scenario ended keeps running in the API after the client is gone (stopping the agent does not
  cancel it), and its transaction takes tables in another order than the truncate: the two meet in a deadlock (40P01,
  1 s, 503) although every job, the relay and the room list were stopped. The reset now polls `pg_stat_activity` until no
  other session runs a statement or holds a transaction (up to 3 s), truncates with `lock_timeout` 500 ms so it never
  joins a cycle, and on a lock it cannot take answers 503 with the sessions still at work (their state and the head of the
  SQL, no values). Why: after the all-APIs fix the deadlock came back in CI jobs 143024923122 and 143230666057 (SNM-05
  and screen-recognition, agent scenarios), the reset answering 503 40P01 at step `truncate` after every API had
  quiesced; the artifact held no API log, so the holder was reached by elimination and proved with a request in flight in
  `test-controls.int.test.ts` (503 40P01 before, 204 after). A test control that fails on a lock should say who holds it.
- **The reset must also wait for the API's in-flight requests, and refuse new ones until it is done.** A request is plain
  `idle` in `pg_stat_activity` between its non-transactional statements (rate limit, lookup, secret hash) and its
  transaction, so the database's quiet wait sees a quiet database while a request of the previous scenario is still in the
  API, and its transaction opens just as the truncate starts (55P03 at the 500 ms lock timeout). `/__test/quiesce` and
  `/__test/reset` now refuse every non-control request with 503 `{ error: 'resetting' }` from the moment they start until
  `/__test/resume` (a reset with no quiesce before it resumes as it ends), and wait, up to `QUIET_WAIT_MS`, for the
  requests counted in flight (`inflight-requests.ts`) before the database wait and the truncate. Why: nightly run
  48449787877, job 148822864232 (phase/F3 8076928b): 762 passed, 1 failed, `server-name-match` SNM-01 Example #5 in the
  fixture's reset, `503 reset-failed step truncate pgCode 55P03`, blocker `idle in transaction` 0.5 s old on
  `insert into "agents"."pairing_codes"` (`POST /v1/agents/pairing-codes`); proved in `test-controls.int.test.ts` with a
  request that reaches its transaction after the quiet check (503 55P03 before, 204 after).
- **Never key a cargo-mutants `exclude_re` on a line number.** Match the file, the mutation text and the function
  (`anchors\.rs:\d+:\d+: replace … in find_cards_in_variants`). Why: lines moved in `anchors.rs` and `layout.rs` and
  three excluded equivalent mutants came back as nightly survivors (nightly 45037822441, #167).
- **A mutation job needs every file its tests read inside the tree cargo-mutants copies, or `--in-place`.** Why: the
  adapters baseline failed in the nightly because `remote_config.rs` tests read the API's `agent-config.json`, and no
  adapters mutant ran (#165).

## Observability and load

- **In the acceptance stack, move only the staging API's clock.** The plain API shares its database, so a plain clock moved
  with it runs the same sweeps on the same rows, and whichever API sweeps first publishes the outbox rows to its own
  bus. When the plain one wins, the staging API's streams never hear the event (`@ARL-01` failed about one run in two
  under 4 workers: the room was `expired` on the site and the agent never dropped it). Why: found by logging the hub and
  the relay in both processes (2026-11-20); a wait or a retry would only have hidden it.

- **Closing a Playwright browser context does not end its `EventSource` connection promptly** (Chromium kept a site
  stream open > 10 s behind the Pages proxy). A Given that needs "the site is gone" closes the browser and then ends the
  account's streams through a test control. Why: queues QUE-05 failed four times on sleeps and polls (2026-11-11).

- **Locally, run the traced scenarios (`@OBS-`) alone with `--workers=1`**, never mixed into a broad acceptance gate.
  Why: the traced stack (API, site, telemetry backend per worker) did not become ready within 90 s under 4 workers on
  the 8 GB machine, and the same 22 scenarios passed with one worker (characters, T14).
- **A port found free is not a port held.** The acceptance stack allocates ports, releases them and binds them seconds
  later, so another worker or the kernel can take one (`Address already in use` from wrangler or the API, four CI runs
  on 2026-11-19). A stack that loses the race restarts on new ports (`support/ports.ts`); never retry on the same port.
  Locally, the `@OBS-`/`@RTL-09` scenarios time out at 5 min when `grafana/otel-lgtm` is not pulled: pull it first.
- **`/healthz` 200 does not prove the API on a port is yours.** When two workers are handed the same port, the one that
  loses the bind is still starting (Node boots for a second) while the other's API answers `/healthz` 200 on it: the
  wait returned ready, the process then died with `EADDRINUSE` unseen, and the worker's first reset went to a foreign API
  and answered 403 (its secret was another's). The wait now also needs a control route to accept the stack's own secret
  (`holdsControlSecret`), so a foreign API keeps it waiting until its own process exits and the stack restarts on new
  ports. Why: acceptance job 141680618401 (`reset of http://127.0.0.1:40937 answered 403` on the first scenario of a
  worker); reproduced as a unit test with a foreign server and a child that binds 400 ms late (the old wait resolved).
- **`instrument.int.test.ts` failed in CI on two PRs in a row (#43, #44).** If it fails a third time, fix the wait on the
  fake OTLP backend instead of rerunning.

- **Read traces from Tempo by trace id, not by search.** The search index of `grafana/otel-lgtm:0.39.0` lags ingest by
  about 30 s.
- **Load-test idempotency keys must be unique across virtual users.** `<name>-<per-VU sequence>` collided and showed up
  as `pending-at-close` errors that looked like a capacity limit.
- **In k6 with `xk6-sse`, no JavaScript timer fires while a stream is open**, and `postgres:17-alpine` has no `openssl`.

## Releases

- **release-please publishes the GitHub Release immediately unless the package sets `"draft": true`** (with
  `"force-tag-creation": true`, since a draft has no tag). Why: agent-v0.3.0 went public and Latest with no assets, so the
  download link and installed agents' `latest.json` were broken until the build ended; `releaseDraft` on tauri-action
  does nothing for a release another tool created.
- **Render's free tier sleeps after idle and takes 30-60 s to wake, so any online probe must wake it first** (retry
  `/healthz` with backoff for about 90 s). Why: `--self-check --online` failed with "the API could not be reached"
  after about 10 s on agent-v0.3.0 and passed on a rerun minutes later.
- **A bot-authored release PR needs "Approve and run" on its workflows before it can merge.** Why: PRs opened by the
  release bot do not start their checks on their own (agent 0.3.0, #70).

- **Measure a mutation build-profile change on the runner for every mutated crate, not on one local slice.** Why:
  #190 measured only an agent-domain slice in the cloud container (5.4 s → 3.3 s per mutant) and raised `opt-level` for
  the whole workspace; on the runner every per-mutant rebuild got slower, agent-core went 20 → 42 min and both
  agent-adapters shards were cancelled at the 60-min timeout (nightly 45115512456). #193 optimises dependencies only.
- **A wrong-type `return false` arm before a deny-by-default tail is a surviving mutant, not extra safety.** Pin the
  rule once per key with a test and keep one deny path. Why: #189 made the sanitizer deny by default and left eight
  arms that no test could tell apart from the tail (#194).

- **Settings land with the code that needs them.** A feature that needs a new environment, secret, variable or external
  client (Battle.net redirect, Render service) merges only with a checklist the maintainer has ticked, and its first
  real deploy is a task gate, not a later surprise. Docs say where a setting lives only after someone saw it there
  (incident 2026-11-23, `docs/engineering/incidents/`).

- **Text a player copies from one app into another is a contract between them: the test types what the screen shows.**
  A step named "the code the agent shows" must type the code as the window renders it, through the same function, not
  the API's raw value. Why: F3 grouped the pairing code as "123 456" in the agent window, the site sent it as typed, and
  the API refused it; `@AWS-06` stayed green because it typed `agent.code` (finding 2026-12-05, `pairing-code-fix`).

- **Test a screen from the states a player leaves behind, not only from an empty account.** A rule such as "show the
  list while the player has no room" needs a scenario where the last room ended. Why: F3 hid the room list from any
  account whose newest room was `closed`, because every list scenario started with no room and every ended-room
  scenario stopped at the ended card (finding 2026-12-08, `ended-room-list`).

- **Check a journey from an empty database, and in each supported game language.** Data saved by earlier builds can
  hide a reading that no longer works, and a reading proven on English prints says nothing about pt-BR (incident
  2026-11-24, `docs/engineering/incidents/`).

## Agent reading

- **Prove OCR on the real font with every glyph the server can generate, not on one fixed name.** Why: presence failed
  in production on `B` read as `8`, and CI only had the real print "DUEL NK LOCKS".
- **A fixed pixel box breaks across window and full screen, because D2R does not scale its HUD linearly; search for the
  words in a wide area.** Why: "Screen: not recognised" in windowed mode.
- **A diagnostic line in the agent window must reflect state changes.** Why: "waiting for the game" after a
  successful match was read as broken presence.
- **Adding a print to `ocr-variations` costs 5–16 runner minutes; check the 120-min cap before a PR adds prints.**
  Why: #107's seven automap and chat prints took the job past the cap twice, and every later PR would read them too.
- **A revert that makes more variants readable can raise `wrong` as well as `correct`.** Compare the reasons per
  print against the last green baseline run before choosing what to revert. Why: #104 spent two 70-minute runs on
  reverts that did not touch the failing class.
- **A test that records `tracing` spans or events must have a process-wide global subscriber that enables everything
  (`core/src/test_interest.rs`), not only `set_default` plus `rebuild_interest_cache`.** Why: `tracing` caches each
  callsite's interest for the whole process, a callsite first registered by another test's thread can cache "never", and
  the span tests then failed at random under `cargo test` (one process) while passing under nextest. The nightly's
  cargo-mutants baseline runs `cargo test`, so `the_span_of_a_closed_panel_says_neither` failed it on 2026-11-21 and 22
  (about 10% of party-only runs, 1% of whole-suite runs before the fix, 0 of 500 after).

## Harness

- **A test that runs git on a scratch repository runs it without the `GIT_*` variables.** A git hook exports them, and in a
  worktree `GIT_DIR` points at the real repository: `scripts/test/design-tokens.test.mjs` ran `git init`, `config` and
  `commit` in a temporary folder from the pre-commit hook and wrote into the real one instead (it set `core.bare`, a test
  identity and two commits on the branch being committed, 2026-12-10). The test file now drops every `GIT_*` variable first.

- **Do not build a gate on a subagent's report or on a tight `git` timeout.** Why: `verdict.mjs` never saw the reports
  (they arrive as a separate message), and 2 s git reads timed out under load and exhausted a session (ADR 029).
- **The gate reads the whole shell command, heredocs included.** A commit message or PR body that names an env file
  in a heredoc or `-m` is denied. Write long messages to a file in the scratchpad and pass it with `-F` /
  `--body-file`.
- **The settings deny rule `Read(./.env.*)` also matches `.env.example`**, so the Write tool refuses it. Ask the
  maintainer to add the lines; do not write the file through the shell around the rule.
- **A reviewer subagent shares the orchestrator's working tree: tell it to read with `git diff` / `git show <branch>:<path>`
  only, never `git checkout`.** Why: on 2026-11-29 a reviewer of #232 left the orchestrator's checkout on a detached feature
  head, and the next `decisions.md` commit and push from that tree failed until it was put back on `phase/F3`.
- **A GitHub Actions artifact can land on any `productionresultssa<N>.blob.core.windows.net` shard; each new shard needs
  its own allowed host.** Why: #231's two `visual-actual` artifacts came from sa19 and sa16 within ten minutes, each
  blocked until the maintainer approved it.
- **A docs-only push to `phase/F3` cancels the running `ci` of the previous phase commit, and the staging deploy of that
  commit then refuses to run ("the ci run … is not green").** Why: on 2026-11-29 two `decisions.md`/roadmap pushes
  cancelled the `ci` that the staging `api` run waited on, twice, and a docs push does not start `api` again. Push docs
  to the phase branch only when no staging deploy waits on the previous commit's `ci`, or batch them with a merge.
- **Each orchestrator hand-off is a child session, and the platform caps the chain's depth.** `get_session` reports
  `lineage.depth` and `lineage.limit` (5 of 8 for ORQ016, on 2026-11-29), and a worker sits one level below the session
  that creates it. Before the chain is two hand-offs from the limit, write the hand-off and ask the maintainer to start
  the next orchestrator from the app, which starts a new chain (`execution-models.md`).
- **Where the orchestrator runs does not change who handles secrets.** Why: F2 kept the orchestrator on the MacBook "to
  not deal with passwords or secrets", and the staging incident of 2026-11-23 happened anyway, because the agent never
  reads secrets (rule 6) and cannot see GitHub environments. What helps is the settings checklist ticked before merge
  (`execution-models.md`).
- **`pnpm --filter @d2rmm/acceptance test:acceptance -- --grep X` ignores the filter and runs the whole suite.** Run a
  feature's scenarios with `cd tests/acceptance && pnpm exec bddgen && pnpm exec playwright test --grep "<tag>" --trace off`.
  Why: preview-sign-in T6 (2026-11-29) found its gate running every scenario; older `tasks.md` files still use the
  first form.
- **Never `await` a Fastify guard that may have answered: `FastifyReply` is thenable.** Check `reply.sent` after the
  guard instead. Why: in preview-sign-in T5 an awaited guard resolved to `undefined` and the handler went on after a
  refusal; a route test caught it.
- **Keep a Markdown list item's code span on one line.** Prettier is not idempotent on a list item whose code span
  wraps: each run moves the break, so the format check fails on a file it just wrote. Why: F3 docs commits
  (2026-11-30) went red on `prettier --check` after `prettier --write`.
- **A push to an agent pull request reruns `ocr-real` and the whole `ocr-variations`, even when only docs changed.** The
  `paths:` filter of a `pull_request` workflow looks at the pull request's whole diff against its base, not at the files
  of the new commit, so a docs-only commit on an agent branch cancels a running variations run and starts a new one
  (about 70 minutes). Put every change, docs included, in the push that the variations run will prove. Why: on #242
  (2026-11-30) a spec-only commit (`b4029241`) cancelled the variations run of `14890a5f`, which was expected to survive.
- **A suite that grows inside one CI job with a fixed timeout fails on an unrelated PR, and `--shard` alone does not split a project that others depend on.**
  Split it across a matrix. In `tests/acceptance`, `harness-root` depends on `chromium`, so Playwright puts the whole
  `chromium` project in the shard that holds @HF-01: `--shard=1/4` listed 768 scenarios and the other shards 0. Run
  `--project=chromium --shard=n/4` and `--project=harness-root --no-deps`, and check that the `--list` counts sum to the
  full count. Why: the `integration` job (acceptance, 768 scenarios) reached 24.6 minutes of 25 and was cancelled on a
  docs-only PR #283 (2026-12-12).
