# Preview sign-in — Tasks

Spec: `spec.md` · Design: `design.md` · Scenarios: `acceptance.feature` · Branch: `feat/F3-preview-sign-in` → `phase/F3`

Placement:

- API: `apps/api/src/modules/identity/` (domain `preview-origin.ts`; application `preview-sign-in.ts`; adapters
  `postgres/postgres-preview-sign-in-store.ts` and `http/routes.ts`), one migration in `apps/api/migrations/` (next free
  number, `0015` today), settings in `apps/api/src/main/config.ts`, `local.ts`, `render.ts` (only `main/` reads the
  environment, rule 13). Contracts in `packages/contracts/src/http/auth.ts`.
- Site: `apps/web/src/features/identity/preview-sign-in.ts` (pure) and `SignInPanel.tsx`; the fragment handler runs from
  `apps/web/src/main.tsx` before the app and the telemetry start. Strings under `identity.*` in
  `apps/web/src/shared/locales/{en,pt-BR}.json` (none new expected: the failure message exists).
- Acceptance steps: `tests/acceptance/steps/preview-sign-in.steps.ts`; the feature file reaches `phase/F3` with its steps
  in the feature PR (lessons).

Rules:

- Tests derive from `spec.md` and `acceptance.feature`; neither is edited to make code pass (rule 3). Every `identity-bnet`
  test stays green, migrated never dropped.
- No secret read or printed, no `.env*`, no real Battle.net call. The code, the state, the binder and the verifier are never
  logged, put in a span attribute or an error.
- A committed migration is never edited; this feature adds one. No mutation in any gate (nightly only, rule 12).
- Prefix Node commands with `PATH=/opt/node26/bin:$PATH` in a cloud session. In a fresh worktree run
  `pnpm --filter @d2rmm/agent build` once before the first push (lessons).
- "API gate" below means
  `pnpm --filter @d2rmm/api exec vitest run src/modules/identity src/main/config && pnpm --filter @d2rmm/api typecheck && pnpm --filter @d2rmm/api lint && pnpm arch`
  (ran once on 2026-11-29 on `phase/F3`: pass).
- "Web gate" means
  `pnpm --filter @d2rmm/web exec vitest run && pnpm --filter @d2rmm/web typecheck && pnpm --filter @d2rmm/web lint && node scripts/design/check-tokens.mjs`
  (ran once on 2026-11-29 on `phase/F3`: pass).
- "Integration gate" for a file is
  `pnpm --filter @d2rmm/api exec vitest run -c vitest.integration.config.ts <file>` (needs `dockerd` running and an empty
  `DOCKER_CONFIG`, see `docs/engineering/cloud-sessions.md`; ran once on `src/main/__tests__/identity-routes.int.test.ts`
  on 2026-11-29: 34 passed).
- "Acceptance gate" for a requirement is
  `cd tests/acceptance && pnpm exec bddgen && pnpm exec playwright test --grep "@PSI-nn" --trace off` (the form with
  `pnpm --filter … test:acceptance -- --grep …` ignored the filter on 2026-11-29 and ran the whole suite). It cannot run before the steps exist,
  so its first run is a task's own gate below; after the last edit to a step file run `bddgen` over the whole suite
  (lesson 2).
- Spec checks: `node scripts/acceptance-check.mjs preview-sign-in` and `pnpm specs:check` (ran on this batch: pass).

## Batch 1 — the API and the contract

- [x] T1 — Domain `parseReturnOrigin` and its table test (PSI-02): every row of the `@PSI-02` outline plus a trailing
      newline, a tab, a unicode look-alike label, a 64-character label, a leading and a trailing hyphen, an empty text,
      a label under another domain with the allowed domain as a suffix, and the mode's own domain given with a scheme.
      Gate: `pnpm --filter @d2rmm/api exec vitest run src/modules/identity/domain/preview-origin.test.ts && pnpm --filter @d2rmm/api typecheck`
- [x] T2 — Settings in `main/` (PSI-06, PSI-07): `PREVIEW_SIGN_IN_DOMAIN` (valid lowercase DNS name or unset),
      `PREVIEW_SIGN_IN_CODE_TTL_SECONDS` (whole number 5–60, default 30), `loadConfig` refuses `D2RMM_ENV=production`
      with the domain set; tests for each refusal and the defaults; `render.ts` composition test that production builds
      the routes with the mode off. Gate: `pnpm --filter @d2rmm/api exec vitest run src/main/config && pnpm --filter @d2rmm/api typecheck`
- [x] T3 — Contract and migration (PSI-12, D-04): `PreviewSignInExchangeRequest`, the `return` query on login, the exchange
      route's answers in `packages/contracts`; migration `identity.preview_sign_ins`; Kysely schema type; regenerate
      `openapi.json` and commit. Gate: `pnpm contracts:check && pnpm --filter @d2rmm/api typecheck`
- [x] T4 — Port, store adapter and use cases (PSI-01, PSI-03 to PSI-06): `PreviewSignInStore`, the Postgres adapter
      (`takeAttempt`, `attachCode`, `takeCode` each one atomic statement, `sweep`), `startPreviewSignIn`,
      `completePreviewCallback`, `exchangePreviewCode` with `FakeClock`, a fake store and spans without secrets; the shared
      account step; integration test: two concurrent exchanges of one code, one winner; an expired row is gone after a
      new attempt. Gate: the API gate, then
      `pnpm --filter @d2rmm/api exec vitest run -c vitest.integration.config.ts src/modules/identity/adapters/postgres/postgres-preview-sign-in-store.int.test.ts`
- [x] T5 — Routes and logging (PSI-01, PSI-03, PSI-04, PSI-05, PSI-07, PSI-08, PSI-10, PSI-11): `login` with `return`,
      `callback` with the preview attempt first and the normal check second, `POST /v1/auth/bnet/preview-exchange` with
      its own origin and binder checks and one answer for every refusal, the binder cookie, `no-store`, the span
      attributes, the `code` log redaction path; route tests over every row of the scenarios, including the mode off
      (404) and the normal flow untouched (every `identity-bnet` route test as it is). Gate: the API gate, then
      `pnpm --filter @d2rmm/api exec vitest run -c vitest.integration.config.ts src/main/__tests__/identity-routes.int.test.ts`
- [x] T6 — Acceptance steps for the `@api` scenarios (PSI-01 to PSI-08): the stack starts the API with the mode on for
      `d2rmatchmaking.pages.dev`, steps send the preview `Origin` and carry the binder cookie by hand, the clock advance
      reuses the existing test control. Gate:
      `cd tests/acceptance && pnpm exec bddgen && pnpm exec playwright test --grep "@PSI-0[1-8] .*@api" --trace off` (first run: 35 passed; every
      `@api` scenario of the feature green, none skipped)
- [x] T7 — Review hand-off for Batch 1: run the API gate, `pnpm contracts:check`, `pnpm specs:check`, push the branch and
      report to the orchestrator the counts, the migration number taken and anything the maintainer should confirm.
      Gate: `pnpm --filter @d2rmm/api exec vitest run && pnpm contracts:check && pnpm specs:check`

## Batch 2 — the site (after Batch 1 is accepted)

- [x] T8 — `preview-sign-in.ts` (pure) and tests (PSI-09, PSI-10): `isPreviewHost`, `takeFragmentCode` (removes the fragment
      from the address and the history, returns the code or none, drops a malformed one), the exchange call (one request,
      credentials included), and an order-of-effects test (the fragment is gone before the first request); the sign-in
      link carries `return` only on a preview host and never on the apex or the site's own origin. Gate: the Web gate
- [x] T9 — Wire it: `SignInPanel.tsx`, `main.tsx` before the app and the telemetry start, the failure message on a refused
      exchange, `VITE_PREVIEW_DOMAIN` empty on the production build (a build-config test), a check that the browser
      telemetry records no fragment. Gate: the Web gate
- [ ] T10 — Acceptance steps for the `@web` scenarios (PSI-04, PSI-05, PSI-08, PSI-09): a preview host reached through the
      browser's host mapping; if that is not possible in the stack, stop and report with the reason (never skip a
      scenario). Gate: `pnpm --filter @d2rmm/acceptance test:acceptance -- --grep @PSI --trace off`
- [ ] T11 — Delivery docs: `docs/engineering/delivery.md` § 3 and `docs/engineering/remote-config.md` untouched; add the
      two variables and the preview flow to § 3 and the staging-service note for the maintainer (the setting is the
      maintainer's, rule 7). Gate: `pnpm check`

Out of the batches: asking the security reviewer is the runner's, once on the feature PR (ADR 029).
