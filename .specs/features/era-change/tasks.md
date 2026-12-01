# Era change — Tasks

Spec: `spec.md` · Scenarios: `acceptance.feature` (written with its steps in T9) · Branch: `feat/F3-era-change` → `phase/F3`

Rules: contracts first, one feature at a time in `packages/contracts` (T5 starts only when the orchestrator says it is this
feature's turn); domain without I/O, `Clock` and `IdGenerator` injected; i18n in English and pt-BR with key parity; a span on the
new route and a browser span on the site's change (rule 10); no `.feature` of another feature edited (PRF-03 and its scenario 2 are
the orchestrator's call, ★6); `acceptance.feature` and the scenarios not edited to pass; no test weakened; no mutation in any gate
(rule 12, ADR 029). Prefix Node commands with `PATH=/opt/node26/bin:$PATH`. One Conventional Commit per task, scope =
`identity`, `api`, `contracts` or `web`, each gate run once.

## Batch 1 — no contract (starts when the orchestrator says so)

- [x] T1 — Domain `changeEra(character, era)` in `identity/domain/character`: only a declared character changes, the ladder is kept,
      the same era is a no-op, returns a `Result`; unit tests on every era pair, the undeclared case and the ladder untouched — gate:
      `PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/api exec vitest run src/modules/identity/domain`
- [x] T2 — Application `createChangeEra` (span `identity.change-era`), ports `CharacterRepository.setEra` and `CharacterUse`
      (`inUse(accountId, characterId)`), in-memory repository and fake use; unit tests for ERC-01, 03, 04 (each of the three uses),
      05, 06 (not the player's) and the span's attributes — gate:
      `PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/api exec vitest run src/modules/identity/application`
- [x] T3 — Postgres `setEra` (updates only the era of a declared row owned by the account) with an integration test on the migrated
      schema, no migration needed — gate: `PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/api exec vitest run -c vitest.integration.config.ts identity`
- [x] T4 — `main/` wiring of `CharacterUse` from Matchmaking's queue ticket and ready check and Lobby Room's open-room seat (a small
      public query in each module if one is missing, no internals read); `pnpm arch` and the module tests — gate:
      `PATH=/opt/node26/bin:$PATH pnpm arch && PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/api exec vitest run src/modules`

## Batch 2 — contracts (only when told it is this feature's turn)

- [x] T5 — `packages/contracts`: `ChangeEraRequest { era }`, the route's refusal codes, `pnpm contracts:openapi` and the committed
      JSON; Rust types unchanged — gate: `PATH=/opt/node26/bin:$PATH pnpm contracts:check`

## Batch 3 — route, site, scenarios

- [x] T6 — Route `PUT /v1/me/characters/{id}/era` (session and same-origin guards, 204/400/401/403/404/409) and `PATCH` answering 409
      `already-declared` for a declared character; route integration tests for each code — gate:
      `PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/api exec vitest run -c vitest.integration.config.ts characters`
- [x] T7 — Web: the "Change" control on the declared era, the three radios, Save off until different, Cancel, the refusal wording per
      code, the browser span `site.change-era`; i18n en and pt-BR with key parity; component tests including keyboard use — gate:
      `PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/web exec vitest run src/features/profile && PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/web lint`
- [x] T8 — Web wiring in `app/` and the profile screen's refresh after a change; tests on the screen — gate:
      `PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/web exec vitest run src/features src/app && PATH=/opt/node26/bin:$PATH pnpm --filter @d2rmm/web typecheck`
- [x] T9 — Steps for every scenario, the draft moved onto `acceptance.feature` (stage selectively), the Requirement Traceability table
      final; `pnpm acceptance:check` and the `@ERC-` scenarios — gate:
      `DOCKER_CONFIG=/tmp/dockercfg PATH=/opt/node26/bin:$PATH pnpm exec turbo run test:acceptance -- --grep "@ERC-" --trace off`

- [ ] T10 — (maintainer-approved) PRF-03 only holds for the ladder: its requirement text in `.specs/features/profile/spec.md` and its
      scenario 2 ("A declared character keeps its declaration and offers no way to change it", whose step "offers no control to
      change ladder or era" now fails because the card has a Change button) change to the ladder alone. Depends on the
      orchestrator's confirmation from the maintainer; until it arrives the PR is opened with this task open and that scenario red
      (spec ★6) — gate: `DOCKER_CONFIG=/tmp/dockercfg PATH=/opt/node26/bin:$PATH pnpm exec turbo run test:acceptance -- --grep "@PRF-03" --trace off`

## Checks

| Criterion | Proof                                         |
| --------- | --------------------------------------------- |
| ERC-01…06 | T1, T2, T3, T6 and the `@ERC-01…06` scenarios |
| ERC-07    | T7, T8 and the `@ERC-07` scenarios            |
| ERC-08    | T2 (no ratings port)                          |
| ERC-09    | T7 key parity and the `@ERC-09` scenario      |
| ERC-10    | T2 and T7 span tests                          |
| ERC-11    | T5                                            |
