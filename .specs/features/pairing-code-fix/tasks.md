# Pairing code fix — Tasks

Spec: `spec.md` · Scenarios: `acceptance.feature`. Branch `feat/F3-pairing-code-fix` from `origin/phase/F3`. Prefix
every Node command with `PATH=/opt/node26/bin:$PATH` when `node -v` is not 26. No gate runs mutation (ADR 029).
Acceptance scenarios run with `cd tests/acceptance && pnpm exec bddgen && pnpm exec playwright test --grep "<tag>" --trace off`.

Rules for every task: existing tests and scenarios are never edited to pass (D3 changes a step definition to type what
the window shows, which makes AWS-06 stricter); no new user-facing string; `openapi.json` must not change (D1); no
screenshot committed. Conventional Commits `fix(<scope>): …`.

## Batch 1 — Contracts, API and site (PCF-01, PCF-02, PCF-05)

- [x] T1 — `packages/contracts/src/pairing-code.ts`: `normalizePairingCode(raw: string): string | null` (drops every
      non-digit, returns the six digits or `null`) and `formatPairingCode(code: string): string` (`"123456"` →
      `"123 456"`), exported from the package index, with a colocated `pairing-code.test.ts` (space, hyphen, leading and
      trailing spaces, tab, five and seven digits, empty, letters, a leading zero kept) — gate:
      `pnpm --filter @d2rmm/contracts exec vitest run src/pairing-code.test.ts && pnpm contracts:openapi && git diff --exit-code -- '*.json'`
- [x] T2 — `POST /v1/agents/pair` (`apps/api/src/modules/agents/adapters/http/routes.ts`): normalise the body's code
      with `normalizePairingCode` before the use case; `null` answers 400 `invalid-code` without calling it (the
      account's rate limit still counts the submission: call the use case with the raw text when normalisation fails,
      or record it the same way — keep PCF-05's 10 per 5 minutes observable in the existing tests). Add a route test
      for "123 456" → 200 and "12345" → 400 next to the existing agents route tests — gate:
      `pnpm --filter @d2rmm/api exec vitest run src/modules/agents && pnpm --filter @d2rmm/api typecheck && pnpm arch`
- [x] T3 — Site (`apps/web/src/features/agents/PairingSteps.tsx`): send `normalizePairingCode(code) ?? code` (an
      unusable text still reaches the API, which answers `invalid-code` as today); extend `PairingSteps.test.tsx` with
      "123 456" sent as "123456" — gate:
      `pnpm --filter @d2rmm/web exec vitest run src/features/agents && pnpm --filter @d2rmm/web typecheck && pnpm --filter @d2rmm/web lint`

## Batch 2 — Agent window (PCF-03, PCF-04)

- [x] T4 — `apps/agent`: add `@d2rmm/contracts` as a dependency; `PairView.tsx` shows `formatPairingCode(code)` instead
      of its own slice; the window's existing tests stay green unedited — gate:
      `pnpm --filter @d2rmm/agent exec vitest run src/window && pnpm --filter @d2rmm/agent typecheck && pnpm arch`
- [x] T5 — Tauri command `get_agent_state` in `apps/agent/src-tauri/src/app.rs`: answers the last `AgentView` the core
      published, through `view_for_window`, or `null` before the first; registered with the other commands and allowed
      in the window's capability. `App.tsx` invokes it once on mount and keeps listening to `agent-state` (an event
      that arrives first wins; the answer never overwrites a newer event). Rust unit test for the stored view; a
      vitest for the mount (mocked `invoke`/`listen`: the code shows without any event) — gate:
      `cd apps/agent/src-tauri && cargo nextest run -p d2rmm-agent && cargo clippy --all-targets -- -D warnings && cd ../../.. && pnpm --filter @d2rmm/agent exec vitest run src/app`

## Batch 3 — Proof

- [x] T6 — Step definitions: in `tests/acceptance/steps/agents.steps.ts` the step "types that code on the site" types
      `formatPairingCode(code)` (D3); new `tests/acceptance/steps/pairing-code-fix.steps.ts` for "as the agent window
      shows it", "submits that code to the API written …" (the three forms of the outline) and "with its last digit
      removed" — gate:
      `cd tests/acceptance && pnpm exec bddgen && pnpm exec playwright test --grep "@PCF|@AWS-06|@AWS-07|@AWS-08|@AWS-09" --trace off && cd ../.. && pnpm acceptance:check`.
      Done: the steps are in `pairing-code-fix.steps.ts` and `agents.steps.ts` (#268); every `@PCF` and `@AWS-06…09` scenario
      passed in the `integration` job of `phase/F3` at 7425643c (job 147974718682, 764 passed), checked 2026-12-10.
- [x] T7 — Full local check — gate: `pnpm check`
