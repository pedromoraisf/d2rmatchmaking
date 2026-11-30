# Reading at any game resolution — Design

Spec: `spec.md` · Scenarios: `acceptance.feature` · Tasks: `tasks.md` · Size: Large · Decision: ADR 042

Everything here is **agent only** (`apps/agent`). No route, no contract, no site change. Paths are relative to
`apps/agent/src-tauri` unless they start with `apps/`, `scripts/` or `tests/`.

## What exists today (read in the code of `origin/phase/F3`)

- `src/adapters/windows_ocr.rs` (app crate, **not** a reading module) reads a crop at `OCR_SCALE = 3`, nearest, plus
  `EXTRA_VARIANTS` (3× bilinear, 4× and 5× of both filters). `ocr_pixels::fit_scale` lowers the factor when the bitmap
  would pass the engine's maximum. Neither knows the frame's size.
- `domain/src/layout.rs` (reading module) resolves boxes by `client height / 1033` and accepts aspect ratios from 16:10
  to 2:1. All eight menu resolutions are inside that range.
- `core/src/screen_reader.rs` (reading module) opens `agent.vision.read` with `vision.screen`, `vision.search` and
  `vision.area_class`. `adapters/src/telemetry/sanitize.rs` lets through `ALLOWED_ATTRIBUTE_KEYS` (21 keys, both tiers)
  and `FULL_TIER_KEYS` (staging and preview); `ChannelSampler` exports `agent.vision.*` at 1% in production.
- `src/ocr_variations/catalogue.rs` has the `scale` family (`SCALE_HEIGHTS`: 720, 768, 864, 900, 1050, 1080, 1200, 1440,
  1600, 2160; the width follows 1920:1033). `report.rs` writes every variant to the JSON (`variants[].id`, `outcome`),
  but `/supported` holds totals only, and the ratchet reads `/supported/correct` and `/supported/wrong`.
- `xtask draw-fixture …` draws PNGs and sidecars with the open font; every drawer assumes a width of 1920
  (`screen_fixture.rs`: "the width is always 1920").
- The agent window's diagnostics already show the frame size, the window's outer size, the capture method and the
  brightness (the maintainer read them on 2026-11-30), so the capture side already knows them.

## The three steps and what each may touch

| Step | What                             | Reading modules (rule 14)                                        |
| ---- | -------------------------------- | ---------------------------------------------------------------- |
| 1    | letter size, telemetry           | **none edited**: adapter, a reader decorator, sanitizer, watcher |
| 2    | drawn matrix, per-height ratchet | **none edited**: `xtask`, tests, `ocr_variations`, agent window  |
| 3    | measured layout                  | `layout.rs`, `anchors.rs`, `screen_reader.rs`: rule 14 in full   |

Steps 1 and 2 are designed so that no non-test line of a reading module changes. Step 1 still changes what the engine
is given on small frames, so its pull request carries the `ocr-real` result and the `ocr-variations` counts before and
after (rule 14's proof, asked by ADR 042 even though the files are outside the list).

## Step 1a — the enlargement follows the frame (ARR-01)

A pure function in `src/adapters/ocr_pixels.rs`:

```text
base_scale(frame_height) = 3                                   when frame_height >= 1033
                         = min(6, ceil(3 * 1033 / frame_height)) otherwise
```

1033 to 1080 → 3 (today's value, so today's prints read exactly as today); 1050 → 3; 990 and 900 → 4; 800 → 4; 768 and
720 → 5. **The variants.** A frame of 1033 px or more asks today's six (3x, 4x, 5x, nearest and bilinear). **A frame under 1033 px asks
the same six, with `base` nearest first** (a factor that is already one of the six takes its place at the head, so there is no
repeat; a factor beyond 5, under about 620 px, adds a seventh). The first variant is the one `read` and `read_lines` use alone,
which is where the letters must reach the engine at the size they have on the 1080 client; the other variants vote, and their
set is the one the ratchet proved. This is the third plan the CI measured (`ocr-variations`, the real prints resized down,
correct / refused / wrong summed over the 19 prints, by family):

| family | base (`97552afa`) | all six at `base`..`base + 2` (`7568ea0f`) | five, no `base + 2` bilinear (`c2782fb5`) | four, no `base + 2` (`40182251`) |
| ------ | ----------------- | ------------------------------------------ | ----------------------------------------- | -------------------------------- |
| scale  | 146 / 41 / 3      | 145 / 41 / 4                               | 145 / 41 / 4                              | 145 / 43 / 2                     |
| border | 95 / 0 / 0        | 94 / 1 / 0                                 | 94 / 1 / 0                                | 93 / 2 / 0                       |
| combo  | 4802 / 3592 / 42  | 4783 / 3618 / 35                           | 4755 / 3647 / 34                          | 4750 / 3655 / 31                 |
| total  | 5727 / 3728 / 45  | 5706 / 3755 / 39                           | 5678 / 3787 / 38                          | 5672 / 3795 / 33                 |

The other families (`aspect`, `shift`, `tone`, `blur`, `noise`, `quantise`, `jpeg`) are the same in all four. Raising every
factor under 1033 px (the first design) doubled the pixels the engine read and put `maintainer-select-difficulty.png` at 21.9
min against 11 (over the 20-minute budget per print), and still lost 21 correct (5706 against the 5727 floor): the loss is in
the factor itself, in the combinations of a small size with other degradations, not in the number of variants, so a pixel
budget per call could not have reached 5727 either. Dropping variants lost more (see the table). Keeping the legacy set for the
voting variants costs what the base run cost and leaves only the first, primary reading at the larger letter size. Its proof is
the next `ocr-variations` run (times and counts). `fit_scale` still lowers a factor that would pass the engine's maximum. `WindowsOcr::lines_at` and `read_at` take the frame height
from the `Rgba` they already receive; no port changes.

Cost: the enlarged bitmap of a small frame has about the pixels of the same region at 1080, so the OCR time per look
stays near today's (NFR-02); a unit test pins the bitmap area per height against the 1080 one.

## Step 1b — the telemetry (ARR-02 to ARR-05)

Three recorders, none inside a reading module:

1. **The frame** — `core/src/capturer.rs` adds to `agent.vision.capture`: `frame.width`, `frame.height`,
   `window.width`, `window.height`, `window.mode` (`window | borderless | fullscreen`), `frame.brightness`.
2. **What the engine saw** — a decorator `DiagnosingReader` (new, `core/src/reading_diagnostics.rs`) wraps the
   `TextReader` in the composition root (`src/`). For each call it opens a child span `agent.vision.ocr` with:
   `ocr.area` (the name of the layout region that equals the box asked, else `other`), `ocr.area.box`, `ocr.scale`,
   `ocr.filter`, `ocr.lines` (count), `ocr.line.boxes` and `ocr.line.heights` (first 40 lines), `ocr.line.shapes`
   (`A`/`a`/`9`/`_`, the pure domain function `line_diagnosis::shape`; one entry per line, `-` for a line not matched
   against an expected label, so production carries the shape of game-written text only) and, in the full tier only,
   `ocr.line.shapes.all` (the shape of every line), `ocr.nearest` (per line, the closest
   vocabulary word as a fixed tag and its distance: `create-new/2`), `ocr.words` (the lines that **equal** a vocabulary
   word or the generated game name, as text), `d2r.step.duration_ms`; and, in the full tier only, `d2r.ocr.text` (the
   raw lines). The adapter reports the factor it really used through a small addition to `ReadText`/`TextLine`'s
   sibling type in `core/src/ports.rs` (not a reading module) or, if that reaches a reading module's non-test line,
   through a span the adapter opens itself; the worker picks the one that edits no reading module.
3. **The decision** — `core/src/watch_screen.rs` (not a reading module) records on the look's span the language pack
   in use, `vision.refusal` (the class of `FrameReading.rejected`, the names `ocr-variations` prints) and
   `ui.scale.guess` (`height / 1033`). `ui.scale.measured` arrives with step 3.

**Tiers.** New keys in `ALLOWED_ATTRIBUTE_KEYS` (both tiers): every key above except `d2r.ocr.text`, which is already a
`FULL_TIER_KEYS` entry, and `ocr.line.shapes.all`, new in `FULL_TIER_KEYS`. A shape is sent in production only for a line
matched against an expected label (game-written text); the shape of a line that may hold player-written text (Party and
name lines, chat, card names, other people's game names) is staging and preview only, like raw text (ADR 037). The
sanitizer and the source-rule test pin this per tier. The sanitizer gives each new key a fixed shape (numbers, a closed word list, boxes as
`x,y,w,h`, shapes over the alphabet `Aa9_ `, tags over the vocabulary's tag list) and drops a value of any other shape,
so a name cannot ride in a key meant for a tag. `ocr.words` is checked against the vocabulary and the generated-name
pattern (`mm{activity}{difficulty}-{n}`, ADR 017) by the sanitizer itself, not trusted from the recorder.

**Always export what failed (ARR-05).** `ChannelSampler` keeps a look whose root span has `vision.screen = unknown` or a
`vision.refusal`, up to 6 per minute per agent in production (a token bucket, pure, unit-tested); beyond it the 1% rule
applies. The egress table of `docs/engineering/telemetry.md` is measured again in the pull request.

**Privacy check for the security reviewer.** Shapes keep length and letter case; in production they are sent only for lines matched
against an expected label (game-written text), so no player's name is shaped there. The shape of every line stays on
staging and preview. Boxes and sizes are
geometry. Raw text stays staging-only. No pixel, crop or hash of pixels is recorded.

## Step 2a — the drawn matrix (ARR-06)

`xtask draw-fixture resolutions` writes `apps/agent/fixtures/resolutions/<screen>-<w>x<h>-<client>-<lang>.png` and its
sidecar, for `screen` in `select | in-game`, the eight menu sizes, `client` in `full` (the client is the resolution)
and `window` (the client is 44 px shorter: a title bar took it, as 1080 → 1033 to 1056 on the real prints), `lang` in
`en | pt-br`: 64 fixtures, small PNGs of flat ink on the dark background, drawn with the open font, made-up names.

Where the text is drawn: at the boxes `layout.rs` resolves for that client, **except** `1440x900`, drawn at the
positions read from the maintainer's print (approximate): tabs at y≈20; card 1 title y≈47, name y≈73, level y≈92; card
2 name y≈149, level y≈169 (pitch 76); the cards between x≈1140 and 1392; "Create New" centred on (1272, 757). That one
fixture is the only one that disagrees with the height rule, on purpose: it must read through the wide search areas.

The drawers stop assuming 1920: the sidecar gains `width` (absent = 1920, so every existing sidecar keeps its
meaning). A Rust test in `core` reads all 64 through the sidecar reader and expects the screen and, for `select`, the
cards. The headless agent's fixture lookup (`tests/acceptance/steps/characters-reading.steps.ts`, `characterFixture`)
learns the new folder; no new step is needed.

`scripts/check-images.mjs` must accept the new folder as drawn fixtures the same way it accepts the others.

## Step 2b — the ratchet per height (ARR-07)

`report.rs` adds to the JSON `supported_by_height`: for each `scale-<h>` id, `{correct, refused, wrong}` summed over the
prints (singles only, not combos, so the numbers do not move with the seed's combinations), and the log prints one line
per height. `scripts/agent/ocr-variations-shards.mjs merge` sums the new object and fails when shards disagree on its
keys. No new variation is added, so the run time does not grow (lesson of #107).

New ratchet metrics, context `ocr`, for 720, 768, 864, 900, 1050 and 1080: `ocr.variations.scale-<h>.correct` (floor)
and `ocr.variations.scale-<h>.wrong` (ceiling). Their baseline is the first green run after ARR-01; the entries in
`.quality-baseline.json` are proposed by the orchestrator and answered by the maintainer (the gate asks).

## Step 2c — "not verified yet" (ARR-08)

A pure rule in `domain/src/resolution_status.rs` (new, not a reading module):
`status(width, height) = Proved | NotProved | Unsupported`, `Proved` for the client sizes of the real prints
(1920 × 1033, 1045, 1056, 1080), `Unsupported` outside `supported_size`. The view model (`core/src/view.rs`) shows the
new line when the status is `NotProved`, the frames are usable and no screen was recognised for 60 s (injected
`Clock`). Strings in `apps/agent/src/**/locales/{en,pt-BR}.json`.

## Step 3 — the layout measured on the frame (ARR-09, ARR-10)

After #242 and #243 merge. Sketch, to be detailed by its own design note before its batch starts, with the field
boxes of ARR-02 in hand:

- `domain/src/ui_scale.rs` (new; added to `reading-modules.json`, the maintainer's file): from found lines, the
  measured scale = median line height over the reference line height, cross-checked by the card pitch when two cards
  are found; refused when the two disagree by more than a pinned tolerance.
- `anchors.rs` and `layout.rs` take the measured scale for label-relative positions (the gold band above a name, the
  title band, the field under a label, `line_pad`); `height / 1033` stays as the guess for the search areas.
- Pinning tests first on today's 1920 prints and fixtures (R14.1); the PR carries `ocr-real` and the `ocr-variations`
  counts, total and per height, before and after (R14.2).

## Risks

- **The engine may still misread at 720 and 768** even at 5×: nearest enlargement of 8 px letters has little to work
  with. ARR-07's numbers show it; the answer (bilinear first on small frames, or a second engine) is a later decision.
- **The drawn matrix can be wrong about the game.** It is, by design, only the code's proof. ARR-02's field boxes are
  the correction; ARR-08 keeps the claim honest meanwhile.
- **Span size.** 40 line boxes per OCR call on a search look is the largest span the agent sends. The cap and the
  per-minute bucket bound it; the egress is re-measured.
- **Collision.** Step 1 touches `windows_ocr.rs`, `ocr_pixels.rs`, `capturer.rs`, `watch_screen.rs`, `ports.rs`: #242
  edits `watch_screen.rs` and the `ocr_check`/`ocr_variations` tooling. Step 2b waits for #242 to merge; step 1 rebases
  on it.

## Batches

1. Step 1a (letter size) — T1 to T3.
2. Step 1b (telemetry) — T4 to T9.
3. Step 2 (matrix, ratchet, "not verified yet") — T10 to T16; T13 and T14 after #242 merges.
4. Step 3 (measured layout) — T17 onwards, after #242 and #243 merge, with its design note.
