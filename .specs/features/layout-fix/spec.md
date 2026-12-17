# Layout fix — Specification

**Phase**: F3 (maintainer's finding on the staging phase-preview, 2026-12-01) · **Size**: Small · **Security review**: no
(CSS and layout props only; no route, contract, cookie or provider change).

**Fixes**: `site-home` (SHM-01, SHM-02, SHM-09) and `room-list-screen` (RLU-02, RLU-08). It edits no requirement of
theirs; their scenarios stay green and unedited.

## Problem

On staging (Mac, Chrome) the maintainer saw: a horizontal scrollbar on the open rooms screen; on the landing, the logo
off centre and the hero art out of place, unlike the prototype. Reproduced with `vite preview` and Playwright at 1280,
1440 and 1920 px:

- **Rooms.** The page does not scroll: the `TableBox` does (`overflow-x: auto`, table `min-width: 36rem`). The list sits
  in `.play` (`max-width: 1200px`, columns `1fr 320px`, `apps/web/src/app/theme.css`) beside the 320 px status column and
  next to the 16–20 rem filter column of `RoomListScreen.module.css`, leaving about 510 px for the table; the "Join"
  column is cut off. Artboard 03 (`Rooms.dc.html`): main up to 1320 px, no status column beside the list, filters 240–300
  px, the table taking the rest (`2.6fr 1.1fr 1.25fr 1.35fr 116px`).
- **Landing.** Artboard 02 (`Home.dc.html`) puts the 132 px mascot above the eyebrow in the text column (at most 560 px).
  Here the mascot lives in `HeroScene` `.focus`, anchored to the hero's right edge and not to the 80 rem content
  container, so on wide screens it drifts away from the text. The hero is not full-bleed: `PageShell .main` pads 24 px on
  each side while the header is full width.

## Out of scope

| Out of scope                                                        | Why / who                                                                       |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| The canvas's hero image, poster or video, any Blizzard or class art | Never in the repository (site-home brief input 5); the hero stays the SVG scene |
| New columns, filters, copy or strings                               | No new text: `en.json`/`pt-BR.json` untouched                                   |
| The room screens (`room-screens`) and the other signed-in pages     | Must look as today (LYF-07)                                                     |
| Changing the table's columns or `TableBox`'s own `min-width`        | Fixed at the screen's width instead (design decision D1)                        |

## Requirements

### Open rooms screen (artboard 03)

- **LYF-01** — WHEN a signed-in player opens the room list at 1280 px wide or more, the room table SHALL show all five
  columns, "Join" included, with no horizontal scroll (`scrollWidth` of the table box not above its `clientWidth`).
- **LYF-02** — The room list's main column SHALL be at most 1320 px wide and centred, with the filters 240–300 px wide
  beside the table from 1024 px up; the agent status and pairing panels SHALL NOT take a column beside the list (they
  go above it, in a row, as the header already shows the agent's state).
- **LYF-03** — At 390 px wide the page SHALL not scroll sideways, except the table inside its own box (RLU-08 holds).

### Landing (artboard 02)

- **LYF-04** — The landing's hero SHALL be full-bleed: its left and right edges meet the viewport's, like the header's.
- **LYF-05** — The header's content, the hero's text column and the landing's sections SHALL share one container (80 rem
  with a 24 px gutter, as the 1280 px container of artboard 02), so the logo, the mascot and the headline have the same left edge.
- **LYF-06** — The mascot SHALL be in the text column, above the eyebrow, 132 px wide (smaller on a phone), as in
  artboard 02; the scene around it keeps its vector shapes (SHM-02) and loses its own copy of the mascot.
- **LYF-07** — The scene SHALL be anchored to the content container (the same container, centred), not to the hero's right
  edge, so it keeps its distance from the text at 1280, 1440 and 1920 px.

### Safety net

- **LYF-08** — The change SHALL NOT alter the other signed-in pages, the design system's existing stories (default
  props), any string, any token value, or add a raster, video or Blizzard asset (SHM-02, SHM-03 stay true).

## Sources

| ID             | Source                                                                  |
| -------------- | ----------------------------------------------------------------------- |
| LYF-01, LYF-02 | `room-list-screen` RLU-02, RLU-08; canvas artboard 03 (`Rooms.dc.html`) |
| LYF-03         | RLU-08; NFR-13                                                          |
| LYF-04…LYF-07  | `site-home` SHM-01, SHM-02, SHM-09; canvas artboard 02 (`Home.dc.html`) |
| LYF-08         | SHM-02, SHM-03; ADR 041; AGENTS.md rules 3, 9                           |

## Decisions

- **D1** — The table's `min-width: 36rem` stays: it is what keeps five columns legible on a phone (the box scrolls
  there, RLU-08). The fix gives the table its width, not a narrower table.
- **D2** — `PageShell` gets an optional `flush` prop (no `.main` padding), default off, so its existing stories and
  baselines do not move. The landing passes it; the hero keeps its own gutters inside (LYF-05).
- **D3** — `Layout` gets an optional `wide` prop for the room list: main up to 1320 px, the status and pairing panels in
  a row above the content instead of the 320 px column. Other pages keep `.play` as it is. If the maintainer prefers the
  panels elsewhere (for example only in the header), only that row changes.
- **D4** — Measured by Playwright in the acceptance suite (two scenarios), not by screenshots: no new image is stored.
- **D5** — The `HeroScene` mascot moves to `Hero`'s text column; the scene keeps halo, ring and shards, centred on the
  content container's right half. `SHM-02`'s scenario ("the hero shows the mascot from the site's own origin") stays true.
- **D6** (found while implementing, 2026-12-01) — The header was full-width with a 24 px gutter and not in the 72 rem container the
  spec assumed, so the logo sat at the screen's edge while the hero text sat in the container: the root of "logo not aligned". The design
  system's `Header` now pads `max(24 px, (100% - 80 rem) / 2 + 24 px)`: identical up to 1280 px (the visual baselines' desktop width), centred
  above it. The landing's sections go from 72 rem to 77 rem inner width (80 rem with the gutters) and the wide room list uses 77 rem, so every
  page edge matches. At 1280 px the room list's content is 1232 px, as the artboard's inner width less the gutter.
