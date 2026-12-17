# Trace roots — Specification

**Phase**: F3 (brief Revision 3, approved by the maintainer on 2026-12-01: "corrija") · **Size**: Small · **Security review**:
no (no route, no credential and no new attribute that carries a value of a person; the reviewer of the architecture reads it) ·
**Design**: none (one flush on the page's hide, one name and one attribute on the server span)

## Problem

The maintainer's list of the API's traces in Grafana is full of `<root span not yet received>`. The site's requests carry the
`traceparent` of the site's own span, so the API's server span has a remote parent: when the browser's span never reaches the
backend, the trace has no root. Three causes, in order of weight:

1. The browser's spans never arrive on a preview: the relay refuses them (`preview-writes` PVW-02, the first feature of
   Revision 3).
2. The browser exports in batches every 5 seconds (`packages/telemetry/src/web-sdk.ts`). It was thought never to flush when the
   page is hidden or closed; measured, the SDK's browser span processor does flush on `visibilitychange`, and only the
   `pagehide` of a window that sends no `visibilitychange` is not covered (its listener is on the `document`).
3. The API's server spans are named by their method alone (`GET`, `POST`) and carry no `http.route` (only the metrics do,
   `request-metrics.ts`), so a list of traces cannot tell one request from another, and a request refused by a guard looks
   like any other.

## Goals

- A visit leaves its browser spans at the backend even when it ends before the next batch.
- Every API server span says which route it served, in its name and in `http.route`, also when a guard answered before the
  handler ran.
- The sampling decision stays as it is (AD-100: the API re-decides a remote parent that was not sampled).

## Out of scope

| What                                                                                   | Where it goes                                                          |
| -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| The relay refusing a preview's batch                                                   | `preview-writes` (PVW-02), which this feature follows                  |
| Changing the sampler, the ratio or the parent-based rule                               | Not asked; a proposal goes to the orchestrator first (AD-100)          |
| Traces of the desktop agent that lose their root (the agent samples 10% in production) | Documented in `docs/engineering/telemetry.md`; not a defect of the API |
| A Grafana dashboard or an alert on traces without a root                               | Not asked                                                              |
| Any change to the server span's other attributes or to what is redacted                | Unchanged (OBS-28 to OBS-30)                                           |

## Requirements

- **TRR-01** — WHEN the page is left (`pagehide`) THEN the site SHALL flush the spans it holds to the relay at once, without
  waiting for the batch's 5 seconds, and SHALL do it at most once for the same event. WHEN the page becomes hidden
  (`visibilitychange` with the document hidden) the spans SHALL also be handed over at once; the SDK's browser span processor
  already does that (it listens on `visibilitychange` and on `pagehide` of the `document`, where `pagehide` does not arrive
  because it fires on the window), so the site adds only the `pagehide` listener on the **window**. WHEN telemetry is off, the
  site SHALL register no listener. The flush SHALL never block the page and a failed flush SHALL be silent (OBS-19's rule on
  the exporter).
- **TRR-02** — Every HTTP server span of the API for a request that matched a route SHALL be named `<METHOD> <route template>`
  (for example `POST /v1/me/region`) and SHALL carry `http.route` with that template, whether the handler ran or a guard
  answered first (401, 403, 429), with the template of the route as registered (`/v1/me/characters/:id`), never the path
  of the request. A request that matched no route SHALL keep the name of its method alone and SHALL carry no `http.route`.
- **TRR-03** — The sampler of the API, the site and the agent SHALL not change: the same ratio, the same parent-based rule
  (AD-100). The existing sampler tests SHALL stay green unchanged.
- **TRR-04** — `http.route` and the span name SHALL hold the route template only: no identifier, no query string, no
  header value. The set of values SHALL be bounded by the API's route table (rule 10).
- **TRR-05** — `docs/engineering/telemetry.md` SHALL describe the span's new name and `http.route` in "Anatomy of a trace", and
  SHALL list in "Why some API traces show root span not received" the causes this feature removes (the relay's refusal on a
  preview, the unflushed page) and those it leaves (the agent's sampling).

## Sources

| ID     | Source                                                                                                                                         |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| TRR-01 | Brief Revision 3 (F3); OBS-04, OBS-21 (the site's exporter and relay); OBS-19 (the exporter never blocks); `packages/telemetry/src/web-sdk.ts` |
| TRR-02 | Brief Revision 3; OBS-03, OBS-33 (`http.route` on the metrics); `docs/engineering/telemetry.md` § Anatomy of a trace                           |
| TRR-03 | AD-100 (the API re-decides a remote parent that was not sampled); OBS-43 (sampling); brief Revision 3 ("do not change the sampler")            |
| TRR-04 | Rule 10; OBS-28 to OBS-31 (no secret, no unbounded attribute); `docs/engineering/telemetry.md`                                                 |
| TRR-05 | `docs/engineering/telemetry.md` § Reading the traces                                                                                           |

## Requirement Traceability

| Requirement ID | Story                                        | Proof                                                                                                                               |
| -------------- | -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| TRR-01         | A short visit still leaves its browser spans | acceptance `@TRR-01` (the backend holds the site's span before the 5 s batch, after the page is hidden); unit test with a fake page |
| TRR-02         | A trace says which route it served           | acceptance `@TRR-02` (a handled request, a guard-refused request, an unmatched path); unit test with an in-memory span exporter     |
| TRR-03         | The sampling is as before                    | the existing sampler tests, unchanged and green; no scenario                                                                        |
| TRR-04         | Nothing unbounded or personal in the name    | unit test over the whole route table: every name and `http.route` is a registered template; acceptance `@TRR-02` reads one          |
| TRR-05         | The next reader finds the causes in one page | a harness test that the page names `http.route` and the three causes; no scenario                                                   |

## Decisions (conservative defaults)

Marked ★ are the ones the maintainer should confirm; they go to the phase `decisions.md` at the first PR.

- **D-01 The span is renamed where the route is known, in a Fastify hook.** `instrumentation-http` starts the server span
  before routing, so it cannot name it; an `onRequest` hook (the route is set by then, so a guard's early answer is covered)
  reads `request.routeOptions.url` and calls `updateName` and `setAttribute('http.route', …)` on the active span. The
  instrumentation, the sampler and the exporters are untouched. Reversal: remove the hook.
- **D-02 The hook sits next to the request metrics** (`platform/http`), which already read the same template and use the same
  fixed value for an unmatched route; here an unmatched route is left without the attribute rather than given a placeholder.
- **D-03 The SDK already flushes on `visibilitychange`; the site adds `pagehide` on the window.** Found by measurement: the two
  `@TRR-01` scenarios pass with the site's listener removed (the SDK's `BatchSpanProcessor` for browsers, `disableAutoFlush
OnDocumentHide` unset, calls `forceFlush` on `visibilitychange` to hidden). The SDK's own `pagehide` listener is on the
  `document`, but the event fires on the window, so only the window listener closes the case of a browser that sends
  `pagehide` alone. The scenarios stay as a guard against losing the SDK's behaviour (a future `disableAutoFlushOnDocumentHide`
  or a processor swap); the listener is proved by a unit test. `forceFlush()` is the call; the exporter's transport (`fetch`
  with `keepalive`) decides how the bytes leave a closing page.
- **D-04 The sampler is not touched.** If the proof shows the API still re-samples a not-sampled parent into a rootless trace
  that the flush and the relay do not fix, the proposal goes to the orchestrator (AD-100), not into this feature.
- **D-05 No new attribute key.** `http.route` is a standard attribute that the redacting exporters already pass (the metrics
  use it); a test confirms it survives both tiers.

## Open questions (with the default taken)

1. **Does the browser let a flush started on leaving finish?** Answered: yes. The scenario that leaves the page reads the post
   the page made while leaving (kept by a `fetch` wrapper in `sessionStorage`) and finds its span in the backend.
2. **Rename also the spans of the relay and `/healthz`?** Default: no, they are not traced as server spans today
   (`UNTRACED_PATHS`).

## Risks

- This feature follows `preview-writes`: without it the browser's batches from a preview still meet a 403 and the acceptance
  scenarios of the traced stack (which run on the site's own origin) cannot show the improvement on a preview. The scenarios
  here run on the stack's origin and do not depend on it.
- `updateName` on a server span after the sampler decided is allowed by the SDK (the name is not a sampling input here); a
  test over the exporter proves the exported name.
