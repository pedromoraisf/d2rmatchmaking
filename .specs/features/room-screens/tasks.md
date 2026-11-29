# Room screens — Tasks

Spec: `spec.md` · Scenarios: `acceptance.feature` · Branch: `feat/F3-room-screens` → `phase/F3`

Rules:

- One PR for the feature into `phase/F3`. `acceptance.feature` reaches the phase branch only inside that PR, with its
  steps (lessons: `missingSteps: 'fail-on-gen'`), so the steps (T17, T18) and the feature file travel together; the
  orchestrator opens and merges it.
- **Contract wait (AD-035).** `packages/contracts` is held by `room-list` (PR #225). T8 and T14 (RSC-27) start only
  after the orchestrator says that PR is merged; every other task works without them: the screens read a web-local
  `RoomShown` whose `nextGameName`, `openedAt` and per-run `openedAt` are optional until T14 maps them from the view.
- A screen never styles around the system: a missing piece goes into `packages/design-system` with its stories in the same
  PR (T1, T2). No raw colour or font name, no canvas inline style, no Blizzard asset, no game screenshot (`check-images`).
- No mutation in a gate (ADR 029). No sensor, baseline, scenario or test is weakened (rules 3 and 4); the legacy list
  of `scripts/design/token-legacy.json` is not touched (`room.css` is not on it and is deleted in T11).
- The pure functions of T3 are unit-tested at every boundary (rule 12); a rule only the assembled screen can observe is
  extracted before it is tested.
- Prefix Node commands with `PATH=/opt/node26/bin:$PATH` in the cloud. Acceptance (Docker, Playwright) and the visual
  job run in CI; the worker runs the component, story and unit gates here. **Visual baselines never come from this
  container** (`docs/engineering/design-system.md`): T1 and T2 add stories, and their baselines are taken from the PR's
  `visual-actual` artifact after the orchestrator opens it.
- Gates are the forms run once on 2026-11-29 in the cloud session (design-system tests, web vitest by path, web
  typecheck, `pnpm arch`, both `scripts/design` checks, `acceptance-check`); a command that does not run as written is
  fixed in this file in the same commit. `WEB` = `pnpm --filter @d2rmm/web`, `DS` = `pnpm --filter @d2rmm/design-system`.

## Batch 1 — system parts, pure logic, the room screen and its endings (no contract)

- [x] T1 — Stage stepper component in the design system (RSC-02, RSC-21, RSC-23): `src/stepper/` with `Stepper`
      (an ordered list; each step `reached`, `current` or `upcoming`, told by a mark and a word as well as colour;
      `aria-current="step"` on the current one), its CSS module on tokens, `contrast.ts`, Testing Library test, stories
      (`Default`, `Focus`, `LongText`, `PtBr`, the rest declared `not-applicable` with a reason), an export line in
      `src/index.ts`. The text arrives as props. Gate: `DS test && DS typecheck && node scripts/design/check-stories.mjs && node scripts/design/check-tokens.mjs`
- [x] T2 — Party tile component (RSC-05, RSC-06, RSC-21, RSC-23, RSC-25): `src/party-tile/` with `PartyTile` (two-letter
      class code, class, level, optional host and you tags, presence `waiting`, `in-game` or `elsewhere` shown by
      a `StatusDot` and a word, a "not shown" variant for an unknown character), the same set of files as T1, stories
      for each presence, `LongText` and `PtBr`, a list item with no grid of its own (the screens' CSS lays the tiles out and wraps them to one column at the phone breakpoint; a grid component would need its own stories).
      Gate: `DS test && DS typecheck && node scripts/design/check-stories.mjs && node scripts/design/check-tokens.mjs`
- [x] T3 — Pure functions (RSC-07, RSC-09, RSC-10, RSC-15, RSC-18, RSC-19) in
      `apps/web/src/features/lobby-room/room-logic.ts`, unit tests first, every boundary: `screenOf(stage, run)` (room,
      in game, or the ended state), `secondsLeft(expiresAt, serverNow, elapsedSinceRead)` (never negative, null outside
      `formed` and `awaiting_host`), `runClock(openedAt, serverNow, elapsed)` and `runDuration(run, next)` as minutes
      and seconds (0:00, 59 s, 60 s, over an hour), `hostChanged(previous, current)` (the host member differs; a first
      view reports nothing), `endingOf(previous, current, pressedLeave)` (`left` or `removed`). Gate:
      `WEB exec vitest run src/features/lobby-room/room-logic.test.ts`
- [x] T4 — Translation keys (RSC-24): every string of both screens and the four endings in `en.json` and `pt-BR.json`
      under `room.*` (headlines by role and stage, steps by role, presence, the agent's line, next run card, history,
      expired, closed, left and removed, host changed, "Back to open rooms", dialog texts, live-region messages), with
      plural and `{{ }}` interpolation for the run, the name, the class and the level; no capitals typed. The existing
      parity test stays green and a test lists the new keys in both files. Gate:
      `WEB exec vitest run src/shared/locales/locales.test.ts src/shared/labels.test.ts && node scripts/design/check-tokens.mjs`
- [x] T5 — The room screen (RSC-01…RSC-08, RSC-21, RSC-22): `RoomScreen.tsx` and `RoomScreen.module.css` in
      `lobby-room/`, from the design system (`Panel`, `Button`, `Tag`, `Dialog`, the new `Stepper` and `PartyTile`):
      headline by role and stage, activity and difficulty, the stepper, the game name card with "No password" and the
      copy fallback of F1, the role's three steps, the countdown from T3, the party with its count, Leave room and Close
      room with the confirmation dialog, the F1 traced action names, the alert on a refused action. Component tests for
      host and member, every stage, keyboard order, the dialog's focus return, a refused clipboard, a refused action.
      Gate: `WEB exec vitest run src/features/lobby-room/RoomScreen.test.tsx && WEB typecheck && WEB exec eslint --max-warnings 0 src/features/lobby-room`
- [x] T6 — The ended states (RSC-16, RSC-17, RSC-18, RSC-20, RSC-21): `EndedRoom.tsx` with the expired, closed, left and
      removed cards (the sentence, the run history, one primary "Back to open rooms" that goes to the room list's route,
      and the put-away button of F1 through `dismissed-rooms.ts`, unchanged). Tests per state, the dismissal surviving a
      remount, an open room never dismissable (it is never shown here). The "newer open room over a dismissed old one" test belongs to the container (T10). The one button "Back to open rooms" is also the put-away button (RSC-16…RSC-20): `/` is the same page, so it dismisses and the list shows. Gate:
      `WEB exec vitest run src/features/lobby-room/EndedRoom.test.tsx src/features/lobby-room/dismissed-rooms.test.ts && WEB typecheck`
- [x] T7 — Live region, focus and host change (RSC-19, RSC-22): a small hook `useRoomAnnouncements(previous, current)`
      that returns the one polite message for a stage, presence, run or host change (once each, none on the first
      view) and moves the focus to the screen's heading when the screen changes (T3's `screenOf`); the new-host message
      names a class and level only. Hook tests with fake timers; no wall-clock limit. Gate:
      `WEB exec vitest run src/features/lobby-room/use-room-announcements.test.tsx (it holds the focus hook, `use-screen-focus.ts`, too) && WEB typecheck`

## Batch 2 — the in-game screen, the contract wait, wiring and deleting the old panel

- [x] T8 — **Waits for `room-list` (PR #225) to merge; the orchestrator says when. Design: `design.md`** (the run and room times are already stored; only the reservation needs the migration `0013_lobby_next_game_number.ts` (0012 is `room_listing`)). Contract and API (RSC-27, rule 2):
      `RoomView` gains `nextGameName` (`GameName`, nullable), `openedAt` and `runs[].openedAt` (`IsoDateTime`); the
      room reserves the next name when a run opens and uses that name when the host starts the run (a reserved name is
      cleared at `closed` and `expired`); the room snapshot, repository and migration carry them (a new migration, never
      an edit of a committed one); `pnpm contracts:openapi` regenerated and committed. Domain unit tests first (the name
      reserved at run N is the name of run N+1; none after closing), a contract test, an integration test. Gate:
      `pnpm --filter @d2rmm/contracts test && pnpm contracts:check && pnpm --filter @d2rmm/api exec vitest run src/modules/lobby-room && pnpm arch`
- [x] T9 — The in-game screen (RSC-09…RSC-15): `InGameScreen.tsx` and its CSS module, from the same components: run number
      and clock (T3), the current game name card, the agent's line without a time, the party and its footer line, the next
      run card (name from the optional field, button disabled while there is none, a member's line "the host starts it"),
      the run history with durations and "now", the room's age when known, the status message of T7 when a run opens.
      Tests for host and member, a missing next name, the fresh-run state, the history. Gate:
      `WEB exec vitest run src/features/lobby-room/InGameScreen.test.tsx && WEB typecheck && WEB exec eslint --max-warnings 0 src/features/lobby-room`
- [x] T10 — The container (RSC-01, RSC-09, RSC-14, RSC-18, RSC-19, RSC-20): `RoomView.tsx` (the successor of `RoomPanel`'s
      container half) holds the previous room view, picks the screen with `screenOf`, detects the host change and the
      left or removed ending with T3 and passes the announcements of T7; `RoomShown` keeps its shape, so `App.tsx`'s
      mapping changes only where T14 adds fields. Tests: each transition (formed → active → run 2, host leaves, viewer
      leaves, server removes, expiry, close). Gate:
      `WEB exec vitest run src/features/lobby-room && WEB typecheck`
- [x] T11 — Replace and delete (RSC-21): `App.tsx` renders the new container, `RoomPanel.tsx`, its test and
      `room.css` are removed (their assertions move to T5, T6, T9 and T10 first, never deleted outright), the `room.*`
      keys no screen reads are removed in both languages, and `STEPPER_STAGES` and `isCurrentStep` move to
      `room-logic.ts`. Gate: `WEB exec vitest run && WEB typecheck && pnpm lint && pnpm arch`
- [x] T12 — Keyboard and contrast (RSC-22, RSC-23): a component test that renders both screens and walks Tab through them
      in the order of RSC-22, and the contrast manifests of the two new components (the design-system test fails a colour
      token the CSS uses and the manifest does not cover). The 390 px proof is the `@RSC-25` scenario (T17) and the
      stories' snapshots at 390 px, as in `design-system` (no `apps/web/e2e` exists). Gate:
      `DS test && WEB exec vitest run src/features/lobby-room`
- [x] T13 — Telemetry check (rule 10): the actions that exist keep their spans (`web.action.next-run`,
      `close-room`, `leave-room`), the copy action and the screen change add no span and no request; a test pins
      the names and that opening the screens makes no fetch beyond the stream. Gate:
      `WEB exec vitest run src/shared/telemetry.test.ts src/features/lobby-room`
- [x] T14 — **Waits for T8.** Map the contract's new fields into `RoomShown` in `App.tsx` (`nextGameName`, `openedAt`,
      `runs[].openedAt`), drop the optional markers in `RoomShown`, and make the next run card and the clock read them.
      Gate: `WEB exec vitest run && WEB typecheck && pnpm --filter @d2rmm/contracts test`

## Batch 3 — acceptance, the decisions file and the whole-feature gate

- [x] T21 — **Adapt the existing acceptance steps to the new markup and copy** (found in T11: the old panel is gone). These
      steps read the F1 panel and must keep proving the same behaviour on the new screens, with no scenario edited:
      `lobby-room.steps.ts` (`ol.stepper li[aria-current]`), `lobby-rooms.steps.ts` (the `Members` list and "Confirmed by the
      agent", the "Your room" heading, "Next run", the steps text and `Game name copied.`), `journeys-j2.steps.ts`
      (`Members`, "Next run"), `agent-room-lifecycle.steps.ts` ("Dismiss" and "Your room"), and any other step the grep of
      `tests/acceptance` finds. Mapping: stepper `ol[aria-label="Room stages"]` with the current step's label; members
      `ul[aria-label="Party"]` with "In game"; "Next run" → "Start next run" (in-game screen); "Dismiss" → "Back to open
      rooms"; "Your room" heading → the screen's heading (`#room-heading`). Gate:
      `pnpm exec turbo run test:acceptance -- --grep "@(LBR|ARL|J2)-" --workers=1 --trace off` (CI) and `pnpm acceptance:check`

- [x] T15 — Acceptance steps for the room screen (RSC-01…RSC-08): `tests/acceptance/steps/room-screens.steps.ts`,
      reusing the `lobby-rooms` world and steps for "the room is Awaiting host", the headless agents and the stack's
      clock; new steps only for what the screens show (headlines, steps, tiles, the countdown, the dialog, the
      refused clipboard and the refused action through the stack's test controls). Traced scenarios run alone.
      Gate: `pnpm exec turbo run test:acceptance -- --grep "@RSC-0[1-8]" --workers=1 --trace off` (runs in CI; locally if Docker is up)
- [x] T16 — Steps for the in-game screen (RSC-09…RSC-15, RSC-12): run clock and reload, the agent's line, the next name
      before and after starting a run, the status message, the history and its durations. Gate:
      `pnpm exec turbo run test:acceptance -- --grep "@RSC-(09|1[0-5])" --workers=1 --trace off`
- [x] T17 — Steps for the endings and the rest (RSC-16…RSC-20, RSC-22, RSC-24, RSC-25, RSC-26): expired, closed, left and
      removed, the new host, the put-away room, the live region, pt-BR, 390 px and the request log. Gate:
      `pnpm exec turbo run test:acceptance -- --grep "@RSC-(1[6-9]|2[0-6])" --workers=1 --trace off`
- [x] T18 — Coverage and the specs check: every `@RSC-xx` scenario has its steps, `acceptance:check` and `specs:check` are
      green, and the three `# not-scenario` lines of `acceptance.feature` name their proofs, which now exist. Gate:
      `pnpm acceptance:check && pnpm specs:check && pnpm exec prettier --check .specs/features/room-screens`
- [x] T19 — Decisions for the review (the orchestrator commits the rows to `phase/F3` `decisions.md`; the worker lists them in its report and does not edit that file): the four endings (expired, closed, left and removed, host changed) and the next
      name reservation are written into `.specs/phases/F3/decisions.md` with what each looks like and its reversal cost;
      screenshots of the screens are described in the PR text for the orchestrator (no game art; drawn data only).
      Gate: `pnpm exec prettier --check .specs/phases/F3/decisions.md && pnpm specs:check`
- [x] T20 — Whole-feature gate (all RSC): the site, the design system, the contract and the harness. Gate:
      `pnpm lint && pnpm typecheck && pnpm arch && pnpm test && pnpm contracts:check && node scripts/check-images.mjs`
