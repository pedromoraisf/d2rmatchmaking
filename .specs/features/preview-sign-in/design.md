# Preview sign-in — Design

Security-sensitive, Medium. One new use case pair in **Identity**, one new table, one new route, a change to the login and
callback routes, one setting in `main/`, and a small handler in the site. No new service, secret or provider (ADR 006,
ADR 013). The Pages proxy does not change (spec D-10).

## The flow

```text
 preview (feat-….pages.dev)            staging API (SITE_ORIGIN)                 Battle.net
 1  GET /api/v1/auth/bnet/login?return=<preview origin>  ──proxy──▶
                                       parseReturnOrigin → ok
                                       store attempt(state_hash, verifier, return, binder_hash, +10 min)
    ◀── 302 Battle.net authorize (redirect_uri = staging callback) + Set-Cookie __Host-d2rmm_psi=<binder> (on the preview)
 2  browser ──────────────────────────────────────────────────────────────────▶ sign in
 3  ◀──────────────── 302 staging /api/v1/auth/bnet/callback?code&state
                                       take attempt by state_hash (once) → exchange(code, verifier)
                                       account found/created; code = 32 random bytes; store its hash +30 s
    ◀── 302 <return>/#preview-sign-in=<code>   (no-store, no session cookie)
 4  preview page: read fragment, history.replaceState, then
    POST /api/v1/auth/bnet/preview-exchange {code}  ──proxy──▶   (Origin: preview, Cookie: binder)
                                       take code by hash (delete…returning) → check origin, binder, expiry
    ◀── 200 MeResponse + Set-Cookie __Host-d2rmm_session (on the preview) + clear binder
```

Step 3 has no cookie to read (the browser's cookie is on the preview, the callback is on staging): the attempt's
state is the key, and the return address comes from the stored row, never from the request (spec threats table).

## Layers and files (`apps/api/src/modules/identity/`)

| Layer       | File                                                  | Change                                                                                                                                                                                                                                                                                                                                                                         |
| ----------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| domain      | `domain/preview-origin.ts`                            | `parseReturnOrigin(text, allowedDomain) → Result<ReturnOrigin, 'invalid'>`: a regex over the raw text, no URL parsing; `ReturnOrigin` is a branded string. Pure. (PSI-02)                                                                                                                                                                                                      |
| application | `application/preview-sign-in.ts`                      | `startPreviewSignIn`, `completePreviewCallback`, `exchangePreviewCode`: orchestrate the store, the hasher, `Clock`, `RandomSource`, `BattleNetOAuth`, the sign-in use case's account step and `Session.open`. Spans, no secret in attributes                                                                                                                                   |
| application | `application/ports.ts`                                | `PreviewSignInStore`: `insertAttempt`, `takeAttempt(stateHash, now)`, `attachCode(...)`, `takeCode(codeHash, now)`, `sweep(now)`; each `take` is one atomic statement that deletes (or updates) and returns the row                                                                                                                                                            |
| application | `application/sign-in-with-battle-net.ts`              | The account step (`accountForSignIn`) is exported as the shared part; the callback path calls it for both flows. No behaviour change on the normal path (PSI-08)                                                                                                                                                                                                               |
| adapters    | `adapters/postgres/postgres-preview-sign-in-store.ts` | Kysely over `identity.preview_sign_ins`; `takeCode` is `DELETE … WHERE code_hash=$1 RETURNING …` so two exchanges race to one winner                                                                                                                                                                                                                                           |
| adapters    | `adapters/http/routes.ts`                             | `login`: optional `return`; `callback`: preview attempt first, normal cookie check second; new `POST /v1/auth/bnet/preview-exchange`; the mode flag arrives in `BattleNetRouteDeps` (`previewSignIn: { domain, codeTtlSeconds } \| undefined`)                                                                                                                                 |
| shared      | `packages/contracts/src/http/platform.ts`             | `PreviewSignInExchangeRequest { code: string (max 128, no `.min(1)`on purpose: an empty code reaches the use case, which refuses it with the one`invalid-code` answer that @PSI-05 requires) }` and `BnetLoginQuery { return?: string (max 256) }`; the exchange answers `MeResponse`, `ErrorResponse` 400/404; the `return` query on login. `pnpm contracts:openapi` (PSI-12) |
| main        | `main/config.ts`, `main/local.ts`, `main/render.ts`   | `PREVIEW_SIGN_IN_DOMAIN` (a lowercase DNS name, no scheme) and `PREVIEW_SIGN_IN_CODE_TTL_SECONDS` (5–60, default 30). `loadConfig` throws when `D2RMM_ENV=production` and the domain is set (PSI-07). `render.ts` passes the setting; the module never reads `D2RMM_ENV`                                                                                                       |

`apps/web`: `shared/preview-sign-in.ts` (pure: `isPreviewOrigin(origin)`, `bnetLoginHref(origin)`, `takeSignInCode(location, history)`, `codeToExchange(origin, code)`; the exchange call is `previewExchange` in `shared/api-client.ts`) and a branch in `SignInPanel.tsx` that adds `return=<origin>` only on a preview host
(hostname is exactly one label under `d2rmatchmaking.pages.dev`; the apex and `staging` own origin are not previews to the
page). The handler runs in `main.tsx` before the app, the router and the telemetry bootstrap read `location` (PSI-09,
PSI-10). The preview domain is a constant of the site's code (`d2rmatchmaking.pages.dev`, one label below it, https): the production site is the bare domain and never matches, so it never sends `return` and drops a fragment unsent. The API still checks everything; the site is never trusted. (A build variable was the first idea; it would need the deploy workflow to set it, which is not this feature's to change.)

## Data (the new table, and why it is inevitable)

`identity.preview_sign_ins` (one migration, `0015_preview_sign_ins.ts` or the next free number):

| Column          | Type               | Notes                                                                   |
| --------------- | ------------------ | ----------------------------------------------------------------------- |
| `state_hash`    | text, PK           | SHA-256 of the state under the domain `preview-state`                   |
| `verifier`      | text               | the PKCE verifier; lives at most 10 minutes and is deleted with the row |
| `return_origin` | text               | the validated return address                                            |
| `binder_hash`   | text               | SHA-256 of the binder under the domain `preview-binder`                 |
| `code_hash`     | text, unique, null | set at the callback; SHA-256 of the code under `preview-code`           |
| `account_id`    | uuid, null         | set with `code_hash`                                                    |
| `expires_at`    | timestamptz        | attempt: now + 10 min; replaced by now + TTL when the code is attached  |

Why not what exists: the processes are stateless and a second instance is never assumed (rule 13, ADR 006), so an
in-memory map fails on a restart or a second instance and cannot give one-use; the `sessions` table is 7-day, has no
origin or binder, and a code stored there would be a live session; a signed state alone cannot make the code single-use
and needs a new secret (the maintainer's). One row serves the attempt and then the code: `attachCode` is an `UPDATE …
WHERE state_hash=$1 AND code_hash IS NULL AND expires_at > now RETURNING` (the state is used once), and `takeCode` is a
`DELETE`. `SecretDomain` gains the three domains so one hash never matches another's (the hasher's existing rule). No
plaintext code, state or binder is stored. The sweep (`DELETE … WHERE expires_at < now`) runs inside `startPreviewSignIn`,
so no job is added (rule 13: no background process). No `down` migration is needed beyond the repository's convention;
a committed migration is never edited.

## The cookie, the response and the log

- Binder cookie `__Host-d2rmm_psi`: 32 random bytes, `HttpOnly; Secure; SameSite=Lax; Path=/`, 10-minute `Max-Age`, set on
  the login's response through the proxy (so it belongs to the preview's address) and cleared by the exchange.
- The callback's 302 and the exchange's 200 carry `Cache-Control: no-store`; the proxy already adds it.
- The exchange route is **not** behind `requireSameOrigin` (that guard compares with `SITE_ORIGIN`); it has its own check:
  JSON content type, `Origin` present, and equal to the code's `return_origin` after the code is taken. It is not behind
  `requireSession`.
- No log redaction path is added: the app's request log lines carry no body and the URL cut at its query, so the code never
  reaches a line; the integration test `preview-sign-in.int.test.ts` reads the real log output and finds no `code` field,
  value, state or binder. The render root refuses to start with the mode set unless `D2RMM_ENV=staging` is named.

## Telemetry (rule 10)

| Span                        | Attributes (bounded)                                                                                                             |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `identity.bnet-login`       | existing `outcome` plus `mode` (`normal`, `preview`); `outcome` gains `invalid-return`                                           |
| `identity.bnet-callback`    | existing `outcome` plus `mode`; no state, code or return address                                                                 |
| `identity.preview-exchange` | `outcome`: `ok`, `unknown-code`, `expired`, `wrong-origin`, `wrong-binder`, `bad-request`, `not-configured`; journey ids on `ok` |

The site's browser telemetry is started after the fragment handler has removed the fragment (PSI-10); T5 reads
`packages/telemetry`'s browser bootstrap to confirm no URL attribute carries it.

## ADRs

No amendment: ADR 012 (same-site session through the proxy) is kept, since the session cookie is still set on the
address that proxies; ADR 030 (preview APIs) is out of scope here; ADR 028 gives the runner the PR and merge, and
`PREVIEW_SIGN_IN_DOMAIN` on the Render staging service is a setting the maintainer makes (rule 7). The decision to store
the attempt rather than sign the state is spec D-01 (to confirm); if the maintainer wants it recorded as an ADR, the
runner drafts one (Proposed) and does not accept it.

## What the proofs need

`@api` scenarios use the acceptance stack's fake Battle.net, `FakeClock` advances through the existing test control (the
stack already has a clock control for the ready check; T6 reuses it) and the API started with the mode on. A unit test
covers `loadConfig` (production + domain refuses to start) and a composition test over `render.ts` covers that the
production composition builds the routes with the mode off.
