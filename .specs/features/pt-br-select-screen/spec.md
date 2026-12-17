# pt-BR selection screen — Specification

**Phase**: F3 (covered by the brief's approval, ADR 029) · **Size**: Small (no `design.md`: every change stays inside the
agent's layers and no contract moves) · **Security review**: no (reading logic and tests only; no new route, no new
capture, no input to the game)

## Problem

With the game in pt-BR the agent never recognises the character selection screen: the window says "Tela: não
reconhecida" in windowed, borderless and full-screen modes, so no card is read and a new player cannot add a character
(incident `docs/engineering/incidents/2026-11-24-pt-br-selection-screen.md`, brief first exit criterion). English works.

## Measured cause, as far as code and drawn fixtures can show it

Everything below was read in the code of `origin/phase/F3` and run on drawn fixtures; no real pt-BR selection print was
available (brief input 7 is not delivered), so the last step of the cause is **not** settled yet.

**What the code settles**

1. **The mechanism for a pt-BR client exists in production and works for two of three screens.** The agent reads with
   `language_pack::shipped()` (`apps/agent/src-tauri/src/main.rs:110`, `src/language_pack.rs:27`): the English pack with
   the pt-BR file `resources/lang/pt-BR.json` as `fallback`. `ScreenReader::read_with`
   (`core/src/screen_reader.rs:287-320`) asks the second pack when the first reads `Unknown`. The field spans of the 25 hours
   before the incident read `in_game` and `automap` on the pt-BR client and never `character_select`: the in-game marker
   ("Vida:") and the automap marker ("Dificuldade:") are found through that fallback, so the fallback itself is not broken.
   A unit test already passes on a hand-written pt-BR sidecar through the same path
   (`core/src/screen_reader.rs:763`, `a_pt_br_client_reads_its_selection_screen_…_through_the_fallback_pack`).
2. **The selection screen has exactly two entry points, and both depend on pt-BR words nobody has seen on a real print of
   that screen.** `read_screen` (`domain/src/character_screen.rs:217`) returns `Unknown` unless the list marker is found
   or the popup is open (line 272: `if !list && !popup_title && popup.is_none()`):
   - the list marker is the pack's `createNew` word, "Criar novo" in `resources/lang/pt-BR.json`, found by **exact**
     comparison (`pack.is_word` or `pack.is_squashed_word`, `character_screen.rs:246` in the fixed box
     `ScreenRegion::CreateNew` `domain/src/layout.rs:259`, and `anchors.rs:285` in the wide `CreateNewArea`,
     `layout.rs:277`). The HUD and automap markers, which work on pt-BR, use `begins_with`, which tolerates edits
     (`language.rs:336`); the list marker tolerates none. One edit by the en-US OCR engine, a different casing of the
     words, or a label that is not exactly "Criar novo", reads the list as `Unknown`;
   - the popup is open only after the player opens it, so it cannot explain a list that is never read.
3. **The pt-BR words of the selection screen were never proved on a real selection print, and no gate could have proved
   them.** `real-prints.zip` holds an English selection screen only; commit `ddafd258` added the pt-BR words from other
   prints. And the tools that read real prints are English-only by construction:
   - `ocr-check` builds its screen reader with `LanguagePack::english()` (`src/ocr_check.rs:1075`) and expects the English
     cards (`MAINTAINER_CARDS`, `ocr_check.rs:614`, used at `ocr_check.rs:1026-1037`); a pt-BR selection print has no
     file name that `folder_screenshots` (`ocr_check.rs:590`) or `verdict` (`ocr_check.rs:1009`) knows ("has no check");
   - `ocr-variations` does the same (`src/ocr_variations/run.rs:141`, `outcome.rs:480-486`);
   - the headless agent behind the acceptance scenarios also reads with `LanguagePack::english()`
     (`adapters/examples/headless.rs:798-801`), so no scenario can show a pt-BR selection screen as "Character selection".
4. **Words that exist only on four classes and one title.** `pt-BR.json` holds 4 of the 8 class words (Amazona, Assassina,
   Necromante, Maga) and 1 of the 19 titles (Matriarca). Even when the list is recognised, a card of any other class or
   title is refused (`read_card`), so a pt-BR player with a Bárbaro, a Druida or a Paladino would still see no card.
   This is a second, certain gap, independent of the recognition.
5. **The remote configuration cannot carry the fix.** `phrases.<lang>.*` holds five keys only (`party`, `gameName`,
   `password`, `joinedGame`, `leftGame`; `domain/src/remote_config.rs:43-52`). The selection screen's words
   (`createNew`, the level word, classes, titles, popup words) come from the file shipped in the binary. Changing the
   served values cannot fix this; adding keys is a schema change in `packages/contracts`, held by `room-list`, and is out of
   scope (stated in the report).

**What the two prints must answer** (the last step of the cause; each answer is read from `ocr-real` diagnostics, counts
and fixed words only, never a name):

| #   | Question                                                                                                                           | Why it decides                                                |
| --- | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Q1  | What does the en-US engine return for the list button in windowed and full screen, and does it equal "Criar novo" (case, accents)? | A word fix in the file, or tolerance in the marker (rule 14)  |
| Q2  | Do the fixed `CreateNew` box and the `CreateNewArea` contain the button at the client heights of the prints?                       | Only if not: a region change (rule 14)                        |
| Q3  | What are the level word and the class and title words on the cards, and how does the engine read their accents?                    | `characterLevel`, `class*`, `title*` words of the file        |
| Q4  | Are the popup title and the three option words those of the file, and does the gold frame still mark the selected card?            | `selectDifficulty`, `difficulty*` words; the `selected` probe |
| Q5  | Does the print's tab strip read as "Online/Offline" (the words of the file)?                                                       | `is_tab_line` keeps the tab out of a card's name              |

How: `ocr-check` (task T4) learns the pt-BR prints and prints, per file, anchors found (cards, popup options) and per
region the shape of each read (a letter as `a`, a digit as `9`) as `ocr-check` already does for Party lines; the word of a
fixed label (Q1, Q4, Q5) prints in clear exactly as it does for the Party title today, a name or a level never does. One CI
run of `ocr-real` on the two prints answers Q1–Q5 (task T9).

Drawn fixtures cannot answer Q1–Q5: they are drawn with the words the file already holds, so they prove the wiring, the
glyph coverage and the geometry, never that the real client says those words.

## Requirements

- **PBS-01** — WHEN a pt-BR game client shows the character selection list THEN the agent SHALL recognise it as the
  character selection screen, in windowed, borderless and full-screen modes, with no game configuration.
- **PBS-02** — WHEN the recognised pt-BR selection list shows character cards THEN the agent SHALL read each complete card
  (name, class, level, title) with the pt-BR words, for every class and title the client can show, and SHALL refuse a card
  it cannot read completely rather than list it wrong.
- **PBS-03** — WHEN the "Selecionar dificuldade" popup is open on a pt-BR client THEN the agent SHALL read its options and
  set the unlocked difficulties of the selected card, as it does in English.
- **PBS-04** — The English selection screen, the popup, the in-game screen and the automap SHALL keep reading exactly as
  before: `ocr-real` green on every print and `ocr-variations` not regressing on its ratchet.
- **PBS-05** — The `ocr-check` and `ocr-variations` tools SHALL read a pt-BR selection print and a pt-BR popup print,
  named by language (`maintainer-select-pt-screen.png`, `maintainer-select-pt-difficulty.png`), with the pack the
  agent ships, and SHALL give each a PASS or FAIL against the cards the file expects, so a pt-BR selection screen can no
  longer pass the gates unseen.
- **PBS-06** — The drawn pt-BR selection fixtures SHALL be drawn by `xtask` with a font that has every glyph of every
  pt-BR word the agent compares (accents included), and SHALL be reproducible byte for byte; no game screenshot, blurred or
  not, enters the repository.
- **PBS-07** — The diagnostics of a pt-BR print SHALL print counts, fixed words of a label and the shape of other text,
  never a character name (the CI log is public; NFR-04); the class and level line prints as it does for the English prints.
- **PBS-08** — WHEN a player with a pt-BR client and no character saved opens the selection screen with the agent running
  THEN the site SHALL list the characters read, from an empty database; the check SHALL be repeated on staging from an
  empty database with a pt-BR client.

## Sources

| ID     | Source                                                                                                                                                                      |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PBS-01 | FR-02; incident 2026-11-24 (impact, cause 1); brief first exit criterion; ADR 010; `screen-recognition` SCR-05                                                              |
| PBS-02 | FR-02; incident 2026-11-24 (impact); `characters-reading` CHR-06 and CHR-08; AGENTS.md rule 14                                                                              |
| PBS-03 | FR-02, FR-09; `characters-reading` CHR-18; brief first exit criterion ("the popup open")                                                                                    |
| PBS-04 | FR-02; brief first exit criterion (`ocr-variations` not regressing); AGENTS.md rule 14; `screen-recognition` SCR-06                                                         |
| PBS-05 | Incident 2026-11-24 (action: `ocr-check` takes a pt-BR selection print; cause 1); lessons ("Agent reading": prove OCR on the real font)                                     |
| PBS-06 | Lessons ("Prove OCR on the real font with every glyph"); AGENTS.md "Never do" (no game screenshot); `scripts/check-images.mjs`; ADR 010                                     |
| PBS-07 | NFR-04; AGENTS.md rule 10; `ocr-protection`; `docs/engineering/telemetry.md`                                                                                                |
| PBS-08 | FR-02; incident 2026-11-24 (causes 2 and 3, action "every journey check starts from an empty database"); brief exit criterion "journeys are checked from an empty database" |

## Requirement Traceability

| Requirement ID | Story                     | Proof                                                                                                             |
| -------------- | ------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| PBS-01         | A pt-BR player is seen    | Rust unit tests on the drawn pt-BR fixtures + acceptance `@PBS-01` + `ocr-real` on the pt-BR print (CI, Windows)  |
| PBS-02         | A pt-BR player's cards    | Rust unit tests + acceptance `@PBS-02` + `ocr-real` and `ocr-variations` on the pt-BR print                       |
| PBS-03         | The popup sets difficulty | Rust unit tests + acceptance `@PBS-03` + `ocr-real` and `ocr-variations` on the pt-BR popup print                 |
| PBS-04         | Nothing regresses         | acceptance `@PBS-04` (English fixture) + `ocr-real` on every print + `ocr-variations` ratchet (counts in the PR)  |
| PBS-05         | The gates see pt-BR       | Rust unit tests of `ocr_check` and `ocr_variations` (verdict, expectations, pack) — agent tooling, not a scenario |
| PBS-06         | Fixtures are honest       | `xtask` tests (glyph coverage, reproducibility) + `scripts/check-images.mjs` — agent tooling, not a scenario      |
| PBS-07         | Public logs stay clean    | Rust unit tests on the diagnostics output — not a scenario                                                        |
| PBS-08         | A fresh pt-BR account     | acceptance `@PBS-08` (empty database, drawn fixture) + the staging check, maintainer's pt-BR client (task T13)    |

## Stories

- As a player with the game in pt-BR, I want the agent to see my character selection screen, so that my characters appear
  on the site and I can queue (PBS-01, PBS-02, PBS-08).
- As that player, I want the difficulty popup read too, so that my unlocked difficulties are right (PBS-03).
- As the maintainer, I want the real-print gates to read a pt-BR selection print, so that a pt-BR regression is caught
  before a player finds it (PBS-04, PBS-05).
- As a contributor, I want drawn fixtures with every pt-BR glyph and no game image in the repository, so that the public
  repository stays clean and the tests are honest (PBS-06, PBS-07).

## Out of scope

- The game-search screen and its pt-BR words (`game-search-reading`).
- A client language other than English and pt-BR; a third pack is a new feature (CHR-08 keeps one data file per language).
- Changing the remote configuration's schema or adding `phrases` keys (`packages/contracts` is held by `room-list`).
  Changing served **values** is allowed but cannot reach the selection screen's words (cause 5).
  Selection-screen phrases in the remote configuration are a follow-up after `room-list` releases `packages/contracts`, and
  only if Part 2's diagnosis says a phrase is the cause (orchestrator, 2026-11-28).
- Raising `.quality-baseline.json` after the pt-BR prints are in (the maintainer's decision, rule 4), the per-print
  budget of `ocr-variations`, and any change to the capture, the cascade or the OCR engine's language.
- Reading the screen of a client whose Windows has no en-US OCR language (unchanged: `NoOcrEngine`).

## Decisions (conservative defaults; marked **[see]** when the maintainer should look)

1. **File names of the pt-BR prints**: `maintainer-select-pt-screen.png` and `maintainer-select-pt-difficulty.png`, the
   `maintainer-<screen>-<language>-<rest>` shape already used by automap and chat prints (`en`, `pt`). The two files are
   optional for `ocr-check` (a folder with only the five English files still passes); present, they are required to PASS.
   **[see]** The maintainer names the prints in the zip; if the names differ, only the table in `ocr_check.rs` moves.
2. **Which pack the tools read with**: the English gate stays structurally what it was. `ocr-check` reads every English
   print with the plain English reader, as before (a print English cannot read is a regression the gate must report, never
   one the pt-BR words may rescue), and reads a Portuguese print (by file name) with `language_pack::shipped()`, the pack the
   agent ships, so the fallback mechanism is proved too. `ocr-variations` reads a pt-BR print with the pt-BR pack first and
   English as its fallback (the steady state of a pt-BR client, `prefers_fallback`), so a pt-BR print costs one OCR pass per
   variation like an English one, not two (see Cost); English prints keep the English reader. A test pins the choice of reader.
   The marker diagnostics of a pt-BR print print a line's text only when it equals a fixed UI word exactly, else its shape.
3. **Expected cards of the pt-BR prints**: unknown until the prints arrive. Part 1 wires the expectation as a table
   `(file → cards)` in `ocr_check.rs` holding the cards of the drawn fixtures; T9 replaces it with the cards the maintainer
   confirms. **[see]** Open question for the maintainer: names, classes, levels and titles on the two pt-BR prints (names
   are already public in `MAINTAINER_CARDS`; a new character's name goes in the table only with the maintainer's consent).
4. **The words of the file stay as they are in Part 1.** `resources/lang/pt-BR.json` changes only in Part 2, with the words
   the prints show; the 4 classes and 1 title it holds today are the only ones real-print-observed, and a class or title
   nobody has seen on a print is not added from memory (`language_pack.rs:63`, the existing rule of that file). The other
   four classes and 18 titles come from the maintainer's prints or from the maintainer. **[see]** If the prints show none
   of the four other classes, the maintainer is asked for their pt-BR names (PBS-02 cannot be met for those classes without a
   proof).
5. **A change to a non-test line of a reading module is Part 2 only.** If the cause is the exact comparison of the list
   marker (cause 2), the candidate is the same tolerance the HUD marker has, in `character_screen.rs` and `anchors.rs`;
   that is a reading-module change and waits for the prints and the rule-14 proof. Nothing in Part 1 touches a module of
   `scripts/agent/reading-modules.json`.
6. **The remote configuration is not used** (cause 5): no schema change is requested and none is needed for the file fix.
7. **`ocr-variations` cost** (lessons: 5–16 runner minutes per print against a 120-minute cap): see below.

## Cost of the added prints in `ocr-variations`

The workflow splits the sorted print list over 8 shards, one Windows job of 120 minutes each (`.github/workflows/ocr-real.yml`,
`ocr-variations-shard`), with a 20-minute budget per print (`PRINT_BUDGET_MINUTES`). `apps/agent/ocr-lab/README.md` counts 19
prints at 5–16 minutes each, so a shard holds at most 3 prints today (3 × 16 = 48 minutes worst case). Two more prints make
21: still at most 3 per shard, so the worst shard stays at **48 minutes** (3 × 16), well under 120, if each pt-BR print
costs as much as the English selection print (one pass per variation). Read with the English pack first, a pt-BR print
pays an extra English pass on every variation whose first reading is `Unknown`, which could take a print over its 20-minute
budget: that is why Decision 2 reads pt-BR prints pt-BR first. The `game-search-reading` prints (brief input 1) add more
prints to the same list; with both features' prints the list exceeds 24 and a shard holds 4 (4 × 16 = 64 minutes worst case,
still under 120 but over the per-shard 3-print assumption of the README). **[see]** The orchestrator should sum both
features' prints before the first PR that adds them; the README's "19 prints" sentence is updated with the final count
(a documentation edit, not a sensor change). The runtime is measured, not guessed, on the first CI run with the prints, and
reported with the before and after counts.
