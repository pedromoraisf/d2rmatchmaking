# Preview writes — Specification

**Phase**: F3 (brief Revision 3, approved by the maintainer on 2026-12-01) · **Size**: Small · **Security review**: yes
(the CSRF guard of every write and the browser telemetry relay) · **Design**: none (two guards, one predicate passed from
`main/`, one attribute; no new aggregate, route or table)

## Problem

On the phase preview (`https://phase-preview.d2rmatchmaking.pages.dev`, whose `/api` reaches the staging API) a player can
sign in since `preview-sign-in`, but every write answers 403 `{"error":"forbidden"}`: the CSRF guard `requireSameOrigin`
(`apps/api/src/platform/http/guards.ts`) wants `Origin === SITE_ORIGIN`, and the staging API's `SITE_ORIGIN` is
`https://staging.d2rmatchmaking.pages.dev`, not the preview's. The browser's telemetry relay (`requireAgentOrSite`) has the
same rule for a session, so the browser's spans of a preview never arrive. A feature cannot be tried on its preview beyond
signing in.

## Goals

- Where the preview sign-in mode is on (the staging API), a write and a browser telemetry batch from a preview's own
  address are accepted, on exactly the address rule of `preview-sign-in` PSI-02.
- Everywhere else (production, a staging API with the mode off) the guards behave as they do today.
- Every refusal of these guards leaves a short reason, in the log and on the span, so the next 403 is found in one query.

## Out of scope

| What                                                                                       | Where it goes                                                                  |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| A preview whose `/api` reaches its own API (ADR 030): its `SITE_ORIGIN` is its own problem | Not covered, as in `preview-sign-in`                                           |
| CORS headers, a token in a header, a second cookie, any change to the session cookie       | Not asked: the browser still reaches the API only through its own `/api` proxy |
| The agent routes (`requireAgent`) and the agent's bearer path of the relay                 | Unchanged: a preview's origin never widens what an agent token reaches         |
| Trace roots in Grafana, the browser's flush on page hide, `http.route` on API spans        | `trace-roots` (the next feature of Revision 3)                                 |
| A new environment variable                                                                 | None: the mode is `PREVIEW_SIGN_IN_DOMAIN` (`preview-sign-in` PSI-07)          |

## Requirements

"A preview origin" is a text for which `parseReturnOrigin(origin, domain)` (`modules/identity/domain/preview-origin.ts`,
`preview-sign-in` PSI-02) is ok, `domain` being `PREVIEW_SIGN_IN_DOMAIN`.

- **PVW-01** — WHERE the preview sign-in mode is on, `requireSameOrigin` SHALL accept a non-GET request whose `Origin` is a
  preview origin, as it accepts one whose `Origin` is exactly `SITE_ORIGIN`; the body SHALL still have to be JSON. A GET and
  a HEAD stay unchecked as today.
- **PVW-02** — WHERE the preview sign-in mode is on, `requireAgentOrSite` SHALL accept, on its session-cookie path, a valid
  session whose `Origin` is a preview origin as it accepts one whose `Origin` is `SITE_ORIGIN`. Its bearer path SHALL not
  change.
- **PVW-03** — The guards SHALL accept no other address: the bare domain (the apex), two labels, `http`, a port, a path or a
  trailing slash, user information, a query, capitals, a trailing dot, an empty `Origin`, no `Origin`, another domain and the
  domain as a prefix of another SHALL be refused as they are today (403), whatever the mode.
- **PVW-04** — WHERE the preview sign-in mode is off (no `PREVIEW_SIGN_IN_DOMAIN`: every production API, and any other API
  without it), the guards SHALL accept only `SITE_ORIGIN`. The accepted domain SHALL reach the guards from `main/`, from
  the same setting as the sign-in; the guards SHALL read no environment and no environment name.
- **PVW-05** — Nothing else about the guards SHALL change: a write still needs a valid session cookie (401 without one, and
  with an `Authorization` header on a site route), a JSON body (403 otherwise), and the API still sends no CORS headers; a
  refused request SHALL still answer 401, 403 or 429 with the bodies of today (`unauthenticated`, `forbidden`,
  `rate-limited`) and `Retry-After` where it has it.
- **PVW-06** — WHEN `requireSameOrigin`, `requireAgentOrSite` or `requireSession` refuses a request THEN it SHALL log one
  line at `info` level with the reason code, and set the reason on the active span as `d2r.guard.reason`. The codes are
  `origin-mismatch`, `not-json`, `no-credential`, `bad-bearer`, `agent-unknown`, `session-unknown` and `throttled`. The
  line and the attribute SHALL carry no header value, no origin, no token, no cookie and no account id.
- **PVW-07** — The guards in `platform/http` SHALL receive the allowed-origin rule as a function from `main/` and SHALL
  import nothing from a module's internals; `pnpm arch` SHALL stay green (rule 1).
- **PVW-08** — No route's answer SHALL change: `openapi.json` SHALL not change, and `pnpm contracts:check` SHALL leave no
  drift (rule 2).

## Sources

| ID     | Source                                                                                                                      |
| ------ | --------------------------------------------------------------------------------------------------------------------------- |
| PVW-01 | Brief Revision 3 (F3); ADR 012 (same-origin session through the proxy, CSRF guard); `preview-sign-in` PSI-02, PSI-07; FR-02 |
| PVW-02 | Brief Revision 3; AD-099 (the relay's guard); `docs/engineering/telemetry.md`; NFR-09                                       |
| PVW-03 | Brief Revision 3; `preview-sign-in` PSI-02 (the exact, unnormalised rule)                                                   |
| PVW-04 | Brief Revision 3; `preview-sign-in` PSI-07; ADR 032; rule 13                                                                |
| PVW-05 | ADR 012; IDB-10 (refusals without a session or from another origin); AD-099                                                 |
| PVW-06 | Rule 10; `docs/engineering/telemetry.md` (bounded attributes, no credential); IDB-11                                        |
| PVW-07 | Rule 1; `.dependency-cruiser.cjs`; design.md § Platform                                                                     |
| PVW-08 | Rule 2; ADR 020                                                                                                             |

## Requirement Traceability

| Requirement ID | Story                                       | Proof                                                                                                               |
| -------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| PVW-01         | A tester writes from the phase preview      | acceptance `@PVW-01` (declare ladder and era from a preview's address: 204); guard unit tests; app integration test |
| PVW-02         | The preview's spans reach the relay         | acceptance `@PVW-02` (a browser batch from a preview's address is accepted); guard unit tests; relay route test     |
| PVW-03         | No other address is let in                  | acceptance `@PVW-03` (outline over the refused addresses); guard unit table                                         |
| PVW-04         | Production keeps one origin                 | acceptance `@PVW-04` (mode off: 403); guard unit test with no predicate; `render.ts` composition test of the wiring |
| PVW-05         | The guards are no weaker for it             | acceptance `@PVW-05` (no session 401, not JSON 403); the existing guard and IDB-10 / CHR-16 tests stay green        |
| PVW-06         | The next 403 explains itself                | unit tests with an in-memory span exporter and a log sink; integration test over the real log output; no scenario   |
| PVW-07         | The platform stays free of module internals | `pnpm arch`; unit test that the guards take a function; no scenario                                                 |
| PVW-08         | No contract change                          | `pnpm contracts:check`; no scenario                                                                                 |

## Decisions (conservative defaults)

Marked ★ are the ones the maintainer should confirm; they go to the phase `decisions.md` at the first PR.

- **D-01 The rule is a function given to the guards, not a domain.** `createGuards` takes `allowsOrigin(origin): boolean` (a
  second accepted origin beside `SITE_ORIGIN`); `main/app.ts` builds it from `config.previewSignIn?.domain` and
  `parseReturnOrigin`, which the identity module exports through its `index.ts`. With no domain it is a function that
  answers false. One rule, in one place (the identity domain), for sign-in and for writes.
- **D-02 ★ `requireSession` also logs its reason.** The brief names two guards; a preview write passes `requireSession`
  too and its 401 is the first thing a tester meets, so it carries the same vocabulary. The codes are a closed set
  (PVW-06).
- **D-03 The reason is a log line at `info` and a span attribute, `d2r.guard.reason`.** A refusal is not an error of the
  API. Exported logs are `warn` and above, or tied to a sampled span, at most 20 a second (AD-100): this `info` line is therefore
  exported only when its request's trace is sampled (with its `trace_id`), and never as a flood. It carries a code of the closed
  set and nothing from the request, so exporting it exposes nothing. The key is added to the telemetry package's attribute list (a key outside it is dropped by the exporters).
- **D-04 The 403 and 401 bodies stay as they are.** The reason is for the operator, not the caller (no oracle); no
  contract changes.
- **D-05 ★ A preview may write as the player whose session cookie its own address holds, and nothing more.** The cookie is
  `__Host-` and host-only, so a preview's address has its own jar; `pages.dev` is a public suffix, so two previews are
  cross-site and `SameSite=Lax` keeps the cookie from a write made by another preview's page. The API sends no CORS
  headers. The new accepted `Origin` therefore adds no way for one preview's script to act as a player on another origin.
  Anyone who can push a branch of this repository can serve code on a preview address (see Risks).
- **D-06 ★ A defect found on the way: the relay's `admit` read the answer of its guard from `await guard()`.** A Fastify reply is
  thenable, so the awaited value was `undefined` after the guard answered: a refused request fell through, tried a second
  `send` and logged `Reply was already sent` at `warn` (exported, AD-100), and the address bucket of a failed credential
  (documented in the relay) was never charged. It now reads `reply.sent`. The relay tests are unchanged and green; an
  integration test pins the single answer and the clean log. Reversal: none wanted.
- **D-07 A body that is not JSON is 403 only where the guard answers first.** Fastify validates a body against the route's schema
  before the `preHandler` that holds the guard, so a declaration (`PATCH /v1/me/characters/:id`) sent as `text/plain` is
  answered 400 by the validation, and the order is unchanged here (moving the CSRF guard earlier is a change of behaviour of
  every write, not asked). `@PVW-05` proves the 403 on a route with no body schema, the sign-out, from a preview's address.

## Open questions (with the default taken)

1. **Should `requireSession`'s refusal be logged too?** Default: yes (D-02).
2. **Log level of a refusal.** Default: `info` (D-03); a flood of refusals is bounded by the route limits.

## Risks

- **Who can publish a preview.** `site.yml` deploys a preview only for a push to `main` or a delivery branch, and for a pull
  request whose head repository is this repository (`github.event.pull_request.head.repo.full_name == github.repository`),
  so a pull request from a **fork cannot publish a preview** under `*.d2rmatchmaking.pages.dev`; `stage-deploy.yml` holds
  the Cloudflare credentials. A person with push rights to the repository can publish any label. The security review should
  confirm both workflows; the pull request says so (the brief asks).
- The accepted rule is the sign-in's: one label, exact, no normalisation. A bug in `parseReturnOrigin` is a bug in both; its
  table test (35 rows) is the proof for both.
- The browser telemetry of a preview starts to reach the API: more spans on staging, within the relay's budgets.
