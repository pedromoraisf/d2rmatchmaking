# Game-search screen reading — Design

Spec: `spec.md` · Scenarios: `acceptance.feature` · Tasks: `tasks.md` · Size: Complex · Rule 14 applies to every module below.

Everything here is **agent only** (`apps/agent/src-tauri`). No route, no contract, no site change. The one thing that
touches `packages/contracts` (the remote-configuration schema) is a task that waits for `room-list` (PR #225).

## What exists today (read in the code of `origin/phase/F3`)

- `ScreenReader` (`core/src/screen_reader.rs`, a reading module) implements `FrameReader::read_with(frame, config) →
FrameReading`. It reads the markers of the character selection screen, the game and the automap with the pack's words
  (`LanguagePack`, English with the pt-BR file as `fallback`), tracks the HUD, automap and "Create New" boxes
  (`hud_track.rs`) and reports `Screen::Unknown` for anything else. The fallback pack is asked every `SECOND_PACK_EVERY`
  (5th) unknown frame in a row.
- `Screen` (`domain/src/presence.rs`) is `Unknown | CharacterSelect | InGame | AutomapOpen`. `adapters/src/http/translate.rs`
  maps it to the heartbeat's `screen` wire enum, which `packages/contracts/src/http/common.ts` closes at the same four values.
- Regions are `PanelBox`es relative to the reference client (`domain/src/layout.rs`), resolved to the frame; a configured
  region reads no more pixels than the built-in one (`configured_or`, RCF-05).
- The gates: `ocr-real` runs `ocr-check.exe` on the encrypted archive (`src/ocr_check.rs`, `examples/ocr-check.rs`);
  `ocr-variations` makes about 500 seeded variants per print and classifies each as correct, refused or wrong
  (`src/ocr_variations/`); the ratchet metrics `ocr.variations.correct` and `ocr.variations.wrong` read the merged JSON.
- Drawn fixtures: `xtask draw-fixture screens | characters | …` draws a PNG and a sidecar `<png>.json` of the text of each
  region; the headless agent (`adapters/examples/headless.rs`, feature `fixture-read`) reads the sidecar as the OCR text.

## The decision: a separate reader, consulted only for frames no other screen claimed

The game-search screen is **not** a fifth value of `Screen`, and `screen_reader.rs` keeps its non-test lines.

1. A new type `GameSearchReader` (core) reads a frame **after** `ScreenReader` has said `Unknown` for it. A frame that is
   the selection screen, the game or the automap is never offered to it, so GSR-09's first clause (no more calls than
   today for the known screens) holds by construction, and GSR-13 (no regression of the existing reading) has its
   strongest form: the existing reader is not edited.
2. Its result, `GameSearchReading`, is a value in memory, held by the screen watcher (`core/src/watch_screen.rs`, not a
   reading module) for the look it was read in. It is **not** a `FrameReading` field, not a heartbeat value and not an
   observation: GSR-06 is true because nothing downstream accepts it, and a source rule keeps it so (below).
3. F4 adds what it needs: a port that hands the held reading to a sender, and the `screen` wire value if the site wants it.
   Both are F4's, with their contract change.

This resolves the spec's question 1 without a `Screen::GameSearch` variant: the exhaustive `match`es on `Screen`
(`vision_words` in `screen_reader.rs`, `translate.rs`, `watch_screen.rs`) stay as they are.

## Modules and the crate they live in

No new crate (every crate added to the agent runs `cargo deny` and a security read; none is needed). Pure logic goes in
the domain, the reading that calls the OCR port in core, as the Party panel does.

| Module                                    | Crate and layer      | What it holds                                                                                                                                                                                                                                                                                                                                                                   | Reading module? |
| ----------------------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| `domain/src/game_search.rs`               | `d2rmm-agent-domain` | The types (`GameRow`, `PlayerCount`, `JoinAnswer`, `GameSearchReading`, `Refusal`), the **row parser** (a line's text → name and count, or a refusal), the **answer classifier** (a dialog's text → `DoesNotExist`, `Full`, `Other`, or nothing), the tie of details to a row, the recognition rule (which markers must be found together). No I/O, no clock, no contract type. | yes             |
| `domain/src/game_search_layout.rs`        | `d2rmm-agent-domain` | The regions of the screen as `PanelBox`es (list column, header band, details panel, answer dialog), built on `layout::PanelBox` and `Anchor` (public) so `layout.rs` is not edited; `configured_or` for the remote overrides.                                                                                                                                                   | yes             |
| `core/src/game_search_reader.rs`          | `d2rmm-agent-core`   | `GameSearchReader`: the OCR calls through `TextReader`, the search/track of the header marker (its own small tracker: `hud_track::Tracker` is tied to `layout::ScreenRegion`, a reading module that is not edited), the call budget, both languages' words tried on one read (no second reader), the look's span. Pure over ports; no Tauri, no HTTP.                           | yes             |
| `core/src/watch_screen.rs`                | `d2rmm-agent-core`   | One call site: after `ScreenReader` says `Unknown`, ask `GameSearchReader`; hold the result in memory. Not a reading module (it holds no reading logic); its change is a small, tested dispatch.                                                                                                                                                                                | no              |
| `GameSearchWords` in `game_search.rs`     | `d2rmm-agent-domain` | The words (English and pt-BR): the tab, the count heading, the dialog's button and the two answer phrases, as data in the new module, not pack-file entries: the pack test pins `en.json` to the built-in pack, so a new key would edit `language.rs` and need the real-print proof (orchestrator's decision, batch 1). Pinned by unit tests and by the fixtures.               | no (data)       |
| `xtask/src/game_search_fixture.rs`        | `xtask`              | The drawn fixtures (below).                                                                                                                                                                                                                                                                                                                                                     | no              |
| `src/ocr_check.rs`, `src/ocr_variations/` | app crate (tooling)  | The print names, expectations and classification for the game-search prints (below).                                                                                                                                                                                                                                                                                            | no              |

`scripts/agent/reading-modules.json` gains `domain/src/game_search.rs`, `domain/src/game_search_layout.rs` and
`core/src/game_search_reader.rs`. That edit is **not a worker's**: the gate asks the maintainer before it, so the
orchestrator makes it with the first task that creates a module (T3), and a worker whose task seems to need it stops
(`screen-recognition` tasks, "Gate prompts"). Rule 14 then holds from the first commit of each module:

- **Pinning tests first.** T1 pins today's reading of every screen and today's call counts (the existing
  `the_steady_state_makes_no_more_ocr_calls…` tests in `party.rs` are the model) before any new line exists.
- **No non-test line of an existing reading module changes** (`anchors.rs`, `character_screen.rs`, `layout.rs`,
  `language.rs`, `vocabulary.rs`, `screen_reader.rs`, `remote_config.rs`). If a task finds it must, it stops and returns
  the task; the real-print proof (R14.2) is then needed and is the orchestrator's call. The only expected exception is
  `remote_config.rs` (below), which waits for the contracts anyway.
- **A survivor** in the new modules is killed by a test that pins the current behaviour with values from the real prints
  or drawn fixtures, never by changing a non-test line (R14.1); an indistinguishable mutant is excluded in
  `.cargo/mutants.toml` with `file:line`, reason and an `Evidence:` line (R14.3). `.cargo/mutants.toml` is the
  maintainer's file: the orchestrator edits it (gate prompt).

## Screen recognition (GSR-01, GSR-07, GSR-08)

`GameSearchReader::read(frame, config) → Option<GameSearchReading>` returns `None` for any frame it does not place.

1. **Supported size** first, with the same predicate the other screens use (`supported_size`): an unsupported size reads
   `None` without an OCR call (GSR-08).
2. **The header marker**: the screen's own words (the heading words of the list and the tab's word, from the pack) are
   searched in the **header band** of the client by their text, never by a fixed pixel box (lesson: "a fixed pixel box
   breaks across window and full screen"). Both words must be found, and each in its own line, so a frame that shows only
   one word the screen shares with another screen (for example the lobby's chat, or the selection screen's own
   "Create New") is not the game-search screen (GSR-01, the `game-search-only-words` fixture).
3. **The search rests**: while the marker is not found, the band is searched every `GAME_SEARCH_EVERY`-th look (default
   2, like `AUTOMAP_SEARCH_EVERY`), and once found the tracker reads only a padded box around it (`Tracker`), so a steady
   look does not pay the band again.
4. **Language**: the pack's words first, then the fallback pack every `SECOND_PACK_EVERY`-th unknown frame, and the
   reader that read last is asked first, exactly as `ScreenReader` does, so a pt-BR client pays the English words only
   once in a while. The two readers share nothing but the `TextReader`.
5. **Modes**: the regions are relative to the client (the list column hangs off the right or the centre as the prints
   will show), and the header is found by words, so windowed, borderless and full screen need no per-mode branch. The
   drawn fixtures use 1056 and 1080 high clients so the fixed boxes miss, as the screen fixtures do.

## Reading (GSR-02 to GSR-05, GSR-10)

- **Rows.** The list column is read once (lines with their boxes, as `readings_of` does for the Party panel); lines on the
  same baseline are one row; a row is a name and a count. `parse_row` accepts a row only when the name is a whole
  non-empty line and the count is a number from 1 to the game's limit (8) in the shape the prints show. Every other
  case is a `Refusal` with a fixed reason word (`name`, `count`, `shape`, `password`), never the text (GSR-12). A row cut by
  the list's edge (its box not wholly inside the column) is refused (GSR-05).
- **Consistency across variants.** Like the cards, a row is accepted only when the readings of the line's image variants
  agree on the count and on the name; two variants that disagree refuse the row. This is what makes "zero wrong" a
  property of the code rather than of the font; its thresholds are measured on the prints in batch 3, never guessed.
- **Selected game and details.** The selected row is the one the prints show as highlighted (sampled like the gold card
  border, never sent to the OCR); the details panel is read only when exactly one row is selected, and its text is tied to
  that row by an equal name when the panel repeats it, or refused. A frame with no selected row reads no details.
- **Answers.** The dialog is found by its frame marker (a fixed word of the dialog, from the pack) and read only while it
  is on screen; its text is compared with the pack's two phrases. `DoesNotExist` and `Full` need the phrase to match whole
  (diacritic-insensitive, as the vocabulary does for classes); `Other` is a recognised dialog that matches neither; a
  frame whose dialog marker is not found or whose text is unreadable is **no answer**, never `Other` (GSR-04, GSR-05).
- **Password.** Until the prints show what a password game looks like, `parse_row` refuses a row that has any extra mark
  beyond the two columns (reason `password`), an over-cautious rule that costs a refused row, never a wrong one. Batch 3
  replaces the guess with the print's actual mark, or records that the screen shows none (GSR-10, ADR 040 item 7).
- **Nothing scrolls.** The agent reads what is on screen at each look (ADR 010).

## The words, regions and the remote configuration

- **Now**: the words are `GameSearchWords` in `game_search.rs` and the boxes in `game_search_layout.rs`, with built-in values; unit tests pin them (and the fixtures draw the same words). A word or a box the prints do not confirm is a draft until batch 3: the words are data and `ocr-real` is the proof.
- **Remote configuration (T15, done)**: the configuration (`docs/engineering/remote-config.md`) may override the list region and
  the words: `regions.gameSearchList` (a region) and, per language, the phrases `gameSearchTab`, `gameSearchPlayers`,
  `gameSearchOk`, `gameSearchMissing` and `gameSearchFull` (1 to 40 characters from the allowed set). Contracts first (rule 2):
  the `AgentConfig` Zod schema, its JSON Schema and `openapi.json` (only the `/v1/agents/config` block; `asyncapi.json` is
  unchanged), then the agent's generated contract, the API's range tests, `FIELDS` (21 to 32), `Words`, `Regions`, the wire
  reader and `Effective`. A configured region reads no more pixels than the built-in column (the same integer rule as
  `layout.rs`, written in `game_search_layout.rs` so that reading module is not edited). Two configured answers too close to
  tell apart, or a tab and a heading that read alike, are ignored together (`GameSearchWords::configured`): a configuration
  cannot make the reader read one answer as the other. `GameSearchReader::read_with(frame, config)` takes the configuration;
  the screen loop passes the one in force at each look. The served `agent-config.json` still holds only the agent defaults.

## The OCR budget (GSR-09, NFR-02)

Calls are `TextReader` calls (one `readings_of` over an area is one call per image variant; the unit is the area, as the
Party tests count it). Today's counts are pinned by T1, the new ones by T6, in the same style as
`the_steady_state_makes_no_more_ocr_calls_than_before_the_wide_area`:

| Frame                                               | Calls today | Calls with this feature   | Why                                                                                                  |
| --------------------------------------------------- | ----------- | ------------------------- | ---------------------------------------------------------------------------------------------------- |
| Selection screen, game, automap                     | N (pinned)  | **N** (unchanged)         | `GameSearchReader` is not asked: `ScreenReader` claimed the frame                                    |
| A frame no marker places, a search look             | M (pinned)  | **M + 1**, every 2nd look | one read of the header band; the other looks of the pair add nothing                                 |
| A frame no marker places, a resting look            | M           | **M**                     | the search rests (`GAME_SEARCH_EVERY`)                                                               |
| Game-search screen, steady, no selection, no dialog | M           | **M + 2**                 | the tracked marker box, the list column                                                              |
| Game-search screen, steady, a game selected         | M           | **M + 3**                 | + the details panel                                                                                  |
| Game-search screen with the answer dialog           | M           | **M + 3**                 | the marker, the list column, the dialog; the details are not read while the dialog covers the screen |
| Unsupported client size                             | 0           | **0**                     | no OCR before the size is checked                                                                    |

M and N are the counts T1 measures, never a guess. The budget is a ceiling: a test fails when a count rises, and raising
a ceiling is a decision in `decisions.md`, never an edit to the test. NFR-02's 2 % CPU is held by the count (the
cadence is untouched: `cadence.lookIntervalMs` stays at 1000 ms and its floor is the reference's). `ocr-variations`
carries a per-print time budget of 20 minutes already (lesson: a print costs 5 to 16 runner minutes; the cap is 120
across 8 shards): the game-search prints are counted against it in T12, and a number of prints that would break the
cap is a question to the orchestrator, not a silent reduction of variants.

## Nothing is sent, and no name is kept (GSR-06, GSR-12)

- **A source rule** (`scripts/test/agent-source-rules.test.mjs`, a new test next to the existing ones) fails when:
  `game_search*` is imported from `adapters/`, from `main.rs`/`src/app.rs`, from `http/` or `translate.rs`; the
  generated contract module names it; `GameSearchReading` or `GameRow` appears in `core/src/messages.rs`
  (`FrameReading`, the observation types) or in `ports.rs`'s gateway trait; or the gateway gains a method whose name or
  argument mentions `game_search`, `game_row` or `spotted`. The model is the AHM-03 test on the generated contract
  imports. Its own test plants a fixture file that violates each condition and expects a failure.
- **The wire stays closed**: `translate.rs`'s test of every `Screen` value (it lists the four) and the existing contract
  drift check already fail if a fifth value appears; no change is needed, which is the point.
- **Spans**: the existing `agent.vision.read` rule (`agent-vision-span-rules.test.mjs`: never a coordinate, a text or a
  pixel) is extended to the new reader's span, which carries `vision.screen = game_search` and counts only
  (`game_search.rows_read`, `game_search.rows_refused`, `game_search.answer` ∈ {`none`, `missing`, `full`, `other`}).
  `ADR 037`: never a game name.
- **Memory only**: `GameSearchReading` is not `Serialize`, has no `Debug` that prints a name (`Debug` prints counts), and
  is dropped with the look; the rule that a name never reaches a log is a unit test over its `Debug` and the reader's
  tracing events.
- **The headless line**: the example prints `{"code":"reading","screen":"game_search","rows":6,"refused":1,"selected":true,
"answer":"none"}` per look **only** under `fixture-read`; a test pins its keys (counts and fixed words) and a source rule
  keeps `fixture-read` out of the production features. The scenarios read it; no name is in it.

## Drawn fixtures (T2, T8)

`cargo run -p xtask -- draw-fixture game-search` writes, to `apps/agent/fixtures/game-search/`, each PNG and its sidecar
`<png>.json` (the text of each region, as the other fixtures), with an openly licensed font. **No capture is used or
committed**: the screen is drawn from the layout the spec states, not from any print (`scripts/check-images.mjs` checks
every committed image). The set, in English and pt-BR (the pt-BR words are the pack's draft words until the prints):

`game-search-window`, `game-search-fullscreen`, `game-search-pt-br-window`, `game-search-pt-br-fullscreen` (the screen with
a list), `game-search-list` (six rows, counts 1 to 8), `game-search-selected` (a row highlighted with a details panel),
`game-search-details-ambiguous` (two highlighted rows), `game-search-answer-missing`, `-full`, `-other`, `-pt-br-full`,
`-blurred` (a dialog whose text no variant reads), `game-search-low-contrast`, `game-search-covered-by-popup`,
`game-search-unsupported-size`, `game-search-only-words` (the header's words without the list), and
`game-search-impossible-count` (a row whose count is 9).

Drawn rows use made-up names built from words that are not anyone's game (`Drawn 01`…), so the fixtures hold no real
player's data and the names are safe in test output. A fixture is an input the production code accepts (lesson): each is
checked by the reader before it is committed. `xtask` tests pin that the fixtures reproduce byte for byte
(`screen_fixture_is_reproducible.rs` is the model) and that every glyph of the words has an outline in the fixture font
(PBS-06 is the model for the pt-BR accents).

**What drawn fixtures cannot prove**: that the real client says these words, draws the columns here, or that the real
font reads. That is the prints' job (batch 3) and is why every requirement that depends on it says "after prints".

## The gates learn the prints (GSR-11, GSR-13)

- **Names.** The prints are named `maintainer-gamesearch-<lang>-<mode>-<case>.png` (`lang` ∈ `en`, `pt`; `mode` ∈ `window`,
  `full`; `case` ∈ `list-top`, `list-scrolled`, `selected`, `answer-missing`, `answer-full`, `answer-other`, …). The pattern
  is how `generated_name_of` and the `maintainer-automap-` / `maintainer-chat-` prefixes work today: the five fixed
  `SCREENSHOTS` stay required, and a print that matches the pattern is **optional**, so the archive without them passes
  today and with them is held to their expectations.
- **Expectations.** What a print must read cannot be committed (strangers' game names). Default: the maintainer adds
  `maintainer-gamesearch-expected.json` **inside the encrypted archive** (rows: name and count; the selected row; the answer
  outcome per print). `ocr-check` reads it from the folder it is given. Absent, the check is **counts only**: at least one
  row, every count in range, the answer outcome is one of the fixed words, and the diagnostics say which. Present, a row
  read as another, a missed row of the file and a wrong outcome are each a failure; a refused row is a failure of a
  `ocr-real` print and a refusal in `ocr-variations`. The expected file's contents are never printed (the Actions log is
  public); the output is counts (`rows 6/6, refused 0, wrong 0`).
- **`ocr-check`**: a `GameSearchExpectation` and `check_game_search(print, expected, reading)` next to
  `select_expectation`; `scripts/agent/ocr-check.mjs` keeps `SCREENSHOTS` and gains the optional-name rule (its test,
  `agent-ocr-check.test.mjs`, pins that a missing optional print is not a problem and a missing fixed one still is).
- **`ocr-variations`**: `outcome.rs` gains `classify_game_search` (correct / refused / wrong), counted in the same
  `supported` totals; `run.rs` reads a game-search print with `GameSearchReader` after `ScreenReader`. The 10 scale
  heights and the families apply as for the other prints. Variations an unsupported size are `unsupported-size` as today.
- **The ratchet.** `.quality-baseline.json` is the maintainer's (rule 4). After the first green run of the new prints on the
  phase branch the orchestrator shows the numbers and the maintainer adds the metrics `ocr.gamesearch.correct` (floor) and
  `ocr.gamesearch.wrong` (ceiling 0) reading new pointers (`/gameSearch/correct`, `/gameSearch/wrong`) of the same
  `ocr-variations.json` (the report's separate `gameSearch` section, merged across shards; the existing `supported` totals do
  not include the game-search prints), or tells how else (brief input 4). The worker adds the **pointers' data** to the report in T12
  (so the JSON carries `gameSearch`) but never edits the baseline.
- **`ocr-real` and `ocr-variations` run in CI only** (Windows); the worker pushes and the orchestrator reads the result and
  writes the before and after counts of the existing prints into the PR (GSR-13).

## Risks

| Risk                                                                                       | Handling                                                                                                                                                                                                                                     |
| ------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The drawn layout is not the game's: the real screen's columns, header and selection differ | Batch 1 and 2 build the mechanism (parser, classifier, tracker, budget, fixtures, plumbing); every region and word is a draft until the prints settle it; batch 3 is the tuning, with the proof in CI. The spec marks each as "after prints" |
| More rows or answers than the brief names                                                  | A named outcome only when a print shows it (spec question 4); everything else is "other" or refused                                                                                                                                          |
| A password game appears in the list (ADR 040 item 7)                                       | A row with an unknown extra mark is refused now; batch 3 settles it from the prints                                                                                                                                                          |
| `ocr-variations` over its time cap                                                         | Counted in T12; more prints than the cap allows is a question, not a cut of variants                                                                                                                                                         |
| The remote-config fields wait on PR #225                                                   | T15 waits; the reader runs on built-in values without it                                                                                                                                                                                     |
| Names of strangers' games leaking into a log or a failure message                          | GSR-12: counts and fixed words only, a unit test over `Debug` and tracing, the source rule, no expected file outside the archive                                                                                                             |

## Batches

1. **Batch 1 — the mechanism on drawn fixtures** (T1 to T7): pinning tests, the drawn fixtures, the domain types and parser,
   the layout, the reader with its budget, the wiring, the source rule.
2. **Batch 2 — the plumbing and the scenarios** (T8 to T14): the pack words, the headless line and the steps, the ocr tooling
   with optional print names, the extended span and `Debug` rules, the whole-repo sensors.
3. **Batch 3 — waits for the prints** (T15 to T19): the remote-config fields (also waits for #225), tuning of regions,
   words and thresholds against the real prints (`ocr-real` in CI), the password finding, the fields of the details, the
   ratchet numbers.

## Corrections from the real prints (T16, 2026-11-30)

The first `ocr-real` runs on the maintainer's 20 game-search prints (1920x1045 window, 1920x1080 full screen, English and
Portuguese) showed that parts of this design were drawn from the spec and not from the game. They are corrected in stages, each
with its own CI run; this section says what the prints showed and what each stage changes.

| Drawn here                                                       | The prints show                                                                                                                                                                                   | Stage                                           |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| The list sits at the centre; the header band is full width       | The list is at the right of the client (x 1195 to 1490 of 1920); the tab strip is at y 58 to 72, the list headings at y 215 to 233 and the right-hand panel's tabs below them                     | 1: the header band is a right-anchored box      |
| The tab and the heading are lines of their own                   | The engine reads the small-caps glyphs (O drawn as a crossed circle, J as a bar) and adds stray marks: "Join Game" comes back as 13 characters                                                    | 1: tolerant match in the game-search matcher    |
| The dialog is read when its button "OK" is seen in the list read | The button is read on none of the prints, and the message sits at the centre of the client, outside the list column. A modal answer also hides the header, so no marker is found while it is open | 2: the dialog's band is read on its own         |
| A row is "Name n/8"                                              | The row's line is the name; the player count is a lone digit at x about 1455, between an icon and a status dot, and is read on none of the prints                                                 | 4: a narrow crop of the count column            |
| The details panel repeats the selected game's name               | It shows Elapsed Time, Level Restrictions, Item Spacing and Description, and never the name                                                                                                       | 5: the details fields, tied by the selected row |

**Read budget (stage 2).** A frame no marker places costs two reads on every second look (the header band, then the dialog's
band), where it cost one: a modal answer hides the header, so the answer is looked for without the marker. Only the two named
outcomes (full, does not exist) are an answer then, each as a phrase with at most one edit and a few stray characters; `Other`
needs the screen. A placed screen costs what it cost. The read area stays smaller than the old list column (the two bands are
about 160 000 and 80 000 pixels).

The answer is keyed on the part of the sentence that is its own (`is full` / `está cheio`, `no longer available` / `mais disponível`; the real "missing" dialog says "This game is no longer available to join. Please try joining another game.", read from the masked words of the print), looked
for inside a sentence of up to 40 letters, with one edit at most, because the prints show the "does not exist" message as two
longer lines (33 and 16 characters) and nobody has the sentence at hand. Those parts are not remote-configurable.

**Rows, stage 3 (names).** The list is a right-anchored box (x 1180 to 1500 at 1920x1045, from y 238): the names start at x 1199
to 1231, the count is a lone digit at x about 1455 and the engine reads it as a line on none of the prints. A row is therefore a
name alone (`GameRow::named`, count unknown) or a name with its count when a cell is read (`n` or `n/8`); the count's own read
is stage 4. **Read budget (placed screen):** the dialog's button is never read, so the dialog's band is read on every look at
the screen: a steady look at the list costs 3 reads (the tracked marker, the list, the dialog's band), 4 with a selected game
(the details panel), 3 with the dialog (no details). The unplaced frame costs 2 on every second look, as stage 2 says. The
drawn fixtures use the prints' own geometry: the list at the right, the row pitch of 27 px, the count as a lone digit.

**Why the dialog's band is read on every look at the screen (ORQ019, accepted 2026-11-30).** The dialog's button "OK" is read on
none of the prints, so no read of the list can tell that the dialog is there; and the dialog's answer decides what happens next
in the join flow, so a look that misses it costs more than one more read. The span of a look (`agent.vision.game_search`)
records how many reads the look asked of the engine (`game_search.reads`, a count), so the budget is observable in telemetry
and not only in tests: 3 on a steady look at the list, 4 with a selected game, 3 with the dialog, 2 on an unplaced search look.

**Agreement between variants (stage 3, after the ocr-real of 05da02dd).** The engine reads a small-caps name a little differently
in each of its six variants, and puts the left edge of a name 1199 to 1209 from one variant to the next. So: the grid tolerance
is 8 px of the reference (not 4); a row's name is the one most variants read (read twice or more and strictly more than any other,
or the only one read); a count is kept only when every variant that read one agrees; the list is covered only when every
variant of it is (one variant that sees an off-grid line is noise); a line of one or two letters or digits is a mark, not a row,
and covers nothing. A row whose name no variant wins is refused (`Disagree`), never guessed.

**Details (stage 5, decision of the orchestrator ORQ020).** The panel on the prints shows Elapsed Time, Level Restrictions, Item
Spacing and Description and never the game's name, and it is empty when no game is selected. The tie "the details belong to the
selected row" is by co-occurrence: the reading ties the details to the index of the one selected row when the panel shows at least
two of the language's labels in the same frame (`details_filled`); two selected rows, or none, read no details. The drawn
`game-search-selected` fixture follows the real layout (the panel shows the four fields and no name) and the acceptance step
checks the fixture the same way: one marked row, the panel's labels, no name in the panel. The labels of the Portuguese panel are
drafts until a print shows them (the diagnostics print the panel's words). The scenario's text is unchanged.

**The count (stage 4, decision of the orchestrator ORQ020, 2026-11-30).** The count's digit is read as text on none of the prints,
not even in a narrow crop of its own (the count column returned no line in any variant). GSR-02 reads a row only when its name
and its count both read, so a name alone is **refused** (`Count`), and the list-top and list-scrolled prints fail until the count
reads. The conservative path is to read the digit by its **pixels** (ADR 010 allows pixels): templates of the digits 1 to 8 in the
list's font, measured from the prints through the diagnostics (the count cell printed as characters, a public number and no
name), matched by correlation in the count column, refused when the best template does not beat the second by a margin. At most
three rounds of `ocr-real`; if the agreement does not close, the numbers go to the orchestrator and the maintainer decides.

**Result of the three rounds (stages 4 and 5, 2026-11-30).** The count is read by its pixels: seven templates (the digits 1 to 7,
measured from the count cells the diagnostics printed as characters; the digit has the same size at 1920x1045 and 1920x1080) matched
by normalised correlation anywhere in the count column, accepted at 0.80 and 0.08 above the second digit, refused otherwise; the
digit 8 was on no print and has no template, so a row that shows one is refused. The selected row is the one between the two far
lighter pixel rows of its frame (mean luminance 164 to 171 against a median of 21 to 35, 25 to 26 px apart); its name sits about
14 px to the right of the grid, so a row inside the one frame is exempt from the grid rules (never a cut name, never a cover). With
that, 39 of the 41 prints of `ocr-real` passed at `3d66d846`; the two that did not were a selected row's indented name and the pt-BR
popup print of the select screen. The first was fixed by the framed-row exemption: at `866c9c0f` and `14890a5f` 40 of the 41 pass (the 20
game-search prints and the 19 old ones), and the one that fails is the pt-BR popup print of the select screen (#243, not this feature). The diagnostics that printed the count cells and the rows' lightness are gone.
