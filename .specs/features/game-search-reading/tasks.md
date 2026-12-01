# Game-search screen reading — Tasks

Spec: `spec.md` · Design: `design.md` · Scenarios: `acceptance.feature` · Branch: `feat/F3-game-search-reading` → `phase/F3`

Paths are relative to `apps/agent/src-tauri` unless they start with `apps/`, `scripts/`, `tests/` or `.specs/`. In a fresh
worktree run `pnpm install --frozen-lockfile` and `pnpm --filter @d2rmm/agent build` once before the first clippy gate
(lessons). In a cloud session put `/opt/node26/bin` first on `PATH` in every command (`docs/engineering/cloud-sessions.md`).

## Rule 14 for this feature (AGENTS.md; `scripts/agent/reading-modules.json`)

The feature **adds** three reading modules (`domain/src/game_search.rs`, `domain/src/game_search_layout.rs`,
`core/src/game_search_reader.rs`) and **edits no non-test line of an existing one**. Tasks marked **[R14]** write reading
logic. For each:

1. **Pinning tests first** (T1 pins what exists; each new module's tests are written with its code and pin the drawn
   fixtures' values). A survivor is killed only by a test, never by changing a non-test line (R14.1).
2. A worker whose task seems to need a non-test change to an **existing** reading module stops and returns the task: it
   needs the real-print proof (R14.2), which is the orchestrator's call.
3. The real-print proof is **CI's** (`ocr-real`, `ocr-variations`, Windows): the worker pushes, the orchestrator reads the
   run and writes the before and after counts into the PR.

**Gate prompts.** The gate hook asks the maintainer before an edit to `scripts/agent/reading-modules.json`,
`.cargo/mutants.toml` and `.quality-baseline.json`. No worker task edits them. The orchestrator adds the three modules to
the list at T3 (the answer is the maintainer's), and the ratchet metrics (T19) are the maintainer's.

**Mutation never appears in a gate** (ADR 029): the nightly lists survivors in the new modules; each is killed by a pinning
test or excluded with evidence.

**Fixtures are drawn by `xtask`.** No real print is read, copied or committed; the drawn rows use made-up names
(`Drawn 01`…). `scripts/check-images.mjs` runs at commit time.

**The acceptance gates wait for the steps.** `acceptance.feature` is committed in batch 0 and the steps arrive in T10; until
then `bddgen` fails for every acceptance run on this branch (lesson: a feature file reaches the phase branch with its
steps). No task before T10 runs an acceptance gate, and the orchestrator opens the pull request after T10.

## What waits for what

| Waits for                                                        | Tasks      |
| ---------------------------------------------------------------- | ---------- |
| Nothing: batches 1 and 2 run on drawn fixtures                   | T1 to T14  |
| The maintainer's prints in the encrypted archive (brief input 1) | T16 to T19 |
| `room-list` (PR #225 merged: it holds `packages/contracts`)      | T15        |

## Batch 1 — the mechanism, on drawn fixtures (no prints, no contracts)

- [x] T1 — **[R14]** Pin today's reading before any new line: the screen each existing drawn fixture reads as, and the
      OCR calls of a look at each screen (selection, in game, automap, an unknown frame at a search look and at a resting
      look), measured and written into the tests as `N` and `M` of `design.md`'s budget table. Tests only; no non-test line
      changes — gate: `cd apps/agent/src-tauri && cargo nextest run -p d2rmm-agent-domain -p d2rmm-agent-core --lib`
- [x] T2 — The drawn fixtures (design.md "Drawn fixtures"): `xtask draw-fixture game-search` writes the PNGs and sidecars to
      `apps/agent/fixtures/game-search/`, English and pt-BR (draft words), windowed (1056 high) and full screen (1080 high);
      the fixture-font glyph test and the reproducibility test; `check-images` accepts them — gate:
      `cd apps/agent/src-tauri && cargo nextest run -p xtask && node ../../../scripts/check-images.mjs`
- [x] T3 — **[R14]** `domain/src/game_search.rs`: the types (`GameRow`, `PlayerCount`, `JoinAnswer`, `Refusal`,
      `GameSearchReading` with a counts-only `Debug`), the row parser (a whole name, a count from 1 to 8, refusal reasons as
      fixed words), the answer classifier (whole-phrase, diacritic-insensitive; unplaceable is no answer), the tie of
      details to one row; unit tests on the drawn fixtures' sidecar text. The orchestrator adds the three modules to
      `scripts/agent/reading-modules.json` with this task — gate:
      `cd apps/agent/src-tauri && cargo nextest run -p d2rmm-agent-domain --lib`
- [x] T4 — **[R14]** `domain/src/game_search_layout.rs`: the regions as `PanelBox`es on `layout::PanelBox` (header band, list
      column, details panel, answer dialog), resolved at 1056, 1080, 1033 and 1045 high clients and refused at an
      unsupported size, with a `configured_or` for overrides (inactive until T15); tests of every box at each height —
      gate: `cd apps/agent/src-tauri && cargo nextest run -p d2rmm-agent-domain --lib`
- [x] T5 — **[R14]** `core/src/game_search_reader.rs`: `GameSearchReader::read` — size check first, the header marker found
      by its two words and tracked (`hud_track::Tracker`, search every 2nd look), rows by baseline, variants must agree,
      the selected row by pixel sample, the dialog read only while its marker is on screen, the fallback pack as
      `ScreenReader` does; unit tests on every drawn fixture with the sidecar reader — gate:
      `cd apps/agent/src-tauri && cargo nextest run -p d2rmm-agent-core --lib`
- [x] T6 — **[R14]** The OCR budget: tests that count `TextReader` calls for every row of `design.md`'s table (known screens
      unchanged at `N`, a search look `M + 1`, a resting look `M`, steady game-search `M + 2` and `M + 3`, an unsupported
      size 0), and a test that a frame the existing reader claims is never offered to the new reader — gate:
      `cd apps/agent/src-tauri && cargo nextest run -p d2rmm-agent-core --lib`
- [x] T7 — The call site and the source rule: `watch_screen.rs` asks `GameSearchReader` only after `ScreenReader` reads
      `Unknown` and holds the reading in memory for the look; `scripts/test/agent-source-rules.test.mjs` fails when
      `game_search*` is imported by the adapters, the app crate, the HTTP gateway or `translate.rs`, or when its types
      appear in the observation messages or the gateway trait, with a planted violation for each (GSR-06) — gate:
      `cd apps/agent/src-tauri && cargo nextest run -p d2rmm-agent-core --lib && cd ../../.. && node --test scripts/test/agent-source-rules.test.mjs`

**Batch 1 ends with**: `cd apps/agent/src-tauri && cargo clippy -p d2rmm-agent-domain -p d2rmm-agent-core -p d2rmm-agent-adapters -p xtask --all-targets -- -D warnings`
and the push. The worker reports the counts `N` and `M` it measured.

## Batch 2 — the words, the scenarios and the plumbing (no prints, no contracts)

- [x] T8 — The pack test of the words: `GameSearchWords` (English and pt-BR) are data in `domain/src/game_search.rs`, not pack-file
      entries (the pack test pins `en.json` to the built-in pack, so a new key would edit `language.rs` and need the real-print
      proof); unit tests pin each word, that no two words of a language read alike, that the two answers are too far apart for
      a misread of one to be the other, and an xtask test that the fixtures draw the same words and the font has every glyph
      (GSR-07). The words are drafts until the prints — gate:
      `cd apps/agent/src-tauri && cargo nextest run -p d2rmm-agent-domain --lib -E 'test(game_search)' && cargo nextest run -p xtask`
- [x] T9 — The headless line (GSR-06, GSR-12): under `fixture-read` only, the headless example prints one `reading` event per
      look at the game-search screen with counts and fixed words (`rows`, `refused`, `selected`, `answer`), and a test pins its
      keys and that no name is in it; a source rule keeps `fixture-read` out of the production features — gate:
      `cd apps/agent/src-tauri && cargo nextest run -p d2rmm-agent-adapters --features fixture-read --examples && cd ../../.. && node --test scripts/test/agent-source-rules.test.mjs`
- [x] T10 — The steps of `acceptance.feature` in `tests/acceptance/steps/game-search-reading.steps.ts`, reusing the characters-reading
      steps for consent and "the game shows the fixture"; the fixtures are copied to a temporary folder as those steps do;
      run `bddgen` over the whole suite and the feature again after the last edit (lesson) — gate:
      `pnpm exec turbo run test:acceptance -- --grep "@GSR-" --trace off` (needs `dockerd` running with an empty
      `DOCKER_CONFIG`; the same command form with `@CHR-04` passed 4 of 4 when I ran it)
- [x] T11 — `ocr-check` learns the prints: `GameSearchExpectation`, `check_game_search`, the optional-name rule
      (`maintainer-gamesearch-<lang>-<mode>-<case>.png`), the optional `maintainer-gamesearch-expected.json` read from the
      folder (never printed), counts-only output; `scripts/agent/ocr-check.mjs` keeps `SCREENSHOTS` and its test pins that a
      missing optional print is not a problem — gate:
      `cd apps/agent/src-tauri && cargo nextest run -p d2rmm-agent --lib -E 'test(ocr_check)' && cd ../../.. && node --test scripts/test/agent-ocr-check.test.mjs`
- [x] T12 — `ocr-variations` learns the prints: `classify_game_search` (correct, refused, wrong), `run.rs` reads a game-search
      print with `GameSearchReader` after `ScreenReader`, the report JSON gains `gameSearch.correct` and `gameSearch.wrong`
      beside `supported`, and the per-print time is counted against the 20-minute budget — gate:
      `cd apps/agent/src-tauri && cargo nextest run -p d2rmm-agent --lib -E 'test(ocr_variations)' && cd ../../.. && node --test scripts/test/ocr-real-workflow.test.mjs`
- [x] T13 — The span and `Debug` rules (GSR-12): the new reader's span carries `vision.screen = game_search`, `game_search.rows_read`,
      `game_search.rows_refused` and `game_search.answer` only; `agent-vision-span-rules.test.mjs` extends to it; a unit test
      over the `Debug` of every new type and the reader's tracing events proves no name appears — gate:
      `cd apps/agent/src-tauri && cargo nextest run -p d2rmm-agent-core --lib && cd ../../.. && node --test scripts/test/agent-vision-span-rules.test.mjs`
- [x] T14 — Whole-repo sensors and the spec checks — gate:
      `pnpm typecheck && pnpm lint && pnpm arch && pnpm format:check && pnpm specs:check && cd apps/agent/src-tauri && cargo clippy -p d2rmm-agent-domain -p d2rmm-agent-core -p d2rmm-agent-adapters -p xtask --all-targets -- -D warnings`

**Batch 2 ends with** the push; the orchestrator then opens the pull request, `ocr-real` and `ocr-variations` run (the
existing prints only), and the before and after counts of GSR-13 go into the description.

## Batch 3 — waits for the prints (and, for T15, for PR #225)

- [x] T15 — **Waits for `room-list` (PR #225 merged).** The remote-configuration fields: `regions.gameSearchList` and
      `phrases.<lang>.gameSearch`, `.gameSearchList`, `.answerMissing`, `.answerFull` in the `AgentConfig` schema and its
      generated JSON Schema and OpenAPI (`pnpm contracts:openapi`, commit the JSON), the served `agent-config.json`, the API's
      range tests, `FIELDS` and `Ranges` in `domain/src/remote_config.rs` (a reading module: R14.2 applies, with the real-print
      proof), `adapters/src/remote_config.rs`; the reader takes the overrides through `Effective`. Not started until the
      orchestrator says #225 is merged; never edit `packages/contracts` before — gate:
      `pnpm test && pnpm contracts:openapi && git diff --exit-code && cd apps/agent/src-tauri && cargo nextest run -p d2rmm-agent-domain -p d2rmm-agent-core -p d2rmm-agent-adapters --lib`
- [x] T16 — **In stages on the prints (design.md, "Corrections from the real prints"): 1 header and marker (done), 2 dialog band, 3 row names, 4 count crop, 5 details.** Tune against the real prints, in CI only: the header words, the list column, the row
      shape and the count's form, the selection mark, the dialog's phrases, in English and pt-BR, window and full screen;
      each change to a draft word or box is a change to data or to a new module, never to an existing reading module. The
      worker pushes and the orchestrator reads `ocr-real` — gate: `ocr-real` green on every print, in CI
      closed 2026-12-01 (maintainer, "Pode"): stages 1 to 5 are merged (#242, #243) and `ocr-real` passes the 20 game-search prints; no new prints will come, so no further tuning.
- ~~T17 — **Waits for the prints.**~~ — closed without running (maintainer, 2026-12-01, "Pode"): no new prints will come, so the details are read as no field and an attempt to join reads as `other`; not proven, to validate in F4 with field data.
  Original task: The fields of the selected game's details (spec question 3) and the named answers the prints show (question 4), each a refusal-first field with its drawn fixture and its unit tests — gate: `cd apps/agent/src-tauri && cargo nextest run -p d2rmm-agent-domain -p d2rmm-agent-core --lib`, then `ocr-real` in CI
- ~~T18 — **Waits for the prints.**~~ — closed without running (maintainer, 2026-12-01, "Pode"): no print shows a password game, so the finding is "not proven" (phase `decisions.md`, To confirm); the rule "a mark beyond the two columns refuses the row" stays; to validate in F4 with field data.
  Original task: The password finding (GSR-10, ADR 040 item 7): the prints show a password mark or they do not; the over-cautious refusal of T3 is replaced by the print's mark, or the finding "the screen shows no password game, N prints" goes to the phase's `decisions.md` — gate: `ocr-real` green in CI, and the finding recorded
- ~~T19 — **Waits for the first green run on the prints.**~~ — closed without running (maintainer, 2026-12-01, "Pode"): no first green run on new prints, so the game-search ratchet metrics are not created; to be added in F4 with field data.
  Original task: `ocr-variations` on the new prints: the correct count and `wrong = 0`, shown to the maintainer, who adds the metrics to `.quality-baseline.json` (rule 4; the worker never edits it); the remaining survivors of the nightly in the three modules are killed by pinning tests or excluded with evidence — gate: `pnpm quality:collect && pnpm quality:ratchet --context ocr` in the `ocr-variations` job, in CI
