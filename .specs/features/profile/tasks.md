# Profile — Tasks

Spec: `spec.md` · Scenarios: `acceptance.feature` · No `design.md` (Medium) · Branch: `feat/F3-profile` → `phase/F3`

Placement:

- The screen lives in `apps/web/src/features/profile/` (`ProfilePage.tsx`, one component per section, `profile.module.css`
  from tokens, pure functions in `profile-state.ts`, `language-choice.ts`). `CharacterList`, `PairingSteps` and
  `PresencePanel` keep their logic and tests; the profile composes them (spec D-07). `App.tsx` gets one pathname branch
  for `/profile` (spec D-01) and moves no other feature's panel.
- Strings: `apps/web/src/shared/locales/{en,pt-BR}.json` under `profile.*`. No literal text in a component (rule 9).
- The API and contract parts (Batch 2) live in `apps/api/src/modules/identity/` (use case `set-region`, route) and
  `packages/contracts/`; they start only after `room-list` (PR #225) is merged into `phase/F3`, because it owns
  `packages/contracts` and adds `identity.accounts.region` and `MeResponse.region`.
- Acceptance steps go in `tests/acceptance/steps/profile.steps.ts`; the feature file reaches `phase/F3` with its steps,
  in the feature PR (lessons).

Rules:

- Tokens and components of `@d2rmm/design-system` only (`node scripts/design/check-tokens.mjs`); a missing component is
  reported to the orchestrator, not drawn.
- `acceptance.feature` is never edited to make code pass. Old tests are migrated, not dropped (rule 3).
- No mutation in any gate (the nightly runs it). No game screenshot, no Blizzard asset.
- Prefix Node commands with `PATH=/opt/node26/bin:$PATH` in a cloud session. In a fresh worktree run
  `pnpm --filter @d2rmm/agent build` once before the first push (lessons).
- "Web gate" below means
  `pnpm --filter @d2rmm/web exec vitest run && pnpm --filter @d2rmm/web typecheck && pnpm --filter @d2rmm/web lint && node scripts/design/check-tokens.mjs`
  (ran once on 2026-11-29 on `phase/F3`: pass).
- "Acceptance gate" for a requirement is
  `pnpm --filter @d2rmm/acceptance test:acceptance -- --grep @PRF-nn --trace off` (needs `dockerd` and the Playwright
  symlink of `docs/engineering/cloud-sessions.md`). It cannot run before the steps exist, so its first run is a
  task's own gate below, and lesson 2 applies: after the last edit to a step file, run `bddgen` over the whole suite.

## Batch 1 — the screen, from `apps/web` only (does not wait for #225)

- [x] T1 — The profile's strings in English and pt-BR (`profile.*`: sections, character states, declare, agent
      states, revoke dialog, pairing note, language, hotkey, region labels, errors), `locales.test.ts` still green
      (same keys, none empty) and a test that no `profile.*` value is typed in capitals (PRF-13). Gate:
      `pnpm --filter @d2rmm/web exec vitest run src/shared/locales && pnpm --filter @d2rmm/web typecheck`
- [ ] T2 — Pure functions with their unit tests: `characterState(character)` (`ready` or `undeclared`, with the one
      translation key both the profile card and, later, the room list use; `entry-reason.ts` keeps its API),
      `agentSectionShown(agentView)` (none, offline, online with the game closed, online with the screen) and
      `language-choice.ts` (read and write the stored language inside try/catch; a browser that throws still returns the
      browser's language; the stored choice wins) (PRF-02, PRF-04, PRF-06, PRF-09). Gate:
      `pnpm --filter @d2rmm/web exec vitest run src/features/profile src/features/matchmaking/entry-reason.test.ts src/shared/language.test.ts`
- [ ] T3 — The page shell: `ProfilePage` with the four sections in order, the account section (name, "Signed in with
      Battle.net", Sign out), the pathname branch for `/profile` in `App.tsx` (a visitor gets the landing page), the
      header profile chip linking to it, and the Preferences list as label, help and control rows with the accept hotkey
      row (words only: set in the agent, default Ctrl+Shift+A; no field, no agent command) and no placeholder for the sightings switch. Component tests in both
      languages (PRF-01, PRF-10, PRF-12). Gate: Web gate
- [ ] T4 — The characters section: the existing `CharacterList` content on design-system parts, each card with its state
      (Ready to queue, or the declare reason in words), the declare form with "Save" off until both groups are chosen,
      a declared character read-only (no Edit), the empty text, keyboard-only use; the old `CharacterList` tests migrated one to
      one (PRF-02, PRF-03, PRF-04). Gate: Web gate
- [ ] T5 — The agent section: the states of T2, "Last seen", the read-only line, the pairing steps when none is paired,
      "Pair another PC" with the replace note, and the revoke control with its confirmation dialog (focus kept inside,
      Escape closes, focus returns); the old `PresencePanel` and `PairingSteps` tests migrated (PRF-06, PRF-07, PRF-08).
      Gate: Web gate
- [ ] T6 — The language control (a native select of English and Portuguese (Brazil)) wired to `i18n.changeLanguage` and
      to `language-choice.ts`, `i18n.ts` reading the stored choice first, and the one line saying the agent follows the
      Windows display language. Component tests: switches at once, survives a reload, survives a `localStorage` that
      throws (PRF-09). Gate: Web gate
- [ ] T7 — The profile's styles from tokens only (`profile.module.css`), the 390 px and 360 px layout with no sideways
      scroll, the contrast test over the page's token pairs, the keyboard order test, and the agent's "Settings" link
      pointing to `/profile` (`site_links.rs` table, its tests updated; `settings` and `terms` keep their own rows)
      (PRF-14, AGW-10). Gate: Web gate, then
      `cargo nextest run --manifest-path apps/agent/src-tauri/Cargo.toml -p d2rmm-agent --lib site_links`
      (ran once on 2026-11-29: 6 passed)

## Batch 2 — region, the room rule, and the acceptance steps (starts after #225 is merged into `phase/F3`)

Before T8: `git fetch origin && git merge origin/phase/F3` on `feat/F3-profile`, then run the Web gate and
`pnpm --filter @d2rmm/contracts test` once to see the baseline; a red baseline is reported, not fixed here.

- [ ] T8 — Contract: `SetRegionRequest` (`{ region }` from the existing `Region`), `PUT /v1/me/region` in the OpenAPI
      document (204, 400, 401, 403), `MeResponse.region` already exists from #225; `pnpm contracts:openapi` and the
      committed JSON (PRF-11, PRF-16). Gate: `pnpm --filter @d2rmm/contracts test && pnpm contracts:check`
- [ ] T9 — API: `setRegion` use case in the identity module (pure rule: only the three regions; stores
      `identity.accounts.region`; no clock, no I/O in the domain), the route with the session and origin guards of the
      declare route, a span with the region as its only attribute, and the unit tests, including every refusal (PRF-11,
      PRF-15). Gate:
      `pnpm --filter @d2rmm/api exec vitest run src/modules/identity && pnpm --filter @d2rmm/api typecheck && pnpm --filter @d2rmm/api lint && pnpm arch`
- [ ] T10 — API integration: the route against Testcontainers Postgres (set, read back through `GET /v1/me`, refused
      region, no session, other origin) and the route-list test of `openapi.int.test.ts` with the new route (lessons:
      a route change runs the whole API integration suite). Gate: `pnpm test:integration`
- [ ] T11 — Site: `setRegion` in the API client with its test, the region control in Preferences (a native select of
      Americas, Europe, Asia; the saved value read from `me`; a failed save says so and keeps the old value) (PRF-11).
      Gate: Web gate
- [ ] T12 — Site: the room list's reason for an undeclared character reads the profile's words (the shared key of T2),
      and a declaration made on the profile reaches the open list without a reload; the room-list tests stay green
      (PRF-05). Gate: Web gate
- [ ] T13 — Acceptance steps for the scenarios that need no #225 (`@PRF-01` to `@PRF-04`, `@PRF-06` to `@PRF-10`,
      `@PRF-14`) in `tests/acceptance/steps/profile.steps.ts`, reusing the characters, agents and identity steps; the
      two `@api` and `@web` scenarios of the region and the room rule are written in T14. Gate:
      `pnpm --filter @d2rmm/acceptance acceptance:gen && pnpm --filter @d2rmm/acceptance test:acceptance -- --grep "@PRF-0|@PRF-10|@PRF-14" --trace off`
- [ ] T14 — Acceptance steps for `@PRF-05` and `@PRF-11`, then the whole feature plus the neighbours it can break, and
      `bddgen` over the whole suite after the last edit to a step file. Gate:
      `pnpm --filter @d2rmm/acceptance acceptance:gen && pnpm --filter @d2rmm/acceptance test:acceptance -- --grep "@PRF-|@CHR-1|@AWS-10|@RLS-" --trace off`

## Done when

Every box is ticked, `pnpm check` is green in the worktree, `node scripts/acceptance-check.mjs profile` and
`pnpm specs:check` pass, the feature branch is pushed, and the PR (opened by the runner) carries the decisions marked ★
in `spec.md` for the maintainer.
