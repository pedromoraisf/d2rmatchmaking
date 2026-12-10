# Agent reading fixes — Tasks

Spec: `spec.md` · Scenarios: `acceptance.feature` · Branch: `feat/F3-agent-reading-fixes` → `phase/F3` (it already holds
this plan).

Paths are relative to `apps/agent/src-tauri` unless they start with `apps/`, `scripts/`, `tests/` or `.specs/`. Prefix Node
commands with `PATH=/opt/node26/bin:$PATH` when `node -v` is not 26. Build the agent window once in a fresh worktree
(`pnpm --filter @d2rmm/agent build`) before pushing. No gate runs mutation (ADR 026, ADR 029). This container has no
Windows OCR and no Docker: `ocr-real`, `ocr-variations` and the acceptance scenarios run in the pull request's CI.

Rules for every task: existing tests and scenarios are never edited to pass (rule 3); no screenshot is committed, and the
fixtures are drawn by `xtask`; the `ocr-check` lines print counts, boxes and fixed words only, never a lobby row's game name
(ARF-05); no new crate; Conventional Commits `fix(agent): …` / `test(agent): …`.

## Rule 14 for this feature (AGENTS.md; `scripts/agent/reading-modules.json`)

**Part 1 touches no non-test line of a reading module** (`src/ocr_check.rs`, `src/ocr_variations/*` and `xtask` are not
reading modules). If a Part 1 task turns out to need one, stop and report it; it moves to Part 2.

Every **[R14]** task: the pinning tests first, passing on the unchanged code; the change in its own step; the real-print
proof in CI (`ocr-real` green on every print, `ocr-variations` not regressing), with the before and after counts in the PR
description. A push to the PR reruns the whole `ocr-variations` (about 70 min): put each change, docs included, in the
push its run will prove (lessons, Harness).

## Part 1 — the missing verdicts and the diagnostics (one push, then read CI)

- [x] T1 — `src/ocr_check.rs`: each `maintainer-gamesearch-*` print is also read by the screen reader the agent ships
      (English pack with the pt-BR fallback, `language_pack::shipped()` or the equivalent `ocr-check` already uses for the
      pt prints), as `watch_screen` does before it offers the frame to the game-search reader. The print **fails** when the
      screen is `AutomapOpen` or `InGame` (ARF-01). A diagnostic line per print says which check decided (`fixed-box` or
      `area-search`, and which marker: automap label or HUD label), the decided line's box, and how many variants found
      it, never its text. Unit tests on the verdict and on the line (a sidecar frame with a lobby row and a "Difficulty"
      line: the line holds no row text). This verdict is expected to fail on CI until T4 — gate:
      `cargo nextest run -p d2rmm-agent --lib ocr_check && cargo clippy --all-targets -- -D warnings`
- [x] T2 — `src/ocr_check.rs`: each selection print (`maintainer-select-screen.png`, `maintainer-select-pt-screen.png`)
      is also read resampled, in memory, to a 1080-high client at its aspect ratio (D1), keeping its own verdict at its own
      size. For the resampled read, a diagnostic line per card slot: the refusal code, and for a `name-disagree` slot the
      shape of the split (how many readings agree, how many carry a round-glyph rival and at which character position,
      how many read otherwise), never a name; for `class-unread`, how many variants read a level line and how many a
      class word. Informational in this task (it does not fail the print). Unit tests on the resample size and on the
      lines (no name in them) — gate: as T1
- [x] T3 — Push the branch and open the PR into `phase/F3` (draft) so `ocr-real` runs. Read its log and write the
      evidence into this file under "Evidence" below: per lobby print the decided check and box; per resampled card the
      refusal shape. Counts and fixed words only. No other change in this push.
- [x] T3b — `src/ocr_check.rs`: for every print that is not a game-search print (automap, chat, party, selection), print the
      same `screen check (english words)` and `screen check (brazilian words)` lines the game-search prints get: the
      deciding check, its box and how many variants found it, never a text. Part 2 designs its geometric rule from these
      boxes (the automap's own "Difficulty:" line and the HUD label against the lobby's lines). Unit tests on the lines —
      gate: `cargo nextest run -p d2rmm-agent --lib ocr_check && cargo clippy --all-targets -- -D warnings`
- [x] T3c — `src/ocr_check.rs`: each selection print is also read stretched in memory to exactly 1920x1080 (aspect ratio
      ignored), beside the aspect-kept read. For each slot and variant of both reads, a line with the fixed-word class of the
      name field (`name`, `no line`, `not a name (short|long|digits|space|other)`) and of the class/level field
      (`level+class`, `level only`, `class only`, `neither`), each with the found line's box relative to its anchor box
      (dx, dy, dw, dh). Never a name or a text. Unit tests on the lines — gate: as T3b

## Part 2 — the fixes [R14]

- [x] T4 — [R14] ARF-01, ARF-02: from T3's evidence, the rule that keeps the lobby from being the automap (spec D4). Pinning
      tests first (every automap, chat, party print verdict and fixture stays; the read counts per in-game and automap
      frame in `core/src/screen_reader.rs` stay), then the change. `xtask` draws `game-search-lobby-corner` and
      `game-search-pt-br-lobby-corner` (a game-search screen plus the top-right line the evidence found, at the box it
      found); the scenario `@ARF-01` uses them. `ocr-real`: every gamesearch print passes T1's verdict — gate:
      `cargo nextest run --workspace && cargo clippy --all-targets -- -D warnings` (the workspace run includes the
      `xtask/tests/*_is_reproducible.rs` checks of the drawn fixtures)
- [ ] T4b — [R14] ARF-07: the field diagnostic of a refused card on `agent.vision.read-characters` (spec D1b). Pinning
      tests first that the span's existing fields stay as they are; then the new per-slot, per-variant fields, the read
      texts only in the full tier (see `docs/engineering/telemetry.md`, ADR 037, and add the new keys to its table). No
      change to what a card reads or refuses. Unit tests with the in-memory span exporter in both tiers — gate:
      `cargo nextest run --workspace && cargo clippy --all-targets -- -D warnings`. **T5 and T6 wait for the maintainer's
      run of this PR's test installer** and the spans it sends.
- [ ] T5 — [R14] ARF-03: the round-glyph tie-break by pixels in `name_or_reason`'s path (D3): when readings split on one
      position between a round glyph and a rival, measure that glyph's pixels (an `e` has a horizontal bar through its
      middle, `o`/`0` none; `g`/`q` a descender; `b` an ascender), and settle only when the measure decides; otherwise
      keep the refusal. Unit tests on drawn glyphs of the fixture font for each pair, and one where the pixels do not
      decide (refused) — gate: `cargo nextest run --workspace && cargo clippy --all-targets -- -D warnings`
- [ ] T6 — [R14] ARF-04: from T3's evidence, why the pt-BR class word is unread at 1080 (`class-unread` on slot 0), and the
      fix. Then T2's resampled reads become verdicts: both cards on both prints at 1080 — gate: as T5
- [ ] T7 — Acceptance: steps for `@ARF-01` (the fixtures from T4; reuse the existing steps, add none unless one is
      missing) and `@ARF-02`; `bddgen` over the whole suite after the last step edit — gate:
      `PATH=/opt/node26/bin:$PATH pnpm exec bddgen && pnpm acceptance:check && pnpm specs:check`
- [ ] T8 — The PR description: before and after `ocr-real` (prints passing, the new verdicts) and `ocr-variations`
      (correct, refused, wrong, per family where it moved), the evidence of T3, and a line asking the maintainer to try the
      PR's test installer in English and pt-BR at full screen (spec D1). Mark the PR ready.

## Evidence

Source: `ocr-real` on `c9278d72` (PR #273, job 148859531477). Counts, boxes and fixed words only. This is the "before" of
this feature.

### Lobby prints (T1's screen verdict)

- All 20 lobby (`maintainer-gamesearch-*`) prints fail the screen verdict.
- 19 read as `AutomapOpen`. The area search finds an automap-label line in the top-right: x 1464-1521, y 156-174,
  w 92-183, h 11-14, found by 4 to 6 of 6 variants. In English prints the English words find it, in pt-BR prints the
  Brazilian words do.
- `maintainer-gamesearch-pt-full-answer-full` reads as `InGame`: the English HUD-label area search finds a line at
  x 405, y 1052, w 162, h 9 (5 of 6 variants).

### Selection prints, resampled (T2)

- `maintainer-select-screen.png` is 1920x1033, resampled to 2007x1080: slot 0 read; slot 1 refused `name-disagree`
  (1 reading agrees, 1 carries a round-glyph rival at position 7, 0 read otherwise, 4 read no name).
- `maintainer-select-pt-screen.png` is 1920x1045, resampled to 1984x1080: both slots read.
- The live client was 1920x1080, which a 2007x1080 resample does not reproduce: T3c adds a read stretched to exactly
  1920x1080, with per-variant classes of the name and level fields.

### Next run (T3b, T3c)

The next `ocr-real` log adds `screen check (english|brazilian words)` lines to the automap, chat, party and selection
prints (boxes for the geometric rule of T4), and the `stretched ...` and per-variant `name` / `level` class lines to the
two selection prints.

### The boxes behind T4's rule (`ocr-real` on `c87212c7`, job 148871365514)

Boxes and counts only.

- Real automap "Difficulty:" label line: fixed box x=1750 y=52 w=150 h=16 (`maintainer-party-masked`, 1920 wide; right end
  1900); area search x=1701 y=85 w=192 h=11 (`maintainer-chat-pt-joined-open-1`; right end 1893). Both end within 27 px of
  the client's right edge (ratio 0.986 or more).
- The lobby's false automap line: x 1464-1521, w 92-183, right end 1613-1648 (ratio 0.859 or less), on all 20
  game-search prints, English and pt-BR, window and full screen.
- Real HUD label: fixed box x=400-405 y=826-838 w=160-162 h=21-22 on 1033 to 1045 high clients (about 2.0 % of the client
  height); area search on the mana side x=1360 y=826-838 w=166 h=21.
- The lobby's false HUD line (`maintainer-gamesearch-pt-full-answer-full`, English words): x=405 y=1052 w=162 h=9 (about
  0.85 % of the client height).
- Selection prints stretched to exactly 1920x1080: both prints read both cards in every slot; only the aspect-kept resample
  of the English print (2007x1080) refuses slot 1 (`name-disagree`, 4 variants "not a name (other)"). The live refusals are
  not reproduced by the prints (T5 and T6 wait on the maintainer).

T4's rule: the automap label counts only when its right end is at least 0.90 of the client width (real label 0.986 or more,
the lobby's line 0.859 or less); the HUD label only when its height is at least 1.4 % of the client height (real about
2.0 %, the lobby's line about 0.85 %). One existing unit test moved a drawn fake position (see the commit):
`a_tracked_automap_costs_one_read_of_its_box_and_a_miss_one_extra_area_search`, `difficulty(1500, 200)` to
`difficulty(1700, 200)`, every asserted count unchanged (maintainer-approved, 2026-12-10, rule 3).
