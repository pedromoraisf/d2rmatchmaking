# Game-search screen reading — Specification

**Phase**: F3 (covered by the brief's approval, ADR 029) · **Size**: Complex (`design.md`) · **Security review**: yes (a new
reading of other players' data on screen; the rule that nothing is sent is a source rule) · **Rule 14**: every reading module
this feature adds is listed in `scripts/agent/reading-modules.json` · **Starts reading work**: when the maintainer's prints are
in the encrypted real-print archive (brief input 1); the spec, the drawn fixtures and the plumbing start now

## Problem

F4 ("rooms spotted in game", FR-34 to FR-36) lists games that other players made, seen on the D2R game-search screen. Before
F4 can send anything, the agent has to **read that screen correctly**: today it recognises the character selection screen,
the game and the automap, and reports every other frame as `Unknown`. This feature teaches the agent to recognise the
game-search screen and to read, **in the agent only**: the rows of the game list (name, player count), the selected game's
details and the game's answer to a join attempt (the game does not exist, is full, or another answer). It sends nothing: no
route, no observation kind, no heartbeat value. F4 only has to list what is read.

## Stories

- **A player browsing the game list is seen.** As a player with the agent running, when I open the game-search screen in
  my client, in English or Brazilian Portuguese, windowed, borderless or full screen, the agent knows which screen it is
  looking at, so F4 can ask it for the list.
- **The list is read right or not at all.** As the maintainer I want each game row the agent reads to be that game's name
  and that game's count, or to be refused. A wrong row would put a game on the site that does not exist, or someone else's
  name beside another game's count.
- **The agent learns the game's answer.** As the system, when the player tries to join a game and the game answers "does
  not exist" or "full", the agent reads which, so F4 can remove or mark the game on the site.
- **Nothing leaves the PC yet.** As a player I did not agree to anything new (ADR 040 asks for an opt-in in F4): until then
  the agent reads the screen for itself and sends nothing about it.

## Requirements

- **GSR-01** — WHEN a captured frame is the game-search screen, in an English or a Brazilian Portuguese client, in a window,
  borderless or full screen, THEN the agent SHALL recognise it as the game-search screen; any other frame SHALL read as it
  does today (the character selection screen, in game, automap, or `Unknown`), and a frame that shows only words the
  game-search screen shares with another screen SHALL NOT read as the game-search screen.
- **GSR-02** — WHEN the frame is the game-search screen THEN the agent SHALL read each visible row of the game list as the
  game's name and its player count, and a row SHALL be read only when its name and its count both read completely and its
  count is a number the game can show (never more than the game's player limit); a row with any field unread or
  inconsistent SHALL be refused whole, and the other rows SHALL still be read.
- **GSR-03** — WHEN one game of the list is selected THEN the agent SHALL read the selected game's details and SHALL tie them to
  the selected row; details that cannot be tied to exactly one row SHALL be refused, and a frame with no selected game SHALL
  read no details. **After the prints** (2026-11-30): the details panel shows four fields, _Elapsed Time_, _Level Restrictions_,
  _Item Spacing_ and _Description_, and it names no game and is empty when none is selected. The tie is therefore by
  co-occurrence: exactly one row of the list is selected and the panel shows its fields (at least two of its four labels) in the
  same frame; a panel that shows fields with no selected row, or with two, reads no details.
- **GSR-04** — WHEN the game answers a join attempt THEN the agent SHALL read the answer as one of three fixed outcomes: the
  game **does not exist**, the game is **full**, or **another answer**; an answer the agent cannot place SHALL be read as
  no answer, never as one of the three. The answer is read as an outcome, never as text.
- **GSR-05** — **Zero wrong readings**: for every frame, a row, a detail and an answer SHALL each be read correctly or
  refused, never read as another one. A frame the agent cannot read well enough (low contrast, a row half out of the list,
  an unsupported client size, a popup covering the list) SHALL read as no rows, and never as fewer rows that look complete.
- **GSR-06** — The agent SHALL send nothing of this reading: no new route in the agent's gateway, no new observation kind,
  and no new heartbeat `screen` value. WHILE the game-search screen is in front of the agent, the heartbeat SHALL report
  `UNKNOWN`, and the site SHALL show no change.
- **GSR-07** — The words of the screen (the tab, the column headings, the dialog's phrases) SHALL come from the language
  packs, English and pt-BR, as data; the words SHALL be pinned by the prints, and adding a language SHALL need only a pack,
  as for the other screens (CHR-08).
- **GSR-08** — The reading SHALL work in a window, borderless and full screen at the client sizes the other screens support
  (1920×1033, 1920×1045 and 1920×1080 and the scaled heights of `ocr-variations`), with regions relative to the client; an
  unsupported client size SHALL read as `Unknown`.
- **GSR-09** — The OCR calls per look SHALL stay inside the NFR-02 budget: a look that finds a character selection screen,
  the game or the automap SHALL make no more OCR calls than today; a look at a frame no marker places SHALL make at most
  two calls (the header band and the answer band), and only every second look (the search rests between searches); a steady
  look at the game-search screen SHALL make at most three calls (the tracked marker, the list and the answer band), four
  while a game is selected (the details panel is read too), and three while the join dialog is open. The budget SHALL be
  pinned by tests that count calls, and the span records the count as `game_search.reads`. _Why the numbers changed:_ on the
  real prints the list header disappears when the join dialog opens, so the answer band is read on every placed look, and
  the details panel needs its own read. The budget is in "To confirm" of the phase's `decisions.md` ("Read budget",
  2026-11-30) for the maintainer to confirm at the phase review.
- **GSR-10** — The agent SHALL check on the prints whether the game-search screen can show a game with a password (ADR 040
  item 7). WHILE a row shows that it has a password, the agent SHALL refuse the row; WHEN no print shows one, the finding
  SHALL be recorded in the phase's `decisions.md` as "the screen shows no password game", with the number of prints it
  rests on.
- **GSR-11** — The gates SHALL know the prints: `ocr-check` and `ocr-variations` SHALL read the game-search prints, a print
  absent from the archive SHALL NOT fail either gate (a name that is optional until delivered), and a print present SHALL
  be held to its expected rows, details and answer; the ratchet SHALL gain the game-search metrics after the first green
  run, a correct floor and a wrong ceiling of 0 (brief input 4, the maintainer's decision).
- **GSR-12** — What the agent reads of other players' games SHALL NOT appear in a span, a log line, an error, the agent
  window, the `ocr-check` output or a test's failure message: only counts and fixed words (rows read, rows refused, the
  answer's outcome, the screen's word). Game names live in memory only.
- **GSR-13** — The reading of the other screens SHALL NOT regress: `ocr-real` green on every print it had, and the
  `ocr.variations.wrong` ceiling and `ocr.variations.correct` floor held (AGENTS.md rule 14, with the counts before and after
  in the PR).

## Sources

| ID     | Source                                                                                                              |
| ------ | ------------------------------------------------------------------------------------------------------------------- |
| GSR-01 | FR-33; NFR-03; brief exit criterion "The game-search screen is read (FR-33)"; `screen-recognition` SCR-01 (windows) |
| GSR-02 | FR-33; brief exit criterion (rows: name, player count); ADR 040 item 7 (a row is a game another player made)        |
| GSR-03 | FR-33 (the selected game's details); brief exit criterion                                                           |
| GSR-04 | FR-33 (the answer to a join attempt); FR-36 (what F4 does with "does not exist" and "full"); brief exit criterion   |
| GSR-05 | brief exit criterion "Zero wrong readings"; AGENTS.md rule 14; `ocr-protection`                                     |
| GSR-06 | FR-33 (reads, sends nothing in F3); NFR-04; ADR 010 (the agent only sends data); ADR 040; brief (agent only)        |
| GSR-07 | NFR-12 and NFR-03 (language); CHR-08; brief ("English and pt-BR clients")                                           |
| GSR-08 | NFR-03; CHR-19; `screen-recognition` SCR-07                                                                         |
| GSR-09 | NFR-02 (OCR calls per look); brief exit criterion; `screen-recognition` SCR-02 (call counts pinned by tests)        |
| GSR-10 | ADR 040 item 7; brief ("checks, on the prints, whether the game list can show a game with a password")              |
| GSR-11 | brief exit criterion (`ocr-real`, `ocr-variations` counts with floor and ceiling); brief input 4; `ocr-protection`  |
| GSR-12 | NFR-04; ADR 010; ADR 037 (telemetry carries counts, never the game name); ADR 040 item 6                            |
| GSR-13 | AGENTS.md rule 14; `screen-recognition` SCR-06; `.quality-baseline.json` `ocr.*`                                    |

## Requirement Traceability

| Requirement ID | Story                  | Proof                                                                                                                           |
| -------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| GSR-01         | A player browsing      | Rust unit tests on drawn fixtures + acceptance `@GSR-01` + `ocr-real` and `ocr-variations` on the prints (after prints)         |
| GSR-02         | The list is read right | Rust unit tests on drawn fixtures + acceptance `@GSR-02` + `ocr-real` and `ocr-variations` (after prints)                       |
| GSR-03         | The list is read right | Rust unit tests on drawn fixtures + acceptance `@GSR-03` + `ocr-real` (after prints)                                            |
| GSR-04         | The agent learns       | Rust unit tests on drawn fixtures + acceptance `@GSR-04` + `ocr-real` and `ocr-variations` (after prints)                       |
| GSR-05         | The list is read right | acceptance `@GSR-05` + unit tests of every refusal + `ocr-variations` wrong ceiling                                             |
| GSR-06         | Nothing leaves the PC  | acceptance `@GSR-06` + source-rule test (`agent-source-rules.test.mjs`) + translate test                                        |
| GSR-07         | A player browsing      | acceptance `@GSR-07` (pt-BR fixtures) + pack test + `ocr-real` on the pt-BR prints (after prints)                               |
| GSR-08         | A player browsing      | acceptance `@GSR-08` + unit tests at the supported heights + `ocr-variations` (after prints)                                    |
| GSR-09         | Nothing leaves the PC  | Rust unit tests that count `TextReader` calls per screen, written first as pinning tests                                        |
| GSR-10         | The list is read right | the prints (`ocr-real`) and a finding in the phase's `decisions.md`; a drawn fixture proves the refusal once the shape is known |
| GSR-11         | The list is read right | agent tooling: Rust unit tests of `ocr_check` and `ocr_variations` (optional names, expectations) + the ratchet                 |
| GSR-12         | Nothing leaves the PC  | acceptance `@GSR-12` + source-rule test of the vision spans + unit tests of the diagnostics lines                               |
| GSR-13         | The list is read right | `ocr-real` and `ocr-variations` ratchet counts before and after, in the PR (CI, Windows)                                        |

## Decisions and open questions

Each question has the conservative default this spec takes until the maintainer or the prints answer; the first two to
change a requirement are GSR-03's field list and GSR-04's third outcome.

1. **The heartbeat value of the game-search screen.** The heartbeat's `screen` enum lives in `packages/contracts` (held by
   `room-list`, PR #225). **Default:** the domain's `Screen` does **not** gain a value: a separate reader is asked only about
   frames the existing reader reads as `Unknown`, so the heartbeat says `UNKNOWN` by construction (GSR-06, design.md); F4
   adds the wire value with its own contract change, when it can be proved end to end.
2. **The columns of a row.** The brief names the name and the player count; FR-34 also says "difficulty when readable".
   **Default:** the name and the count only. If the prints show the difficulty in the row, it is added in batch 3 as its
   own field, with its own refusal.
3. **What "details" of the selected game are.** Unknown until the prints. **Default:** none read (GSR-03 stays pending);
   batch 3 lists the fields the prints show. A field the prints do not show clearly is not read.
4. **What "another answer" is.** The brief says "does not exist, full, other". **Default:** `Other` only when the answer
   dialog is recognised by its frame and its text matches neither known phrase; no text of it is kept. An answer frame
   the agent cannot place reads as no answer. If the prints show more refusals that matter to F4 (for example "game is
   closed"), they become named outcomes in batch 3.
5. **A game with a password.** **Default:** a row that shows any password mark is refused whole (GSR-10). If no print
   shows one, the rule stays as a guard and the finding is recorded.
6. **Where the words and regions live.** The words are data in `domain/src/game_search.rs` (`GameSearchWords`, English and pt-BR),
   not entries of the pack files: the pack test pins `en.json` equal to the built-in pack, so a new key would edit
   `language.rs`, a reading module, and need the real-print proof (orchestrator, batch 1). A pack test of the words pins them
   instead. Remote overrides need new fields in the `AgentConfig` schema, which is in `packages/contracts` (held by
   `room-list`). **Default:** built-in words and boxes now; the remote fields are a task that waits (design.md, Remote
   configuration), and the closed `FIELDS` list is reviewed in the same task.
7. **How the screen is observed in the acceptance run.** Nothing is sent, so no site screen shows it. **Default:** the
   headless agent prints one `reading` line per look at this screen (counts and fixed words only, never a name), behind
   the `fixture-read` feature that only the acceptance and ocr tooling build; the production binary has no such line.
8. **Rows past the visible list.** A scrolled list shows other rows; the agent reads what is on screen at each look and
   never tries to scroll (ADR 010: no input to the game). **Default:** read what is visible, nothing more.
9. **Screen size per mode.** The prints show the real sizes; until then the drawn fixtures use 1056, 1080 and 1033 high
   clients like the other screens. The regions are measured on the prints in batch 3.

10. **The production agent does not run the reader in F3.** `ScreenPorts.game_search` is `None` in `main.rs` and a source rule
    fails if the production agent passes a reader: running it would cost OCR calls for a reading nobody consumes before F4's
    opt-in (ADR 040). **F4's opt-in turns it on**, in the same change that adds the sender and amends the rule. The headless
    example passes a reader under `fixture-read` (T9) so the scenarios and the prints can see it.

## Out of scope

- Sending any of it (F4: `spotted-rooms`), the opt-in and its notice (ADR 040), the site's list.
- Scrolling, clicking or typing into the game: the agent reads pixels only (ADR 010, AGENTS.md rule 5).
- The lobby's other tabs (chat, friends), the "Create Game" tab, and any screen not named above.
- New ratchet numbers: the maintainer adds them after the first green run (brief input 4; rule 4).
