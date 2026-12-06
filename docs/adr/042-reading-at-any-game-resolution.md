# ADR 042 — The agent reads the game at every resolution the game offers

**Status**: Accepted
**Date**: 2026-11-30 (accepted 2026-11-30: asked to accept this ADR, to add one real print per resolution and to approve
the brief revision, the maintainer answered "Não quero adicionar mais nenhum print. Você já tem todo o insumo possível
para resolver o problema. Aprova o resto."; item 4 was rewritten to ask for no print, as he decided)
**Deciders**: maintainer
**Supersedes**: none (extends ADR 010 and ADR 037 without changing them; see Consequences for NFR-03)

## Context

The maintainer, 2026-11-30: "Quero que funcione em todas essas resoluções e que o OCR seja inteligente a ponto de se
adaptar às diferentes resoluções para capturar o conteúdo. Essa parte é extremamente crítica para o sucesso desse
produto. Uma das características arquiteturais é que deve ser jogável o software para todos os públicos e tamanhos de
tela. […] que eu não precise ficar mandando todas as possíveis prints para o OCR."

The game's video menu offers 1280×720, 1280×800, 1366×768, 1440×900, 1600×900, 1760×990, 1680×1050 and 1920×1080, in a
window, borderless and full screen. A window's client is smaller than the resolution or equal to it (1920×1033, 1045,
1056 and 1080 on the maintainer's prints; 1440×900 in the field test below).

What the code and the numbers say today:

- Every real print (`apps/agent/ocr-lab/real-prints*.zip`) and every drawn fixture is 1920 wide. No reading was ever
  proved against the game below that width. `core/src/screen_reader.rs` says so itself: "no real print of another size
  exists to check it".
- `domain/src/layout.rs` places every box by one rule: reference pixels of the 1920×1033 client times
  `client height / 1033`. On the maintainer's 1440×900 print the rule puts "Create New" at y≈778; the print shows it at
  ≈757 (read by eye, approximate). The fixed box misses; the wide search areas still contain the text.
- The Windows OCR adapter (`src/adapters/windows_ocr.rs`) always enlarges a crop 3× (variants 4× and 5×), whatever the
  frame size. Text that is about 12 px high at 1033 reaches the engine about 15% smaller at 900 and 30% smaller at 720.
- `ocr-variations` has a `scale` family (heights 720 to 2160), but it resizes a 1920×1033 print uniformly. It measures
  letter size, not the layout the game draws at another resolution or aspect ratio. Its report is not broken down by
  height in the ratchet.
- Field test, 2026-11-30 02:31 UTC, selection screen, pt-BR, window, 1440×900: every `agent.vision.read` ended in
  `vision.screen=unknown`, the wide-area search ran (`vision.search=band`) and found no marker. Two causes fit and the
  data cannot tell them apart: the pt-BR marker misread fixed by PR #243, and the smaller letters. The spans carry
  neither the frame size nor what the engine saw, so Grafana could not answer.

The limits that stay: ADR 010 (pixels and OS signals of the game window only, no input), NFR-04 (pixels never leave the
PC), ADR 037 (telemetry tiers), AGENTS.md rules 3, 4, 12 and 14, and no game screenshot in the repository outside the
encrypted zips.

## Decision

1. **Architecture characteristic.** Reading at every resolution the game's video menu offers, in a window, borderless
   and full screen, in English and pt-BR, is a requirement of the agent with the same weight as NFR-03. "Supported"
   means proved by item 4, not "the aspect ratio is in range". A frame the agent cannot read is refused, never read as
   something else (the zero-wrong rule stays).
2. **Constant letter size for the engine (path A).** The enlargement before OCR is chosen from the frame so that the
   text reaches the engine at the size it has on the 1920×1080 client, instead of a fixed 3×. At the sizes of today's
   prints the factor stays what it is, so their results do not change.
3. **Layout measured on the frame, not assumed (path B).** The agent finds the game's labels by their words in wide
   areas and derives the scale of the interface from what it found (line height, distance between cards). Positions
   that depend on a label are computed from that measured scale. The "height / 1033" rule remains only as the first
   guess and as the bound of the search areas. This comes after item 2 and 4, and is ordered by what item 5 shows.
4. **The proof is a matrix, and it is a gate (path C).**
   - `xtask` draws the fixtures of each screen at the 8 resolutions × window and full screen × English and pt-BR, with
     the open font; unit tests and `ocr-real`'s informational step read them. They prove the code against the layout we
     believe, not against the game.
   - `ocr-variations` reports correct, refused and wrong per height of its `scale` family, and the ratchet holds a
     floor of correct and a ceiling of wrong for each height at or under 1080, not only the totals.
   - No new real print is asked of the maintainer. The proof against the game is the field data of item 5: for each
     resolution and mode, the share of frames recognised and refused, read from Grafana. A resolution with no field
     data yet is listed as "not proved" in the phase review; it is never called supported.
5. **Reading telemetry: everything that is not a person or a pixel, in both tiers.** Every `agent.vision.*` span says
   what the agent saw and why it decided, so an agent can diagnose a reading from Grafana alone:
   - the frame: width, height, the window's outer size, window mode, capture method and outcome, mean brightness;
   - the reading: language pack, area searched (name and box), enlargement factor and filter of each variant, number of
     lines found, the box and the height in pixels of each line, the measured interface scale;
   - the decision: for each expected label, the closest known word as a fixed tag with its edit distance (`create-new/2`)
     and the shape of the line read (capitals `A`, letters `a`, digits `9`, as `ocr-check` already prints); the reason
     class of a refusal (the classes of `ocr-variations`); timings of each step.
   - **Text.** Text the game itself wrote (labels, class names, difficulty, titles, the generated game name) is not
     personal and is sent in both tiers. Text a player wrote (character names, BattleTags, chat lines, other people's
     game names) is sent on staging and preview only, as ADR 037 item 1 already allows, and never in production.
     Pixels and crops are never sent in any tier (NFR-04).
   - Sampling follows ADR 037 and `docs/engineering/telemetry.md`; a frame that ends `unknown` or refused is always
     exported.
6. **No model in the cloud.** "Intelligent" means processing the captured pixels on the PC. Sending pixels to any
   service needs its own ADR.

## Alternatives considered

- **Resize the whole frame to 1920×1080 and keep the fixed boxes.** One step, no change to the reading modules.
  Rejected as the whole answer: it fixes the letter size (item 2 does that for less) but not the layout, because the
  game does not draw a 16:10 client as a stretched 16:9 one.
- **Ask the maintainer for prints of every screen at every resolution, mode and language.** It proves the most and is
  what he asked not to do: 8 × 3 × 2 × every screen, again at each game patch. Item 4 asks for none; item 5 makes every installed agent a measurement.
- **Only drawn fixtures as the proof.** No print at all. Rejected as the only proof: a fixture repeats our belief about the layout, and
  the 1440×900 print already contradicts the belief. The field data of item 5 is what checks the belief.
- **Send the raw OCR text of every line in production.** It would make every reading explainable. Rejected here: the
  Party panel and the chat show names of people who agreed to nothing (ADR 037, LGPD), and the capture terms cover the
  player who installed the agent, not them. The shape and nearest-word tags of item 5 carry the diagnosis without the
  name. Widening this is an amendment of ADR 037, which is the maintainer's to make after the legal review it names.
- **A second OCR engine or a trained glyph classifier.** Possibly needed for the smallest sizes. Not decided now: item
  4's per-height numbers say whether Windows OCR with item 2 is enough.

## Consequences

- NFR-03 in the PRD gains the resolutions ("em toda resolução do menu de vídeo do jogo"); the PRD is the
  maintainer's document.
- The work enters a phase as one feature in three steps: letter size and telemetry first, the matrix and the
  per-height ratchet second, the measured layout third. Steps one and three change reading modules or their inputs:
  rule 14 applies (`ocr-real` and `ocr-variations` green, before and after counts in the pull request, the 19 prints
  pass). Step three waits for PRs #242 and #243, which touch the same modules.
- `ocr-variations` grows; the 120-minute cap and the 20-minute budget per print must hold (lesson of #107). The drawn
  matrix runs in unit tests, not as variations of real prints.
- `supported_size` stops meaning "supported". Until item 4 proves a resolution, the agent window and the site say that
  the resolution is not yet verified instead of only "screen not recognised" (user-facing strings, English and pt-BR).
- Span size and egress grow; the budget in `docs/engineering/telemetry.md` is measured again, and the source-rule test
  of the tiers gains the new keys.
- To revisit: the per-height floors after the first field week; a second engine if 720 and 768 stay under the floor.
