# Reading at any game resolution — Specification

**Phase**: F3 (brief Revision 2; ADR 042) · **Size**: Large (design in `design.md`) · **Security review**: yes (step 1
adds telemetry attributes that may hold text read from the screen)

## Problem

The agent's reading was tuned and proved only on clients 1920 px wide. On 2026-11-30 the maintainer played in a window
at 1440×900 (pt-BR, selection screen): every frame was captured and every reading ended "not recognised". What the code
and the numbers show (ADR 042, Context):

- Every real print and every drawn fixture is 1920 wide. `core/src/screen_reader.rs` says "no real print of another
  size exists to check it".
- The OCR adapter enlarges every crop 3× (variants 4× and 5×) whatever the frame size, so letters reach the engine about
  15% smaller at 900 px of height and 30% smaller at 720.
- `domain/src/layout.rs` places boxes by `client height / 1033`. The 1440×900 print disagrees with it by about 20 px
  for "Create New"; the wide search areas still contain the text.
- The `agent.vision.*` spans carry neither the frame size nor what the engine saw, so the failure could not be
  explained from Grafana. Two causes fit it (the pt-BR marker fixed by `pt-br-select-screen`, and the letter size).
- `ocr-variations` already resizes each real print to ten heights (720 to 2160), but the ratchet holds only the totals.

The maintainer decided (2026-11-30): the product must read at every resolution the game offers; **no new real print is
added**; the telemetry sends everything it can so an agent can understand a reading from Grafana.

## Stories

- **A player at any resolution.** I play at any resolution of the game's video menu, in a window or full screen, in
  English or Portuguese, and the agent sees my screen and my characters without my changing anything in the game.
- **Whoever debugs a reading.** From Grafana alone I can tell the size of the frame, what the engine saw, which label
  was missed and why, without a print and without a player's name in production.
- **The maintainer.** A resolution is called supported only when numbers prove it, and I send no print for that.

## Requirements

Step 1 — letter size and telemetry

- **ARR-01** — WHEN a region of a frame is read THEN the agent SHALL enlarge it by a factor chosen from the frame's
  height, so that text reaches the engine at no less than the size it has on the 1920×1080 client. WHILE the frame's
  height is between 1033 and 1080 THEN the factors SHALL be today's (3×, variants 4× and 5×), so the results of
  today's prints do not change.
- **ARR-02** — WHEN an `agent.vision.*` span ends THEN it SHALL carry, in both telemetry tiers: the frame's width and
  height, the window's outer size, the window mode, the mean brightness, the language pack, the name and box of the
  area searched, the enlargement factor and filter of each variant, the number of lines the engine returned, the box
  and height of each line (up to a fixed cap) and the time of each step.
- **ARR-03** — WHEN the agent looks for a label THEN the span SHALL carry, for each label it expected, the closest
  known word as a fixed tag with its edit distance, and the shape of each line read (capitals as `A`, other letters as
  `a`, digits as `9`, other marks as `_`), in production only for a line matched against an expected label (text the game
  writes) and, on staging and preview, for every line; WHEN a reading is refused THEN the span SHALL carry the reason class of the refusal.
- **ARR-04** — Text that the game itself writes (labels, class names, titles, difficulty, the generated game name) SHALL
  be sent in both tiers, only when it equals a word of the vocabulary or the generated name. Text a player wrote
  (character names, BattleTags, chat lines, other people's game names), the shape of a line that may hold such text
  (Party and name lines, chat, card names) and the raw text of a line SHALL be sent on
  staging and preview only (ADR 037 item 1) and SHALL NOT leave the PC in production. No pixel or crop SHALL be sent in
  any tier (NFR-04).
- **ARR-05** — WHEN a reading ends as an unknown screen or a refusal THEN its span SHALL be exported whatever the
  sampling rate, within a fixed budget per minute.

Step 2 — the proof matrix

- **ARR-06** — The agent SHALL recognise the selection screen and the in-game screen, and read the cards of the
  selection screen, on drawn fixtures at 1280×720, 1280×800, 1366×768, 1440×900, 1600×900, 1760×990, 1680×1050 and
  1920×1080, each with the full client and with the client shortened by a title bar, in English and in pt-BR.
- **ARR-07** — The `ocr-variations` report SHALL count correct, refused and wrong per height of its `scale` family, and
  the quality ratchet SHALL hold a floor of correct and a ceiling of wrong for each height of 1080 or less. The job
  SHALL stay inside its 120-minute cap and its 20-minute budget per print.
- **ARR-08** — WHILE the frames are usable and no screen was recognised for a full minute at a client size no real print
  or field data has proved THEN the agent window SHALL say that this resolution is not verified yet, in English and
  pt-BR, instead of only "screen not recognised". The phase review SHALL list each resolution as proved or not proved,
  with the field numbers of ARR-02.

Step 3 — the measured layout (after `game-search-reading` and `pt-br-select-screen` merge)

- **ARR-09** — WHEN the agent has found labels on a frame THEN it SHALL derive the scale of the interface from them
  (the height of the lines, the distance between cards) and SHALL compute every position that depends on a label from
  that measured scale. The `height / 1033` rule SHALL remain only as the first guess and as the bound of the search
  areas.
- **ARR-10** — At every size, the agent SHALL refuse a frame it cannot read and SHALL NOT read it as another screen,
  another character or another room. `ocr-real` SHALL pass on every real print and the `ocr-variations` wrong count
  SHALL not rise (rule 14).

## Sources

- ADR 042 (this feature's decision), ADR 010 (pixels only, no input), ADR 037 (telemetry tiers), ADR 027 (agent layers).
- PRD: NFR-03 (window modes, no game configuration), NFR-04 (pixels stay on the PC), NFR-09 (observability), NFR-12
  (English and pt-BR), FR-02 (characters), FR-05 (the player's screen).
- `.specs/phases/F3/brief.md`, Revision 2; `docs/engineering/telemetry.md` (keys per tier, sampler, egress budget).
- The maintainer's 1440×900 print of 2026-11-30, read by eye by the orchestrator (approximate positions, in `design.md`).
  The print itself is not in the repository.

## Requirement Traceability

| Requirement ID | Story                      | Proof                                                                                                       |
| -------------- | -------------------------- | ----------------------------------------------------------------------------------------------------------- |
| ARR-01         | A player at any resolution | Rust unit tests of the factor per height + `ocr-real` and `ocr-variations` counts before and after (CI)     |
| ARR-02         | Whoever debugs a reading   | Rust unit tests with the in-memory exporter + sanitizer tests per tier                                      |
| ARR-03         | Whoever debugs a reading   | Rust unit tests of the tags and shapes (no letter or digit survives a shape) + in-memory exporter           |
| ARR-04         | Whoever debugs a reading   | sanitizer tests per tier + source-rule test (`agent-source-rules.test.mjs`) of the new keys                 |
| ARR-05         | Whoever debugs a reading   | Rust unit tests of the sampler (always for unknown and refused, capped)                                     |
| ARR-06         | A player at any resolution | acceptance `@ARR-06` (one row per resolution) + Rust unit tests on the whole drawn matrix                   |
| ARR-07         | The maintainer             | Rust unit tests of the report + the ratchet metrics per height (CI, `ocr-variations`)                       |
| ARR-08         | The maintainer             | Vitest of the agent window (en, pt-BR) + Rust unit test of the rule + the phase review                      |
| ARR-09         | A player at any resolution | Rust unit tests on the drawn matrix with shifted layouts + `ocr-real` and `ocr-variations` before and after |
| ARR-10         | A player at any resolution | `ocr-real` (every print) and the `ocr-variations` wrong ceiling, total and per height, in the PR (CI)       |

## Decisions and open questions

1. **No new real print** (maintainer, 2026-11-30: "Não quero adicionar mais nenhum print"). The proof against the game
   is the field telemetry of ARR-02 per resolution and mode. A resolution with no field data is "not proved".
2. **The drawn matrix proves the code, not the game.** The fixtures are drawn where `layout.rs` believes the text is,
   except 1440×900, drawn at the positions read from the maintainer's print. **Default:** when field data shows another
   layout for a size, the fixture of that size is redrawn from the measured boxes of ARR-02.
3. **Where "not verified yet" is shown.** **Default:** the agent window only (no contract change). Showing it on the
   site needs a heartbeat field and waits for a later feature.
4. **The proved sizes.** **Default:** the client sizes of the real prints (1920 wide; 1033, 1045, 1056 and 1080 high).
   The list grows by a maintainer decision in the phase review, from the field numbers.
5. **Per-height floors.** **Default:** the first green run's counts become the baseline. `.quality-baseline.json` is
   the maintainer's file: the orchestrator proposes the entries and the gate asks him.
6. **Raw text in production.** Not sent (ADR 037). The maintainer did not ask to amend ADR 037.
7. **A second OCR engine for 720 and 768.** Not in this feature. The per-height numbers of ARR-07 say if it is needed.

## Out of scope

- Any resolution outside the game's video menu, ultrawide included (`supported_size` keeps its range).
- The game-search screen (its reader belongs to `game-search-reading`); it gains ARR-01 through the shared adapter only.
- Sending pixels to any service, a cloud model, or any input to the game (ADR 010, ADR 042 item 6).
- The site showing the resolution status.
