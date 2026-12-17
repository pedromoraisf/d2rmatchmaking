# Card level box — Specification

**Phase**: F3 (brief Revision 3) · **Size**: Small (no `design.md`: the change stays inside `anchors.rs` and the look's span;
no contract moves) · **Security review**: no (the span gains one attribute of fixed codes and slot digits; no new capture,
no text from the screen, no input to the game)

## Problem

Field test of 2026-12-01, preview 0.3.0 (`915df985`), pt-BR client, window 1920×1056: two characters on the selection
screen, VUKVUKA accepted, VUKADAO refused in every frame. After the player played with VUKADAO (slot 1) both were read.
Traces `935ada0eea7c59dae8bceba42224d8aa` (failure) and `c87ae7e646731059baba062b9847170a` (ok). The reason of the refusal
showed only in the agent's diagnostics panel.

## Measured cause

- `anchors::find_cards_in_variants` (`domain/src/anchors.rs`) merges the cards of the OCR variants by their level lines
  overlapping vertically, and keeps the **first** variant that found the card for its `name` and `level` boxes; only the
  title line is chosen by trust (`TitleLine::rank`).
- For VUKADAO the first variant saw the line "Nv. 11" without the class word "Maga": a box about 50 px wide.
  `character_screen::read_screen` re-reads the level line with `field(anchor.level)`, which pads the box by 3 px: a
  re-read box of 56 px that holds no class word. The class is never read, so the card is refused (`ClassUnread` or
  `LevelUnread`) in every frame whose first variant clips the line the same way.
- Another variant of the same frame found the whole line ("Nv. 11 Maga"); its box was thrown away because it came second.
- `agent.vision.read-characters` already carries `vision.refusal` (`level-unread,name-unread`: each code once, sorted;
  ARR-03, commit `a0068fda`) in both tiers, but not which slot it was: with two cards, "class-unread" does not say whether
  VUKADAO or VUKVUKA was refused.

## Requirements

- **CLB-01** — WHEN several variants of the OCR find the same card (their level lines overlap vertically) THEN the agent
  SHALL take the card's level-line box from the variant whose box is the widest (the first on a tie), so that a variant
  that read only part of the line does not decide the box the class is re-read from. The name box, the title line and
  the order of the cards SHALL stay as they are.
- **CLB-02** — WHEN a reading refuses a card slot THEN the `agent.vision.read-characters` span SHALL carry, in both
  telemetry tiers, the refused slots as `slot:code` pairs in slot order (`1:class-unread`), where the code is a
  `RejectReason` code and the slot a single digit; no text of the game, no name, no pixel. `vision.refusal` stays as it is.
- **CLB-03** — The cards read by the English and pt-BR prints SHALL not change: `ocr-real` green on every print and
  `ocr-variations` not regressing on its ratchet (before this feature: `ocr-real` 41 of 41; `ocr-variations` 9135
  supported, 5902 correct, 3192 refused, 41 wrong).

## Sources

| ID     | Source                                                                                                                                              |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| CLB-01 | FR-02; field test 2026-12-01 (traces above); `characters-reading` CHR-06; `any-resolution-reading` ARR-09 (the level line's box); AGENTS.md rule 14 |
| CLB-02 | FR-02; field test 2026-12-01 ("the reason shows only in the diagnostics panel"); ADR 037 items 1 and 2; ARR-03; `docs/engineering/telemetry.md`     |
| CLB-03 | FR-02; AGENTS.md rule 14; `ocr-protection`; brief F3 exit criterion (`ocr-variations` not regressing)                                               |

## Requirement Traceability

| Requirement ID | Story                       | Proof                                                                                                                                   |
| -------------- | --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| CLB-01         | A card the first view clips | Rust unit tests of `find_cards_in_variants` (pins, then the case) + a reading test through `read_screen` + `ocr-real`, `ocr-variations` |
| CLB-02         | Whoever debugs a reading    | Rust unit tests of the look's span with the in-memory exporter and of the sanitizer in both tiers                                       |
| CLB-03         | Nothing regresses           | acceptance `@CLB-03` (English fixture) + `ocr-real` on every print + `ocr-variations` ratchet (counts before and after in the PR)       |

## Stories

- **A player with two characters.** Both of my characters appear on the site, whichever way the first view of the OCR
  clips the second one's level line (CLB-01).
- **Whoever debugs a reading.** From Grafana I can tell which slot was refused and why, without a print and without a name
  (CLB-02).
- **The maintainer.** The reading tuned on my prints does not move (CLB-03).

## Out of scope

- Choosing the name box or the title line differently (the name box stays the first variant's).
- Reading the class from another box when the level line is clipped in every variant.
- A new real print or any change to `pt-BR.json`.

## Decisions (conservative defaults; marked **[see]** when the maintainer should look)

- "Widest" is the box's `width`; a tie keeps the first variant, so a card every variant boxes the same keeps today's
  boxes (CLB-03). The variants that merge are the ones whose level lines overlap vertically, as today.
- **[see]** CLB-02 adds one attribute (`vision.refusal.slots`). The class codes are already exported; the slot is the only
  new fact. If the maintainer prefers the existing `vision.refusal` alone, drop CLB-02 and task T4.
