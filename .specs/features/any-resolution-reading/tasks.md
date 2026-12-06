# Reading at any game resolution — Tasks

Spec: `spec.md` · Design: `design.md` · Scenarios: `acceptance.feature` · Branch: `feat/F3-any-resolution-reading` → `phase/F3`

Paths are relative to `apps/agent/src-tauri` unless they start with `apps/`, `scripts/`, `tests/` or `.specs/`. In a fresh
worktree run `pnpm install --frozen-lockfile` and `pnpm --filter @d2rmm/agent build` once before the first clippy gate
(lessons). In a cloud session put `/opt/node26/bin` first on `PATH` in every command (`docs/engineering/cloud-sessions.md`).

## Rule 14 for this feature (AGENTS.md; `scripts/agent/reading-modules.json`)

Batches 1 to 3 **edit no non-test line of a reading module**. A worker whose task seems to need one stops and returns
the task. Batch 4 edits reading modules and follows rule 14 in full (tasks marked **[R14]**): pinning tests first, the
real-print proof in the pull request, no change to kill a mutant.

Batch 1 changes what the engine is given on frames under 1033 px of height. Its proof is **CI's** (`ocr-real`,
`ocr-variations`, Windows): the worker pushes, the orchestrator reads the run and writes the counts before and after into
the pull request. Reference before: `8265 supported variations, 5727 correct, 2493 refused, 45 wrong`; the 19 prints PASS.

**Gate prompts.** The gate hook asks the maintainer before an edit to `scripts/agent/reading-modules.json`,
`.cargo/mutants.toml` and `.quality-baseline.json`. No worker task edits them (T14 and T17 are the orchestrator's).

**Mutation never appears in a gate** (ADR 029). **No real print is added, read locally, copied or committed**: the
maintainer decided that no new print is sent. Fixtures are drawn by `xtask` with made-up names.

**The acceptance gates wait for the fixtures.** `acceptance.feature` is committed in batch 0; its fixtures arrive in T10
and the lookup in T12. No task before T12 runs an acceptance gate, and the orchestrator opens the pull request after T12.

## What waits for what

| Waits for                                                   | Tasks               |
| ----------------------------------------------------------- | ------------------- |
| Nothing                                                     | T1 to T12, T15, T16 |
| `game-search-reading` (PR #242) merged (same tooling files) | T13, T14            |
| PR #242 and `pt-br-select-screen` (PR #243) merged          | T17 onwards         |

## Batch 1 — the letter size (ARR-01)

- [x] T1 — Pin today's enlargement before any change: tests in `src/adapters/ocr_pixels.rs` and `windows_ocr.rs` (the
      pure parts) that the reader asks 3× nearest, then 3× bilinear, 4× and 5× of both, in that order. Tests only —
      gate: `cd apps/agent/src-tauri && cargo nextest run -p d2rmm-agent --lib`
- [x] T2 — `base_scale(frame_height)` in `ocr_pixels.rs` (design "Step 1a"), pure, with unit tests at 720, 768, 800,
      900, 990, 1032, 1033, 1045, 1050, 1056, 1080, 1440 and 2160, and a test that the enlarged area of a region at
      each menu height is within 25% of the same region's at 1080 — gate: `cargo nextest run -p d2rmm-agent --lib`
- [x] T3 — `WindowsOcr` reads at `base_scale(frame.height)` and its two next factors; T1's test still passes unchanged
      for a 1033 to 1080 frame — gate:
      `cargo clippy --all-targets -- -D warnings && cargo nextest run -p d2rmm-agent --lib`; then push: the
      orchestrator reads `ocr-real` (19 PASS) and the `ocr-variations` counts

## Batch 2 — the telemetry (ARR-02 to ARR-05)

- [x] T4 — The frame on `agent.vision.capture` (`core/src/capturer.rs`): `frame.width`, `frame.height`,
      `window.width`, `window.height`, `window.mode`, `frame.brightness`; in-memory exporter tests — gate:
      `cargo nextest run -p d2rmm-agent-core --lib`
- [x] T5 — Line shapes and nearest-word tags as pure domain functions in a new module (not a reading module): the
      shape of `ocr-check` moved and reused; tests that no letter or digit survives a shape and that a tag is always
      one of the fixed list — gate: `cargo nextest run -p d2rmm-agent-domain --lib`
- [x] T6 — `DiagnosingReader` (`core/src/reading_diagnostics.rs`): the `agent.vision.ocr` child span of design "Step
      1b" item 2, with the 40-line cap; wired in the composition root; tests with a fake reader and the in-memory
      exporter, including that the wrapped reader's results are returned unchanged — gate:
      `cargo nextest run -p d2rmm-agent-core --lib && cargo clippy --all-targets -- -D warnings`
- [x] T7 — The decision on the look's span (`core/src/watch_screen.rs`): language pack, `vision.refusal`,
      `ui.scale.guess`; tests — gate: `cargo nextest run -p d2rmm-agent-core --lib`
- [x] T8 — The sanitizer (`adapters/src/telemetry/sanitize.rs`): the new keys with their fixed shapes in both tiers,
      `ocr.words` checked against the vocabulary and the generated-name pattern, raw text only in the full tier; tests
      per tier, and the source-rule test (`scripts/test/agent-source-rules.test.mjs`) lists the new keys — gate:
      `cargo nextest run -p d2rmm-agent-adapters --lib && pnpm test:harness`
- [x] T9 — The sampler always keeps unknown and refused looks, 6 per minute (pure token bucket with the injected
      `Clock`); `docs/engineering/telemetry.md` gains the keys per tier and the re-measured egress — gate:
      `cargo nextest run -p d2rmm-agent-adapters --lib && pnpm exec prettier --check docs/engineering/telemetry.md`

## Batch 3 — the proof matrix (ARR-06 to ARR-08)

- [x] T10 — `xtask draw-fixture resolutions`: the 64 fixtures and sidecars of design "Step 2a" (sidecar `width`,
      absent = 1920; `1440x900` at the print's positions); `scripts/check-images.mjs` accepts the folder — gate:
      `cargo run -p xtask -- draw-fixture resolutions && git diff --exit-code apps/agent/fixtures && node scripts/check-images.mjs`
- [x] T11 — A `core` test reads all 64 through the sidecar reader: the screen of each and the cards of each `select`.
      A fixture that does not read is reported in the task's return, not fixed by editing a reading module — gate:
      `cargo nextest run -p d2rmm-agent-core --lib`
- [x] T12 — The headless agent's fixture lookup learns `fixtures/resolutions` — gate:
      `pnpm test:acceptance --grep @ARR-06 && pnpm acceptance:check`
- [x] T13 — `supported_by_height` in the variations report and one log line per height
      (`src/ocr_variations/report.rs`), summed by `scripts/agent/ocr-variations-shards.mjs merge`; unit tests of both
      — gate: `cargo nextest run -p d2rmm-agent --lib && pnpm test:harness`
- [x] T14 — (orchestrator) The per-height metrics in `.quality-baseline.json` from the first green run after T3 and
      T13; the maintainer answers the gate — gate: `pnpm quality:collect && pnpm quality:ratchet --context ocr` on the
      merged report
- [x] T15 — `domain/src/resolution_status.rs` and the 60-second rule in `core/src/view.rs`, with unit tests (proved
      sizes, a menu size not proved, an unsupported size, the clock) — gate:
      `cargo nextest run -p d2rmm-agent-domain -p d2rmm-agent-core --lib`
- [x] T16 — The agent window's "not verified yet" line, English and pt-BR, with its Vitest — gate:
      `pnpm --filter @d2rmm/agent test && pnpm --filter @d2rmm/agent typecheck`

## Batch 4 — the measured layout (ARR-09, ARR-10) — waits for #242 and #243

- [x] T17 — (orchestrator) The design note of step 3 from the field boxes of ARR-02, and `domain/src/ui_scale.rs`
      added to `reading-modules.json` (the maintainer answers the gate) — gate: `pnpm specs:check`
- [x] T17a — The measurement of the reference line height (design step 3): `ocr_check.rs` prints, per real selection print, the
      raw lines the engine returns in the card column (box, gap to the line above, median height; no text, no shape).
      Not a reading module. — gate: `cargo nextest run -p d2rmm-agent --lib && pnpm test:harness`; its output in the next
      `ocr-real` run gives the reference line height `H0` that T19 needs
- [x] T18 — **[R14]** Pin today's label-relative positions (gold band, title band, field under a label, `line_pad`) at
      the heights of the real prints. Tests only — gate:
      `cargo nextest run -p d2rmm-agent-domain -p d2rmm-agent-core --lib`
- [x] T19 — **[R14]** `ui_scale.rs`: the measured scale and its refusal, on the drawn matrix and on shifted layouts —
      gate: `cargo nextest run -p d2rmm-agent-domain --lib`
- [x] T20 — **[R14]** `anchors.rs`, `layout.rs` and `screen_reader.rs` take the measured scale; T18's pins pass
      unchanged; `ui.scale.measured` joins the span — gate:
      `cargo clippy --all-targets -- -D warnings && cargo nextest run --lib`; then push: `ocr-real` and the
      `ocr-variations` counts, total and per height, before and after
