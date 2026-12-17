# Preview sign-in — Specification

**Phase**: F3 (brief Revision 1, approved by the maintainer on 2026-11-29: "Aceito o recomendado") · **Size**: Medium ·
**Security review**: yes (OAuth, session cookie, the Pages proxy, two unauthenticated routes) · **Design**:
[`design.md`](design.md) (security-sensitive, so it has one although it is Medium)

## Problem

Battle.net returns only to the callback addresses registered on the staging client
(`docs/engineering/delivery.md` § 3). A feature pull request's preview (`feat-f3-….d2rmatchmaking.pages.dev`) is not one
of them, so nobody can sign in on it, and the maintainer cannot try a feature on its preview. Registering every
branch's address is not possible: Battle.net takes a fixed list and the labels change with every branch.

## Goals

- A player signs in with Battle.net on a feature preview, and on `phase-preview`, and ends signed in **on that preview's
  own address**, with the normal session cookie, so every other route works there as it does on staging.
- The only address Battle.net ever sees is the one already registered (the staging callback).
- Nothing in the flow lets a stranger send a player's browser to a site the project does not own, move a code to another
  origin, replay a code, or sign a victim in as someone else.
- Production does not issue or accept a code, and a test proves it.

## Out of scope

| What                                                                                     | Where it goes                                                              |
| ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| A preview whose `/api` reaches its own API (ADR 030): its own callback is not registered | Not covered; such a preview signs in with the test sign-in of staging only |
| Registering more addresses on the Battle.net client, or a wildcard                       | The maintainer's, and Battle.net takes no wildcard                         |
| Production, its client and its site                                                      | The mode is off there (PSI-07)                                             |
| The sign-in flow itself on staging and production, sign-out, the session's 7 days        | `identity-bnet`, unchanged (PSI-08)                                        |
| Pairing the desktop agent from a preview                                                 | `identity-bnet` and the pairing steps, unchanged                           |
| Any domain but the configured one (a custom domain bought later)                         | One environment value changes; no code                                     |
| Letting the staging site itself start through this path                                  | It keeps the normal flow (PSI-08)                                          |

## Requirements

"The preview" is a site served on a Pages address of the allowed domain that is not the API's own site. "The API" is
the staging API the preview's `/api` proxy reaches. "The allowed domain" is `PREVIEW_SIGN_IN_DOMAIN`, for example
`d2rmatchmaking.pages.dev`.

### Starting on a preview

- **PSI-01** — WHEN a visitor on a preview chooses "Sign in with Battle.net" THEN the site SHALL start the sign-in with
  its own origin as the return address, and WHEN the API accepts it (PSI-02) THEN it SHALL redirect the browser to
  Battle.net with the redirect URI `<SITE_ORIGIN>/api/v1/auth/bnet/callback` (the address already registered, never the
  preview's), a fresh random `state` and a PKCE `S256` challenge, SHALL keep the attempt (the state, the PKCE verifier,
  the return address, a hash of the browser binder below and an expiry 10 minutes ahead) on the server, and SHALL bind
  the attempt to that browser with a `__Host-`, HttpOnly, Secure, `SameSite=Lax` binder cookie set on the preview's own
  address.
- **PSI-02** — The API SHALL accept a return address only when the whole text is `https://<label>.<allowed domain>`:
  one label of lowercase letters, digits and hyphens (1 to 63, no leading or trailing hyphen) and the allowed domain
  exactly, with no port, user information, path, query, fragment, trailing dot or second label, and nothing is
  normalised first. IF the text is anything else, THEN the API SHALL answer 400, start no attempt, set no cookie and
  never redirect to it, so the login route is no open redirect. A return address equal to `SITE_ORIGIN` SHALL take the
  normal flow of PSI-08.

### Coming back

- **PSI-03** — WHEN Battle.net redirects to the callback with a `state` that names a live preview attempt THEN the API
  SHALL use that attempt once (a second callback with the same state fails), exchange the code with the attempt's
  verifier, find or create the account as `identity-bnet` does, and instead of opening a session SHALL create a
  sign-in code: 32 random bytes in base64url, stored only as its hash, bound to the attempt's return address, binder
  hash and account, and valid for `PREVIEW_SIGN_IN_CODE_TTL_SECONDS` (default 30). It SHALL answer 302 `no-store` to
  `<return address>/#preview-sign-in=<code>` and SHALL set no session cookie on the staging address. The code SHALL
  travel in the fragment, never in the path or the query.
- **PSI-04** — WHEN the preview sends `POST /v1/auth/bnet/preview-exchange` with the code THEN the API SHALL consume it
  and, only when its `Origin` header is exactly the code's return address, the binder cookie matches the code's binder
  hash and it has not expired, SHALL open a normal session for the account (a new random token, 7 days, the same
  `__Host-d2rmm_session` cookie and attributes as `identity-bnet`, set on the preview's address through its proxy),
  clear the binder cookie and answer 200 with `MeResponse`. The route SHALL create a new session token and SHALL use no
  session or cookie the request already carries.
- **PSI-05** — IF the code is unknown, expired, already used, sent from another origin, sent with no binder or another
  binder, or malformed THEN the API SHALL answer the same 400 `invalid-code` for every case, open no session, and SHALL
  have consumed the code if it existed (a presented code is spent whoever presents it). A callback that fails (a
  refused authorization, a state that does not match, a code Battle.net does not accept, a userinfo error, an attempt
  past its 10 minutes) SHALL redirect to `<return address>/?signin=failed`, create no code and open no session.
- **PSI-06** — A code SHALL work once and for at most its lifetime, `PREVIEW_SIGN_IN_CODE_TTL_SECONDS` from 5 to 60
  seconds (default 30); a value outside the range, or not a whole number, SHALL stop the start. Expired attempts and
  codes SHALL not accumulate: the API SHALL delete the expired rows it passes on every new attempt.

### Where it runs

- **PSI-07** — The mode SHALL be on only when `PREVIEW_SIGN_IN_DOMAIN` is set, and SHALL be off by default. WHILE it is
  off, `GET /v1/auth/bnet/login` with a `return` parameter and `POST /v1/auth/bnet/preview-exchange` SHALL answer 404 and
  the callback SHALL take only the normal flow. IF `D2RMM_ENV` is `production` and the variable is set, THEN the API
  SHALL refuse to start. The value is read only in `main/` (rule 13); the mode is a plain setting passed to the
  module, never a check of the environment name inside it.
- **PSI-08** — WHEN a login has no `return` parameter, or one equal to `SITE_ORIGIN`, THEN the whole of `identity-bnet`
  (IDB-01 to IDB-06) SHALL behave as before, bound by the `__Host-d2rmm_oauth` cookie, on staging and on production; a
  callback whose state names no preview attempt SHALL fall to that check unchanged.

### On the preview's page

- **PSI-09** — WHEN a page loads with `#preview-sign-in=<code>` in its address THEN the site SHALL remove the fragment
  from the address and the history before any request, span or other script reads it, send the code once to the
  exchange and, on 200, show the player signed in; on any other answer it SHALL show "Sign-in with Battle.net failed.
  Please try again." and stay signed out. A page that loads on production or on `SITE_ORIGIN` SHALL not send `return`,
  and a fragment on it SHALL be dropped and never sent.

### Quality

- **PSI-10** — The code SHALL appear in no log line, span, metric, error body or `Referer`, and no response that carries
  or takes it SHALL be cacheable. The log redaction SHALL cover the exchange body's `code`, the browser's own telemetry
  SHALL not record the fragment, and the request log SHALL keep the query out of its lines as it does today.
- **PSI-11** — The new paths SHALL have spans (`identity.bnet-login` with its `mode`, `identity.bnet-callback` with its
  `mode`, `identity.preview-exchange`) whose attributes are bounded enums (`outcome`, `mode`): never the code, the state,
  the verifier, the binder, the return address or an account id outside the journey ids of `identity-bnet`, and a
  failure records no secret (rule 10).
- **PSI-12** — `openapi.json` SHALL list the `return` query parameter of `GET /v1/auth/bnet/login`, `POST
/v1/auth/bnet/preview-exchange` with `PreviewSignInExchangeRequest` and its 200, 400 and 404 answers; `pnpm
contracts:openapi` SHALL leave no drift (rule 2, ADR 020).

## Sources

| ID     | Source                                                                                                                                       |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| PSI-01 | FR-01; brief Revision 1 (F3); IDB-01; `docs/engineering/delivery.md` § 3 (redirect URLs of the staging client)                               |
| PSI-02 | FR-01; brief Revision 1 ("accepted only when it is an `https://<label>…` origin … checked on the server"); ADR 030 (Pages preview addresses) |
| PSI-03 | FR-01; brief Revision 1 ("one-use code that lives a few seconds … bound to that origin"); IDB-02; ADR 012 (the cookie is first-party)        |
| PSI-04 | FR-01; brief Revision 1; ADR 012 (a session cookie only on the address that proxies, `__Host-`); IDB-02                                      |
| PSI-05 | FR-01; brief Revision 1 ("used once, and refused after it expires"); IDB-04                                                                  |
| PSI-06 | brief Revision 1 ("lives a few seconds"); ADR 032 (config from the environment); rule 13                                                     |
| PSI-07 | brief Revision 1 ("Production never issues one", "covers feature previews whose `/api` reaches staging"); ADR 032; rule 13; IDB-06           |
| PSI-08 | FR-01; IDB-01 to IDB-06                                                                                                                      |
| PSI-09 | FR-01; brief Revision 1 ("the preview exchanges it, through its own `/api` proxy"); IDB-04 (the failure message); NFR-12                     |
| PSI-10 | Brief Revision 1; IDB-11; rule 6; `docs/engineering/telemetry.md` (OBT tiers, no credential in an attribute)                                 |
| PSI-11 | Rule 10; `docs/engineering/telemetry.md`; IDB-12                                                                                             |
| PSI-12 | Rule 2; ADR 020                                                                                                                              |

## Requirement Traceability

| Requirement ID | Story                                            | Proof                                                                                                                          |
| -------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| PSI-01         | A tester starts sign-in on a feature preview     | acceptance `@PSI-01` (Battle.net sees the staging callback only); route unit test                                              |
| PSI-02         | Only the project's previews can be returned to   | acceptance `@PSI-02` (outline over good and bad addresses); unit test of `parseReturnOrigin` with a table of bad inputs        |
| PSI-03         | The browser comes back to the preview            | acceptance `@PSI-03`; use-case unit test with fake store and clock                                                             |
| PSI-04         | The preview becomes signed in on its own address | acceptance `@PSI-04`; route test of cookie attributes; integration test of the table                                           |
| PSI-05         | A bad code or a failed callback opens nothing    | acceptance `@PSI-05` (outline over every refusal); integration test of one-use consumption                                     |
| PSI-06         | The code is short-lived and single-use           | acceptance `@PSI-06`; config unit test for the range; use-case test with `FakeClock`; sweep integration test                   |
| PSI-07         | Production never does this                       | acceptance `@PSI-07` (mode off); config unit test (production + variable refuses to start); `render.ts` composition test       |
| PSI-08         | Staging and production sign-in are unchanged     | acceptance `@PSI-08`; every `identity-bnet` scenario stays green                                                               |
| PSI-09         | The preview's page finishes the sign-in          | acceptance `@PSI-09`; component and unit tests of the fragment handler (order of effects)                                      |
| PSI-10         | The code leaks nowhere                           | unit tests: log redaction paths, response headers, browser telemetry URL; acceptance `@PSI-10` (headers); no scenario for logs |
| PSI-11         | Telemetry without secrets                        | unit tests with an in-memory span exporter; no scenario                                                                        |
| PSI-12         | The contract lists the route                     | `pnpm contracts:check` and the OpenAPI route-list integration test; no scenario                                                |

## Threats and the requirement that answers each

| Threat                                                                                                                               | Answer                                                                                                                                                                                                                                                                                |
| ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Open redirect: `return=https://evil.example`, `…pages.dev.evil.example`, `https://a.b.pages.dev`, `https://x@evil`, a port or a path | PSI-02: an exact, unnormalised pattern on the server; refused with 400 before any state exists                                                                                                                                                                                        |
| A code moved to another origin (the attacker's own preview)                                                                          | PSI-04: the code is bound to its return address and checked against the request's `Origin`; PSI-05: spent on first presentation                                                                                                                                                       |
| Replay of a code or of a callback                                                                                                    | PSI-03 (the state is used once), PSI-05, PSI-06 (single use, a few seconds)                                                                                                                                                                                                           |
| Login CSRF / session fixation: a victim is signed in as the attacker                                                                 | PSI-01, PSI-04: the code is useless without the binder cookie that only the browser that started on that preview holds; the session token is always new                                                                                                                               |
| A code in a log, a span, a `Referer`, a cache or browser telemetry                                                                   | PSI-03 (fragment), PSI-09 (removed before anything reads it), PSI-10, PSI-11                                                                                                                                                                                                          |
| A forged return address smuggled in the callback                                                                                     | PSI-01: the address is read from the stored attempt, never from the callback's query                                                                                                                                                                                                  |
| Mode left on in production                                                                                                           | PSI-07: off by default, the start refuses in `production`, one test                                                                                                                                                                                                                   |
| Filling `identity.preview_sign_ins` faster than the sweep removes rows                                                               | PSI-06: `GET /v1/auth/bnet/login` with a `return` and `POST /v1/auth/bnet/preview-exchange` each pass the route limiter (`PREVIEW_SIGN_IN_LIMIT`, 20 a minute per client address, a budget of its own for each); the 21st answers 429 with `Retry-After` and stores or spends nothing |
| Guessing a code                                                                                                                      | PSI-03: 256 random bits, stored hashed, valid seconds                                                                                                                                                                                                                                 |

## Decisions (conservative defaults)

Marked ★ are the ones the maintainer should confirm; they go to the phase `decisions.md` at the first PR.

- **D-01 ★ The state is random and the attempt is stored on the server, not a signed value.** The brief says the return
  address is "carried in the signed OAuth state". A signed state would need a new secret (the maintainer's) and the PKCE
  verifier still needs a place the callback can read without a cookie on the staging address, because the cookie lives
  on the preview. A server-side attempt keyed by the state's hash gives the same guarantee (the address is bound to the
  state by the server, never by a later request) and needs no secret. Reversal: sign and seal the attempt into the state.
- **D-02 ★ A binder cookie on the preview's address ties the code to the browser that asked.** Not named in the brief;
  without it, anyone could send a victim a login link and have the victim's preview exchange the attacker's code
  (login CSRF). Cost: one more cookie. Reversal: none wanted.
- **D-03 The code travels in the URL fragment.** A fragment is not sent to any server, not logged by Pages or the
  proxy and not in `Referer`. Reversal: a query parameter (rejected: it would reach logs).
- **D-04 ★ One new table, `identity.preview_sign_ins`, one migration.** A one-use code and a callback that cannot read a
  cookie need shared, durable state; the processes are stateless (rule 13) and Redis is not allowed (ADR 006). The
  sessions table cannot hold it: a session is valid for 7 days and has no origin or binder. See design.md.
- **D-05 ★ Production refuses to start with the mode set.** Failing the start makes a wrong setting visible at once; the
  alternative, ignoring it, would hide it. Reversal: ignore it and log once.
- **D-06 The code lives 30 seconds by default, 5 to 60 allowed.** The round trip needs one redirect and one request; 30
  seconds covers a slow phone. A longer time widens the window of PSI-05.
- **D-07 Every exchange failure answers the same body.** No oracle tells an attacker whether a code existed, expired or
  came from the wrong origin. The server's span says which (a bounded `outcome`).
- **D-08 A malformed `return` answers 400 JSON, not a redirect to the failure page.** A redirect would need an address
  to go to; there is none the API trusts.
- **D-09 The allowed domain is a single value, `PREVIEW_SIGN_IN_DOMAIN`.** The staging and `phase-preview` labels match it
  too; the site's own origin is dropped to the normal flow (PSI-08). The apex (`d2rmatchmaking.pages.dev`, production)
  has no label and never matches.
- **D-10 No change to the Pages proxy.** It already forwards `cookie`, `origin` and `content-type`, the query and a
  manual redirect, and it passes `Set-Cookie` back. A test pins that it does.
- **D-11 The limit is per client address, and that address is the Pages proxy's.** The API sees the egress address of the
  proxy, not the player's, because the proxy forwards no `X-Forwarded-For` and `TRUST_PROXY_HOPS` counts Render's one
  hop. All previews therefore share one budget of 20 starts and 20 exchanges a minute: enough for a few testers, and a
  flood from one browser can lock the others out for a minute (a denial of service on a staging convenience, never of
  sign-in on staging or production, which do not pass these limits). Reversal: forward the client address through the
  proxy and read it behind a trusted hop.
- **D-12 The span attribute `mode` is written only as `preview`.** The normal flow's spans keep their one attribute,
  `outcome` (IDB-12), so a missing `mode` is the normal flow. No test of `identity-bnet` changes. The exchange route's
  span is `identity.preview-exchange`; the use case under it is `identity.preview-exchange-code`.
- **D-13 No log redaction path is added for the body's `code`.** The app's request log lines carry no body and the URL cut
  at its query (IDB-11), so there is nothing to redact; PSI-10's proof is an integration test over the real log output
  that finds no code, state or binder.

## Open questions (with the default taken)

1. **Sign the state instead of storing the attempt?** Default: store it (D-01).
2. **Binder cookie?** Default: yes (D-02).
3. **Refuse the start in production when the variable is set?** Default: yes (D-05).
4. **The staging Render service needs `PREVIEW_SIGN_IN_DOMAIN=d2rmatchmaking.pages.dev`**: an environment variable on a
   Render service is the maintainer's (rule 7). Default: the runner does not set it; the PR says where. Until it is set,
   the mode is off and nothing changes.

## Risks

- The acceptance stack serves one site origin; the `@PSI-xx @api` scenarios send the preview's `Origin` by hand, and one
  `@web` scenario reaches a preview host through the browser's host mapping (decided in T6; if it cannot, PSI-09 is proved
  by component tests and the scenario says so, never skipped).
- `apps/api` migrations are numbered; the next free number is taken at implementation time (`0015` today) and a merge from
  `phase/F3` before the push settles a clash.
- Browser telemetry might record the document URL with its fragment; T5 checks it and strips it if it does.
