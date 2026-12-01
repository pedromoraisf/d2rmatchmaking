# Trace roots — Tasks

Spec: `spec.md` · Scenarios: `acceptance.feature` · No `design.md` (Small) · Branch: `feat/F3-trace-roots` → `phase/F3`

Placement:

- The flush: `packages/telemetry/src/web-sdk.ts` (`startWebTelemetry` registers the two listeners on an injected page target
  and returns their removal in the handle's `shutdown`); the site passes `window`/`document` from `apps/web/src/shared/telemetry.ts`.
- The route on the server span: a hook in `apps/api/src/platform/http/` beside `request-metrics.ts`, registered from
  `main/app.ts`. No change to `instrument.ts`, the sampler or the exporters.
- Doc: `docs/engineering/telemetry.md` ("Anatomy of a trace", "Why some API traces show root span not received").
- Acceptance steps in `tests/acceptance/steps/trace-roots.steps.ts`, reusing the traced stack and the trace reader of
  `observability.steps.ts`.

Rules:

- Tests derive from `spec.md` and `acceptance.feature`; neither is edited to make code pass (rule 3). The sampler tests,
  `request-metrics` tests and the `@OBS-*` scenarios stay green unchanged.
- No sampler change, no new attribute key, no value of a person in a name or an attribute (rule 10).
- Prefix Node commands with `PATH=/opt/node26/bin:$PATH` in a cloud session; `dockerd` running and an empty `DOCKER_CONFIG` for
  integration and acceptance (`docs/engineering/cloud-sessions.md`).
- "Telemetry gate" means
  `pnpm --filter @d2rmm/telemetry exec vitest run && pnpm --filter @d2rmm/web exec vitest run src/shared/telemetry && pnpm --filter @d2rmm/web typecheck`
  (ran once on 2026-12-01 on `phase/F3`: pass).
- "API gate" means
  `pnpm --filter @d2rmm/api exec vitest run src/platform/http src/main && pnpm --filter @d2rmm/api typecheck && pnpm --filter @d2rmm/api lint && pnpm arch`
  (ran once: pass). The request-metrics proof is an integration test:
  `pnpm --filter @d2rmm/api exec vitest run -c vitest.integration.config.ts src/platform/http/request-metrics.int.test.ts` (ran once: 1 passed).
- "Acceptance gate" is
  `cd tests/acceptance && pnpm exec bddgen && pnpm exec playwright test --grep "@TRR-0" --trace off` (the form
  `pnpm --filter … test:acceptance -- --grep …` ignores the filter; `@OBS-01` alone took 1.4 min on the first run, the traced
  stack builds the site once). Read the exit status of `bddgen` over the whole suite after the last edit to a step file (a
  step's first argument is `({ world }, …)`, never `_fixtures`).
- A scenario is never skipped. If the browser does not let the flush of `pagehide` finish (spec open question 1), stop and report
  the measured loss.

## Batch 1 — the flush, the route and the proofs

- [ ] T1 — The flush on hide (TRR-01): `startWebTelemetry` takes the page target, calls `forceFlush()` on `visibilitychange` when
      the document is hidden and on `pagehide`, registers nothing when disabled, removes both listeners on `shutdown`; tests
      with a fake target and an in-memory exporter: a hide sends the queued span before the 5 s batch, a second event right
      after sends nothing twice, a visible `visibilitychange` flushes nothing, disabled registers no listener, a failing
      export is silent. Gate: the telemetry gate
- [ ] T2 — The site passes its page (TRR-01): `shared/telemetry.ts` hands `window` and `document` to the start; a test that the
      site registers the listeners only when telemetry is on. Gate: the telemetry gate
- [ ] T3 — The route on the server span (TRR-02, TRR-04): a hook that, for a request with a matched route, calls `updateName`
      with `METHOD template` and sets `http.route` on the active server span from `request.routeOptions.url`, in `onRequest` so a
      guard's early answer is covered; an unmatched request keeps the method and gets no attribute. Unit test with an in-memory
      span exporter over a handled route, a route with a parameter, a guard's 401 and 403, an unmatched path and a query string
      (never in the name); and a test over the real route table that every exported name is a registered template. Gate: the
      API gate
- [ ] T4 — The attribute survives both tiers and sampling is unchanged (TRR-03, TRR-04, D-05): a telemetry test that `http.route`
      passes the redacting exporter in the full and the production tier; the sampler tests run unchanged. Gate: the telemetry gate
- [ ] T5 — Acceptance steps (TRR-01, TRR-02): "opens the profile and the page is hidden / left at once", "the backend holds the
      site's navigation span … within 3 seconds", "a client sends … to the traced API", "a server span named … with the route /
      with no route", reusing the traced stack's trace reader. Gate: the acceptance gate (first run), then
      `cd tests/acceptance && pnpm exec bddgen` over the whole suite, exit 0
- [ ] T6 — Doc (TRR-05): `docs/engineering/telemetry.md` names the span's `METHOD route` and `http.route` and lists the causes of
      "root span not received" (removed: the preview's refused relay, the unflushed page; left: the agent's sampling), with a
      harness test that the page names `http.route`. Gate: `pnpm test:harness` (ran once: pass)
- [ ] T7 — Hand-off: the API gate, the telemetry gate, `pnpm contracts:check` (no route changes), `pnpm specs:check`, `pnpm lint`,
      `pnpm typecheck`, `@TRR-0` and `@OBS-` scenarios, a merge of `origin/phase/F3`, the push, and a report to the orchestrator
      with the shas, the measured result of open question 1 and anything for the maintainer. Gate:
      `pnpm --filter @d2rmm/api exec vitest run && pnpm contracts:check && pnpm specs:check`
