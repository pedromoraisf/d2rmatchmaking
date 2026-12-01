# Preview writes — Tasks

Spec: `spec.md` · Scenarios: `acceptance.feature` · No `design.md` (Small) · Branch: `feat/F3-preview-writes` → `phase/F3`

Placement:

- The two guards and `requireSession` are in `apps/api/src/platform/http/guards.ts`; they take the rule as a function in
  `GuardDeps` (`allowsOrigin`). `main/app.ts` builds it from `config.previewSignIn?.domain` and `parseReturnOrigin`, which
  `modules/identity/index.ts` exports. Nothing in `platform/` imports a module's internals (rule 1).
- The reason attribute `d2r.guard.reason` is added to `packages/telemetry/src/attributes.ts` (and wherever that list is
  mirrored: its parity test says where).
- Acceptance steps in `tests/acceptance/steps/preview-writes.steps.ts`; the declaration steps of `characters.steps.ts` keep
  their phrases (a new phrase is added, none is edited).

Rules:

- Tests derive from `spec.md` and `acceptance.feature`; neither is edited to make code pass (rule 3). Every guard test and
  the IDB-10 and CHR-16 scenarios stay green.
- A reason is a code from the closed set of PVW-06: never a header value, an origin, a token, a cookie or an account id.
- Prefix Node commands with `PATH=/opt/node26/bin:$PATH` in a cloud session; `dockerd` running and an empty `DOCKER_CONFIG`
  for integration and acceptance (`docs/engineering/cloud-sessions.md`).
- "API gate" means
  `pnpm --filter @d2rmm/api exec vitest run src/platform/http src/main src/modules/identity && pnpm --filter @d2rmm/api typecheck && pnpm --filter @d2rmm/api lint && pnpm arch`
  (ran once on 2026-12-01 on `phase/F3`: pass).
- "Integration gate" for a file is
  `pnpm --filter @d2rmm/api exec vitest run -c vitest.integration.config.ts <file>` (ran once on
  `src/main/__tests__/identity-routes.int.test.ts`: 34 passed).
- "Acceptance gate" is
  `cd tests/acceptance && pnpm exec bddgen && pnpm exec playwright test --grep "@PVW-0" --trace off` (the form
  `pnpm --filter … test:acceptance -- --grep …` ignores the filter). Read the exit status of `bddgen` over the whole suite
  after the last edit to a step file (a step's first argument is `({ world }, …)`, never `_fixtures`).
- Contracts: `pnpm contracts:check` (ran once: pass); no route changes, so no regeneration is expected.

## Batch 1 — the guards, the reasons and the proofs

- [x] T1 — The rule as a function (PVW-04, PVW-07): `modules/identity/index.ts` exports `parseReturnOrigin`; `GuardDeps` gets
      `allowsOrigin: (origin: string) => boolean`; `main/app.ts` builds it (false when the mode is off); `Guards` and
      `createGuards` tests build the guards with and without it. Gate: the API gate
- [x] T2 — `requireSameOrigin` and `requireAgentOrSite` accept `SITE_ORIGIN` or `allowsOrigin(origin)` (PVW-01 to PVW-03):
      unit table over the accepted origins and every refused row of the `@PVW-03` outline plus an empty and an absent `Origin`,
      with the mode on and off; the bearer path of the relay is untouched. Gate:
      `pnpm --filter @d2rmm/api exec vitest run src/platform/http/guards.test.ts && pnpm --filter @d2rmm/api typecheck`
- [x] T3 — The reasons (PVW-06): `d2r.guard.reason` in the telemetry package's attribute list; each refusal of the three guards
      logs one `info` line with the code and sets the attribute; tests with an in-memory span exporter and a log sink for every
      code, and one asserting that no header value, origin, token or cookie is in the line or the span. Gate:
      `pnpm --filter @d2rmm/api exec vitest run src/platform/http && pnpm --filter @d2rmm/telemetry exec vitest run`
- [ ] T4 — The relay and the app through the real guards (PVW-02, PVW-05): the relay route test accepts a preview's origin with
      the mode on and refuses it with the mode off; an integration test over `buildApp` with `previewSignIn` set declares a
      character from a preview's origin (204), refuses the apex (403), a body that is not JSON (403) and no session (401), and
      with the mode off refuses the preview's origin (403). Gate: the API gate, then
      `pnpm --filter @d2rmm/api exec vitest run -c vitest.integration.config.ts src/main/__tests__/preview-writes.int.test.ts`
- [ ] T5 — Acceptance steps (PVW-01 to PVW-05): the new phrases of `acceptance.feature` (declaring "from" an origin, a batch of
      spans from an origin, "the relay accepts / refuses", the Battle.net player of the mode-off API), reusing the
      `preview-sign-in` steps and the stack's `previewOff()`. Gate: the acceptance gate (first run), then
      `cd tests/acceptance && pnpm exec bddgen` over the whole suite, exit 0
- [ ] T6 — Hand-off: `pnpm contracts:check`, `pnpm specs:check`, `pnpm lint`, `pnpm typecheck`, the integration suite of the API,
      `@PVW-0` and `@IDB-1`/`@CHR-16`, a merge of `origin/phase/F3`, the push, and a report to the orchestrator with the shas and
      the pull request text the brief asks for (who can publish a preview, spec Risks). Gate:
      `pnpm --filter @d2rmm/api exec vitest run && pnpm contracts:check && pnpm specs:check`
