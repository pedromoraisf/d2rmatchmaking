# Card level box — Tasks

Spec: `spec.md` · Scenarios: `acceptance.feature` · Branch: `feat/F3-card-level-box` → `phase/F3`

Paths are relative to `apps/agent/src-tauri` unless they start with `apps/`, `scripts/`, `tests/` or `.specs/`. Run Node
commands with `PATH=/opt/node26/bin:$PATH`. No gate runs mutation (nightly only, ADR 026, ADR 029). **One push for the
whole feature**: each push to the pull request reruns `ocr-real` and `ocr-variations` (about 70 minutes).

## Rule 14 for this feature (AGENTS.md; `scripts/agent/reading-modules.json`)

`domain/src/anchors.rs` and `domain/src/character_screen.rs` are reading modules. T1 and T2 edit **test lines only**, and
pin today's behaviour at the points T3 changes, with values measured on the drawn fixtures or written from the field
trace's geometry (a level line about 50 px wide, the padded re-read box 56 px; no real print is read or committed). T3 is
the only task that edits a non-test line of a reading module ([R14]): the pins pass on the unchanged code first, the
change is a separate commit, the pins that describe the old behaviour are then flipped, and the real-print proof is CI's
(`ocr-real` 41 of 41, `ocr-variations` not regressing), with the counts before and after in the pull request. No change
is made to kill a mutant.

Reference before: `ocr-real` 41 of 41 PASS; `ocr-variations` `9135 supported variations, 5902 correct, 3192 refused,
41 wrong`.

## Tasks

- [x] T1 — Pin the merge of variants: tests in `domain/src/anchors.rs` (`find_cards_in_variants`) that two variants
      finding one card keep **today's** level box (the first variant's) whatever the second one's width, and that the
      name box, the title line (by trust) and the top-to-bottom order are as they are. Tests only; they pass on the
      unchanged code — gate: `cd apps/agent/src-tauri && cargo nextest run -p d2rmm-agent-domain anchors`
- [x] T2 — Pin the refusal the field test saw and the reading around it: a test in `domain/src/character_screen.rs`
      that a card whose level line was boxed without the class word (first view: "Nv. 11", box 50 px, re-read box 56 px)
      is refused with `ClassUnread` while the same card with the whole line is read; drawn text, no print. Tests only —
      gate: `cargo nextest run -p d2rmm-agent-domain character_screen`
- [x] T3 — **[R14]** CLB-01: `find_cards_in_variants` takes the level box of the widest variant (first on a tie) and
      nothing else; the T1 pin that said "first variant" is flipped to "widest", the T2 pin now reads the card — gate:
      `cargo clippy --all-targets -- -D warnings && cargo nextest run -p d2rmm-agent-domain`; a reading test through
      `ScreenReader` with two variants (core) — `cargo nextest run -p d2rmm-agent-core screen_reader`
- [x] T4 — CLB-02: `agent.vision.read-characters` records `vision.refusal.slots` (`1:class-unread`, slot order, one digit
      and a `RejectReason` code per pair): declared in `core/src/detail.rs`, recorded in `core/src/watch_screen.rs`,
      allowed in `adapters/src/telemetry/ocr_values.rs` and `sanitize.rs` for both tiers; a row in
      `docs/engineering/telemetry.md`; unit tests with the in-memory exporter (a refused slot, none refused, a text that is
      not a pair is dropped) — gate: `cargo nextest run -p d2rmm-agent-core watch_screen`, then
      `cargo nextest run -p d2rmm-agent-adapters telemetry`
- [ ] T5 — Spec checks and the whole gate: `pnpm specs:check`, `pnpm acceptance:check`, then `pnpm check`'s agent part
      (`cargo fmt --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo nextest run --workspace`);
      push once; the orchestrator reads `ocr-real` and `ocr-variations` and the counts go to the pull request — gate:
      `pnpm specs:check`

## Order and sizes

T1 and T2 (test-only, small) → T3 (one function, small) → T4 (a span attribute, small) → T5. Three commits for the code
(`test`, `fix`, `feat(agent)`), one per task, then the docs. The pull request opens after T5; CI's counts fill its
"after".
