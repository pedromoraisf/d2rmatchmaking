# Agent reading fixes — Specification

**Phase**: F3 (added on the maintainer's "sim", 2026-12-10; see the phase's `decisions.md`) · **Size**: Medium (no
`design.md`: every change stays inside the agent's layers and no contract moves) · **Security review**: no (reading logic,
the `ocr-check` tool and tests only; no new route, no new capture, no input to the game) · **Rule 14**: yes, Part 2 changes
reading modules (`scripts/agent/reading-modules.json`)

## Problem

The maintainer tested `phase-preview` with the preview agent 0.3.0 on 2026-12-10 (game at 1920×1080 full screen) and
reported, in their words: "Ele fala que o minimapa está aberto, mas estou na tela do lobby. Na outra print, mostro apenas
um personagem no sistema. Ele não está reconhecendo minha outra maga, level 11. Tanto em inglês quanto em português."

1. **The lobby's game-search screen is reported as the open automap.** The site showed "Tela: mapa automático aberto"
   while the game showed the lobby's join-game screen.
2. **The second character is never registered.** Only VUKVUKA (Sorceress 88) is stored; vukaDao (Sorceress 11, no title)
   is not, with the client in English or in Portuguese.

## What the field data shows (Tempo, staging database; counts and fixed words only)

- **Lobby**: between 00:28Z and 00:36Z the agent's `agent.vision.read` spans say `vision.screen = automap` dozens of times
  (a few `in_game` and `unknown`) while the player was in the lobby. `read_screen` (`domain/src/character_screen.rs`)
  answers `AutomapOpen` when the fixed `AreaDifficulty` box, or the wide top-right `AutomapArea` search
  (`anchors::find_automap_in_variants`), holds a line that begins with the "Difficulty:" label. The lobby shows some text
  there that passes that test. Because `watch_screen::game_search_of` only offers the game-search reader a frame the screen
  reader left `Unknown`, the game-search reading (FR-33) never runs on the real lobby either.
- **Why no gate saw it**: `ocr-check` reads the 20 game-search prints of the encrypted archive (`maintainer-gamesearch-*`)
  with `GameSearchReader` directly (`src/ocr_check.rs`, the game-search branch). It never asks the screen reader what
  screen they are, so the production path (screen reader first, game-search reader only on `Unknown`) is untested on
  real prints.
- **Second card, English** (00:21Z–00:22Z): every `agent.vision.read-characters` span has `vision.refusal.slots =
1:name-disagree`, and `d2r.ocr.names = VUKVUKA`. The name refusal is `name_or_reason`
  (`character_screen.rs`): since T13d of `pt-br-select-screen` (#243), a name whose readings split on one round glyph
  (`o`, `0`, `e`, `g`, `b`, `q` at one position) is refused when two or more readings carry the rival spelling, or one does
  and the settled spelling leads by a single reading. vukaDao ends in `o`.
- **Both cards, pt-BR** (02:27Z–02:29Z): every span has `vision.refusal.slots = 0:class-unread,1:name-disagree`, and no
  name: no card at all is read on the pt-BR client at that size.
- **The spans' `ui.scale.guess` is 1.045**: a 1080-high client (full screen 1920×1080). `ocr-real` passes on both
  selection prints (`maintainer-select-screen.png`, `maintainer-select-pt-screen.png`, both cards expected,
  `MAINTAINER_CARDS`), so the size of the live client, not the prints' content, is the difference the gates do not cover.

## Decisions taken

- **D1 — No new prints** (maintainer, 2026-12-10: "não precisa. as prints que existem la ja mostram os dois personagens").
  The 1920×1080 full-screen case is approximated by resampling each selection print to a 1080-high client inside
  `ocr-check`, in memory only (never written to disk, never uploaded). D2R does not scale its interface linearly between a
  window and full screen, so a resample is an approximation: the final proof of ARF-04 is the maintainer's own test with the
  pull request's test installer, in English and in pt-BR, before the merge.
- **D1b — The second card is diagnosed in the field** (maintainer, 2026-12-10: "Opção 2"). The prints read both cards at
  their size and stretched to 1920×1080; only the aspect-kept English resample refuses slot 1, so they do not reproduce
  the live refusal (`1:name-disagree` in English, `0:class-unread,1:name-disagree` in pt-BR, staging 2026-12-10). The agent
  of this pull request carries a reading diagnostic of each refused card on `agent.vision.read-characters` (ARF-07); the
  maintainer runs the PR's test installer, and ARF-03/ARF-04's fix (T5, T6) follows from what those spans show.
- **D2 — Diagnose first.** Part 1 changes no non-test line of a reading module: it adds the missing verdicts and the
  diagnostic lines to `ocr-check` and is pushed alone, so CI's Windows OCR shows what the lobby's top-right reads and why
  the 1080 cards are refused. Part 2 changes the reading modules from that evidence, with the rule-14 proof.
- **D3 — The round-glyph rule is not loosened.** Its purpose (no wrong name settled) stays. A pixel test may settle which
  round glyph the screen shows; where the pixels do not decide, the card stays refused.
- **D4 — The lobby rule follows the evidence**, with a conservative default: an in-game or automap frame must cost no more
  OCR reads than today (NFR-03; the per-frame read-count tests in `core/src/screen_reader.rs` pin it), and every automap,
  chat and party print and fixture still reads as it does today.

## Requirements (EARS)

- **ARF-01** (FR-05, FR-33) — WHEN the game shows the lobby's game-search screen, in English or pt-BR, windowed or full
  screen, THE agent SHALL NOT report the automap or the in-game screen; it SHALL report the screen as unknown, so the
  frame reaches the game-search reader.
- **ARF-02** (FR-05) — THE agent SHALL keep reporting the open automap and the in-game screen on every real print and drawn
  fixture it reports them on today.
- **ARF-03** (FR-02) — WHEN a card's name readings disagree only on a round glyph at one position, THE agent SHALL settle
  that glyph from the pixels of the name line when they decide it, and SHALL refuse the card when they do not; it SHALL
  NOT settle a wrong name (`ocr-variations` wrong count within the ratchet).
- **ARF-04** (FR-02) — WHEN the selection screen is shown at 1920×1080 full screen, with the client in English or in
  pt-BR, THE agent SHALL read both cards of the maintainer's prints (VUKVUKA, Sorceress, 88, Matriarch / Matriarca;
  vukaDao, Sorceress, 11, no title), as it does on the prints at their own size.
- **ARF-07** (FR-02, rule 10, ADR 037) — WHEN a selection-screen card is refused THEN the agent SHALL record, on that
  read's `agent.vision.read-characters` span, per refused slot: the refusal reason, the card and name-line boxes, the
  frame size, and per OCR variant the reading's class (name, not a name, round-glyph rival with its position) and length;
  in the **full** tier only (preview, staging, local) also each variant's read name text under `d2r.ocr.names`' rules.
  The production tier SHALL carry no read text.
- **ARF-05** (NFR-04, ADR 040) — The new `ocr-check` lines SHALL print counts, boxes and fixed words only: never another
  player's game name from a lobby print, never a frame or a crop. No screenshot is committed.
- **ARF-06** — `openapi.json`, `asyncapi.json` and the agent's crate list SHALL NOT change.

## Out of scope

- New prints (D1); new class or title words for pt-BR (the open question of `pt-br-select-screen`, default (c)).
- The site's labels; the agent window.

## Proof

| Req    | Proof                                                                                                                                         |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| ARF-01 | `ocr-real`: each `maintainer-gamesearch-*` print gets a screen verdict (not automap, not in game); scenario `@ARF-01`                         |
| ARF-02 | `ocr-real` green on every print as before; existing automap/in-game scenarios and unit tests unchanged and green                              |
| ARF-03 | unit tests of the tie-break on drawn glyphs; `ocr-variations` correct up and wrong within the ratchet, counts in the PR                       |
| ARF-04 | `ocr-real`: both selection prints at their size and resampled to 1080 read both cards; the maintainer's live test (D1)                        |
| ARF-05 | unit tests on the new diagnostic lines (no text of a lobby row, no name); `scripts/check-images.mjs`                                          |
| ARF-07 | unit tests with the in-memory span exporter in both tiers (full: texts present; production: none); the maintainer's run of the test installer |
| ARF-06 | `pnpm contracts:openapi` leaves no diff; `Cargo.toml` files unchanged                                                                         |
