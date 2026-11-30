# pt-BR selection screen — Tasks

Spec: `spec.md` · Scenarios: `acceptance.feature` · Branch: `feat/F3-pt-br-select-screen` → `phase/F3`

Paths are relative to `apps/agent/src-tauri` unless they start with `apps/`, `scripts/`, `tests/` or `.specs/`. Run Node
commands with `PATH=/opt/node26/bin:$PATH`. The acceptance gate needs the Docker daemon (cloud-sessions.md). No gate runs
mutation (nightly only, ADR 026, ADR 029).

## Rule 14 for this feature (AGENTS.md; `scripts/agent/reading-modules.json`)

**Part 1 touches no non-test line of a reading module.** It adds fixtures, tests, `ocr_check.rs`, `ocr_variations/*`,
`xtask`, the headless example and the step definitions, none of which is in `reading-modules.json`. A test line inside a
reading module's `#[cfg(test)]` block is allowed. If a Part 1 task turns out to need a non-test line of a reading module
(`anchors.rs`, `character_screen.rs`, `layout.rs`, `language.rs`, `vocabulary.rs`, `screen_reader.rs`…), the worker stops
and reports it; the task then moves to Part 2.

Every task marked **[R14]** (all of Part 2's code tasks) follows the rule: the pinning tests first, passing on the unchanged
code; the change in a separate step; the real-print proof in CI (`ocr-real` green on every print, `ocr-variations` not
regressing), with the before and after counts in the PR description.

## Part 1 — can run before the prints

Fixtures are drawn with the words `resources/lang/pt-BR.json` holds today (Matriarca, Maga, Amazona, Necromante,
Assassina, "Nv.", "Criar novo", the popup words): they prove wiring, glyphs and geometry, never that the real client says
those words (spec § Measured cause).

- [x] T1 — Glyph coverage test (PBS-06): every character of every word of the shipped pt-BR pack, and the full pt-BR accent
      set (`ãâáàäéêèíìóôõòúùüçñ` and their capitals, `ºª°`), has an outline in the fixture font
      `apps/agent/fixtures/fonts/SourceSans3-VF.ttf`; a character without one fails the test with its code point. If the
      font lacks a glyph, the task stops and reports (changing the font is a harness decision). — gate:
      `cargo nextest run -p xtask`
- [x] T2 — Drawn pt-BR selection fixtures (PBS-01, PBS-02, PBS-03, PBS-06): sidecars and PNGs drawn by `xtask`, never a
      capture. `apps/agent/fixtures/characters/select-pt-br.png(.json)` (three cards: a titled Matriarca, an untitled Maga,
      an Amazona; gold frame on slot 0), `select-pt-br-difficulty.png(.json)` (the popup with "Selecionar dificuldade",
      Normal, Pesadelo, Tormento) in `CHARACTER_FIXTURES`, and `apps/agent/fixtures/screens/select-pt-br-window.png(.json)`
      (client height 1056) and `select-pt-br-fullscreen.png(.json)` (1080) in `SCREEN_FIXTURES`, boxes drawn where the fixed
      boxes do not reach, as the English screens do. The reproducibility tests of both families gain the new files; the glyphs are proved by T1 (the words held today have no accent;
      a name is never drawn with one: a character name is plain ASCII). The third card is named Orrin, as in `select-full`,
      because the acceptance step that leaves a level unreadable looks for that name. `node scripts/check-images.mjs` passes. — gate:
      `cargo nextest run -p xtask` and `node scripts/check-images.mjs`
- [x] T3 — Pinning unit tests on those fixtures (PBS-01, PBS-02, PBS-03, PBS-04; test lines only): in `core/src/screen_reader.rs`
      tests, the pt-BR fixtures read through the pack the agent ships (English with the file's pt-BR fallback, built from
      `resources/lang/pt-BR.json` text) as `CharacterSelect` with their cards, popup and gold frame, at 1056 and 1080; the
      same fixtures read by the English pack alone as `Unknown` (the blind spot the tooling has today); the English fixtures
      unchanged. These pass on the unchanged code: they pin it. — gate:
      `cargo nextest run -p d2rmm-agent-core --lib screen_reader` and `cargo nextest run -p d2rmm-agent-domain --lib character_screen`
- [x] T4 — `ocr-check` learns a pt-BR selection print (PBS-05, PBS-07; wiring only, in `src/ocr_check.rs`): a
      `select_expectation(file)` that knows `maintainer-select-pt-screen.png` and `maintainer-select-pt-difficulty.png` (the
      language is the `pt` of the name, as in `automap_expectation`), `folder_screenshots` lists them when present (the five
      English files stay required, the two pt files optional), `check_folder` reads a Portuguese print with
      `language_pack::shipped()` and every other print with the plain English reader, exactly as before (the English prints must PASS unchanged; a test pins that an English-expectation print English cannot read still fails), `verdict`
      returns the PASS or FAIL of the pt-BR files against a table `PT_CARDS` holding the cards of the drawn fixtures until
      T9 replaces it, `anchor_line` prints the same counts, and a diagnostic line prints, for the list button, the popup title
      and the tab strip, the shape of the read and, only when the read equals the fixed word of the file, the word (Q1, Q4, Q5
      of the spec); nothing prints a card name without `--show-reads`. `ScreenReader::anchor_counts` ignores the reader's fallback (a line of `core/src/screen_reader.rs`, a reading module), so the check counts a pt-BR print with a reader that has the Brazilian words as its own, and a test pins the blind count; making `anchor_counts` ask the fallback is a Part 2 [R14] line if the maintainer wants it. Tests that fail today: `verdict` of the two
      pt names is "has no check", `folder_screenshots` omits them, a pt fixture read through `check_folder`'s reader is
      `Unknown`. `scripts/agent/ocr-check.mjs` and its test need no change (the files are optional). — gate:
      `cargo nextest run -p d2rmm-agent --lib ocr_check` and
      `node --test scripts/test/agent-ocr-check.test.mjs`
- [x] T5 — `ocr-variations` learns the pt-BR selection prints (PBS-05; `src/ocr_variations/outcome.rs`, `run.rs`): the
      classification of `maintainer-select-pt-screen.png` and `maintainer-select-pt-difficulty.png` against the same table as
      T4, read with the shipped pack with the pt-BR pack first for a pt print (Decision 2, so one OCR pass per variation); the
      report lists them per print like the English ones; unknown names stay `unknown-screenshot`. Tests that fail today: the
      classification of a pt print is `unknown-screenshot`; a pt drawn frame read as the English pack is `Refused`. — gate:
      `cargo nextest run -p d2rmm-agent --lib ocr_variations`
- [x] T6 — The headless agent reads with the shipped words, and the acceptance steps see the pt-BR fixtures (PBS-01…PBS-04,
      PBS-08): `adapters/examples/headless.rs` builds its `ScreenReader` with the English pack and the pt-BR file as its
      fallback (the file embedded with `include_str!`, parsed by `parse_pack`, as `language_pack::shipped` does), the step
      support loads the new fixtures by name, and every scenario of `acceptance.feature` runs green (PBS-01 waits up to 20 seconds: the headless agent asks its second pack only every fifth unknown frame and the list marker rests between searches, so a pt-BR screen found by words first shows in up to about ten frames; a finding for the report, not changed here) (the scenarios already
      bind to existing steps: `bddgen` generates today). Before this task the `@PBS` scenarios fail for the measured reason
      (the headless agent reads `Unknown` for a pt-BR frame). After the last edit to a step file, rerun `bddgen` over the whole
      suite before committing. — gate:
      `pnpm --filter @d2rmm/acceptance exec bddgen && pnpm --filter @d2rmm/acceptance exec playwright test --grep "@PBS-" --trace off`
- [x] T7 — Phase hygiene (no code): `docs/engineering/incidents/2026-11-24-pt-br-selection-screen.md` is left as it is (it
      closes at the phase review); the spec's "Measured cause" is updated with the CI run of `ocr-real` once T9 has its answers.
      Part 1 closes with the whole suite green. — gate:
      `pnpm specs:check && pnpm exec prettier --check .specs/features/pt-br-select-screen && cargo clippy -p d2rmm-agent-core -p d2rmm-agent-adapters -p xtask --all-targets -- -D warnings`

## Part 2 — waits for the maintainer's prints

All of Part 2 is **Waiting**: brief input 7 (the two real pt-BR selection prints, cards listed and difficulty popup open,
in the encrypted `real-prints.zip`, read by `ocr-real` in CI). Nothing below runs before the prints are in the archive and
the maintainer has confirmed the cards each shows (spec, Decision 3).

- [x] T8 — **Waiting**: brief input 7. The maintainer adds the two prints to `apps/agent/ocr-lab/real-prints.zip` with the
      names of Decision 1 (and the password secret unchanged), and says which cards each shows (name, class, level, title).
      Done 2026-11-30: the prints are in `apps/agent/ocr-lab/real-prints-2.zip` (PR #242, which adds support for several zips); merge `origin/phase/F3` into this branch once #242 is merged. Cards of `maintainer-select-pt-screen.png`, confirmed by the maintainer through the orchestrator: slot 0 (gold frame) title Matriarca, name vukVuka, "Nv. 88 Maga"; slot 1 no title, name vukaDao, "Nv. 11 Maga"; ONLINE tab, no ladder or hardcore; buttons Jogar, Lobby, Criar Novo, Opções, Vídeos, Créditos, Sair de Diablo II. Names compared without case (small caps). The popup print has not been seen: CI counts only. — gate: none (the
      maintainer's input)
- [ ] T9 — **Waiting**: T8. Run `ocr-real` once on the branch with T4's diagnostics, record the answers to Q1…Q5 in the
      spec's "Measured cause" (what the engine returns for each label, which box held it, which words differ from the file),
      replace `PT_CARDS` (which holds the drawn fixtures' cards until the maintainer confirms what the real prints show) with the confirmed cards, and state the **before counts**: `ocr-real` result per print and the
      `ocr-variations` correct, refused and wrong counts of the last green run on `phase/F3`. No reading code changes in this
      task. — gate: the CI job `ocr-real` on the branch, read with `gh run list` / `gh run view <id> --log` (REST); locally
      `cargo nextest run -p d2rmm-agent --lib ocr_check`
- [x] T9 — first `ocr-real` run read (run 46340477248, #243, 283e917e). Before counts: 19 PASS, 22 FAIL (20 game-search of #242, 2 here). Answers: Q1 the engine reads the
      button "Criar Novo" as "CRIAR Neve" (7 of 8 variants; "CRIAR" in the 8th), 2 edits from the file word, so the exact list-marker
      match fails; Q2 the fixed `CreateNew` box holds it (1646,892 142x22 at 1920x1045); Q3 cards found 2 by their level lines, fields
      unattempted while the screen is Unknown; Q4 popup options found 3 of 3, the title reads with noise in the middle, the cards under
      the popup read 0 of 2; Q5 the tab matches in 5 of 6 variants. `PT_CARDS` confirmed by the maintainer.
- [x] T9b — the pt-BR verdict says what a failed reading reached, in fixed words and counts (screen, slots read, popup options,
      reject codes), never text. — gate: `cargo nextest run -p d2rmm-agent --lib ocr_check`
- [x] T9c — second `ocr-real` run (46342164633, 5f72be3c): the list print reached Unknown; the popup print reached CharacterSelect,
      2 slots read, 3 popup options, both cards rejected `class-unread`. The level lines of the card column now print per variant
      as a shape, the level, whether the parser settles them and the edit distance to each class word, never a letter. — gate:
      `cargo nextest run -p d2rmm-agent --lib ocr_check`
- [x] T9d — third `ocr-real` run (46344767713, 8eaeec05) shows the popup cards' level lines settle in the lines pass but 2 of 6 variants
      drop the class word; the card reader's own field reads are what refuse them. The located level box and each variant's read of it
      now print as shape, level and whether the parser settles it. — gate: `cargo nextest run -p d2rmm-agent --lib ocr_check`
- [x] T10 — **Waiting**: T9. **[R14]** The pinning tests for the point the answers say must change (screen order in
      `read_screen`, the list-marker comparison, the boxes of `layout`, the file's words), written first and green on the
      unchanged code, with values measured on the prints or on drawn fixtures; never a change to a non-test line to kill a
      mutant. — gate:
      `cargo nextest run -p d2rmm-agent-domain --lib` and `cargo nextest run -p d2rmm-agent-core --lib`
- [x] T11a — **[R14]** the list marker: `character_screen.rs` and `anchors.rs` accept the whole two-word label within the vocabulary
      distance (`is_near_word`), so the engine's "CRIAR Neve" for the button is the marker; "CRIAR" or "Neve" alone is not. The T10 pins
      are flipped in the same commit; 945 domain and core tests pass, the English ones unchanged. Real-print proof: CI `ocr-real` and
      `ocr-variations` (counts in the PR). — gate: `cargo nextest run -p d2rmm-agent-domain -p d2rmm-agent-core --lib`
- [x] T12a — **[R14]** pins before the dimmed-column change (b1, orchestrator's decision): a column the engine reads blank while dim gives a
      popup and no card today; the same text read bright gives its two cards. They pass on the unchanged code. — gate:
      `cargo nextest run -p d2rmm-agent-core --lib screen_reader`
- [x] T12b — REVERTED (see T12d). **[R14]** b1: a popup open over a card column that gave no card (or refused one) is read once more with the column lifted
      (`screen_reader.rs`, the diagnostic lift of `ocr-variations` moved into the reader) and its cards are taken only under the new
      `Agreement::Unanimous` rule (`character_screen.rs`: every reading that read anything agrees on name, level, class and title; an unread
      title still refuses). Bright frames and popups whose cards were read take the path they took. T12a's pin flips; new pins for the
      lifted path, a column too dark to lift, a lifted misread, a blank lifted title, and the domain rule. Real-print proof: CI. — gate:
      `cargo nextest run -p d2rmm-agent-domain -p d2rmm-agent-core --lib`
- [x] T12c — fourth `ocr-real` run (46349348004, 60164276): `maintainer-select-pt-screen.png` PASS (T11a), the 19 older prints PASS, the pt popup print
      unchanged (class-unread on both cards, so the lifted pass did not take its cards). The lifted column's own reading, level lines and fields
      and the title line of each card now print per variant as shapes and fixed words, so the log shows what the lift reads and why it is
      refused. — gate: `cargo nextest run -p d2rmm-agent --lib ocr_check`
- [x] T12d — b1 did not carry the pt popup print (`ocr-real` run 46351000223, e1b7daae): the lifted column reads both cards `title-unread` (no
      variant of card 0's title line reads Matriarca) and card 0's class word is not read in 5 of 6 lifted line variants; the unlifted reading is
      `class-unread` on both. T12b is taken back with `git revert` (no history rewritten): the domain's `Agreement` rule and the reader's second
      lifted pass go; T11a and the diagnostics stay, the lift diagnostic now uses the `ocr-variations` lift. Adds the name field's counts under
      the dimmed popup (variants that read something, that settle, and the distance to the bright frame's name; never the name). —
      gate: `cargo nextest run -p d2rmm-agent-domain -p d2rmm-agent-core --lib && cargo nextest run -p d2rmm-agent --lib ocr_check`
- [x] T13a — **[R14]** pins before the round-glyph rule: a card's name settles by majority whatever glyph the dissenting variants misread (the `o@6` class
      of the real prints: the last `o` of a name read as `g`, `b`, `e` or `q`); two differing variants do not settle. Pass on the unchanged code. —
      gate: `cargo nextest run -p d2rmm-agent-domain --lib character_screen`
- [x] T13b — **[R14]** the round-glyph rule (`character_screen.rs`, `name_or_reason`): a name a variant reads differently by exactly one round glyph
      (`o`, `0`, `e`, `g`, `b`, `q`) for another is refused as `name-disagree` instead of settling by majority; any other dissent settles as before.
      Aim: the 19 extra wrong of the two pt-BR prints (and the 45 older ones of this class) become refusals. Acceptance (orchestrator): `ocr-real`
      19 old PASS; `ocr-variations` wrong at most 45 and correct at least 5727, with the table per print before and after. T13a's pins flip. —
      gate: `cargo nextest run -p d2rmm-agent-domain -p d2rmm-agent-core --lib`, CI
- [x] T13c — **[R14]** the round-glyph rule refuses only when **two or more** readings dissent by one round glyph (`name_or_reason`); one
      isolated variant follows the majority as before. Reason: T13b's first run left `ocr.variations.correct` at 5725 (floor 5727), the
      refusals of isolated variants costing correct reads. Pins: 1 rival settles, 2 rivals refuse. Acceptance (orchestrator): correct at
      least 5727, wrong at most 45, table per print. — gate: `cargo nextest run -p d2rmm-agent-domain -p d2rmm-agent-core --lib`, CI
- [x] T13d — **[R14]** intermediate round-glyph rule (`name_or_reason`): refuse when two or more readings dissent by one round glyph, **or** one
      does and the settled spelling has at most two agreeing readings (leads by a single one); one dissent against three or more
      agreeing readings follows the majority. Reason: T13c's run (`ee8273af`) gave correct 5767, wrong 46 (ceiling 45). Pins: 2 vs 1 refuses,
      3 vs 1 settles, 3 vs 2 refuses. Acceptance (orchestrator): correct at least 5727, wrong at most 45, 19 old PASS, table per print.
      Last attempt before the maintainer (rule 11). — gate: `cargo nextest run -p d2rmm-agent-domain -p d2rmm-agent-core --lib`, CI
- [ ] T11 — **Waiting**: T10. **[R14]** The fix, in a separate commit: the words of `resources/lang/pt-BR.json` the prints show
      (level word, the observed classes and titles, popup and tab words), pinned by `language_pack.rs`'s test of the shipped
      file; and, only if Q1 says so, the list marker's tolerance (the same rule the HUD marker has, `begins_with`) or a
      wider region, in `character_screen.rs`, `anchors.rs` or `layout.rs`. A fix that needs a `phrases` key or any
      `packages/contracts` change stops here and is reported (spec, Out of scope). Rule 14 proof in the PR: `ocr-real` green on
      every print (English and the two pt-BR), `ocr-variations` not regressing on its ratchet, before and after counts, and the
      runtime of the slowest shard. — gate:
      `cargo nextest run -p d2rmm-agent-domain -p d2rmm-agent-core -p d2rmm-agent-adapters --lib && cargo nextest run -p d2rmm-agent --lib language_pack ocr_check`
      then CI `ocr-real` and `ocr-variations` green
- [ ] T11b — **Waiting**: T9 (decided with the first `ocr-real` run on the prints, not before). **[R14]** `ScreenReader::anchor_counts`
      (`core/src/screen_reader.rs`) asks the reader's fallback pack too, so the cards and popup options of a pt-BR print are
      counted with the shipped reader and `ocr-check` no longer needs a Brazilian-own reader for them. Pinning test first (the
      blind count `cards found 0` pinned in `ocr_check`'s tests), then the change in its own commit; rule-14 proof as T11. —
      gate: `cargo nextest run -p d2rmm-agent-core --lib screen_reader && cargo nextest run -p d2rmm-agent --lib ocr_check`
- [ ] T12 — **Waiting**: T11. Survivors and the nightly: a survivor in a reading module is killed only by a test that pins
      the current behaviour at the mutated point with values from the prints or the drawn fixtures; a mutant no test can
      tell apart is excluded in `.cargo/mutants.toml` with `file:line`, reason and an `Evidence:` line. Mutation runs in the
      nightly only; no gate here runs it. — gate:
      `cargo nextest run -p d2rmm-agent-domain -p d2rmm-agent-core --lib`
- [ ] T13 — **Waiting**: T11 released in a staging build and the maintainer's pt-BR client. The check on staging from an empty
      database (PBS-08, lessons 2026-11-24): a new account on staging with an empty database, the agent paired, the pt-BR game
      at the selection screen, and the characters listed on the site, in window and full screen; the result (spans
      `agent.vision.read` read `character_select`) is written to the phase `decisions.md`. The maintainer runs it (their
      pt-BR game; staging bots cannot read a screen). — gate: the maintainer's confirmation in chat

## Order and sizes

T1 → T2 → T3 → (T4, T5 in parallel) → T6 → T7; the push of Part 1 ends with a compact report. T8 is the maintainer's;
T9 → T10 → T11 → T12 follow it, T13 last.

## Part 3 — the popup print (decision 6, b2)

- [x] T14 — **[R14]** b2 (maintainer, "6. b2 recomendado", phase `decisions.md`): under the open difficulty popup a card refused for its
      class, level or title but whose name settles takes those fields, and the popup's difficulties when it is the selected card, from the
      card of the same name (one only, compared in upper case) that a bright list frame showed earlier in the session; no such card keeps it
      refused. `character_screen.rs` (`Reading::popup_names`, `inherit_known`; `read_screen` only records the names), `screen_reader.rs`
      (the list cards are remembered, forgotten on a game or the automap), `ocr_check` and `ocr_variations` (a popup print is read after
      its session's list print; each variation sees that list's cards and no card an earlier variation settled). Pins first (`4bdbac63`),
      flipped here. Acceptance (orchestrator): `ocr-real` `maintainer-select-pt-difficulty.png` PASS and the other 40 as before;
      `ocr-variations` correct at least 5761, wrong at most 40. — gate: `cargo nextest run -p d2rmm-agent-domain -p d2rmm-agent-core --lib`, CI
