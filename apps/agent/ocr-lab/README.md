# OCR lab: the real screenshots

This folder holds the maintainer's real Diablo II: Resurrected screenshots that the OCR check reads
(`apps/agent/README.md`, "The Party panel check"), in **AES-256 encrypted zips** and nothing else but this README: `real-prints.zip`
(the first five screenshots and the generated-name frames, `maintainer-party-<gamename>.png`) and, for what came later,
`real-prints-2.zip`, `real-prints-3.zip`… (`real-prints-<n>.zip`, `n` a whole number from 1 with no leading zero, in lower case, no subfolder of this folder; the first one the maintainer adds is `real-prints-2.zip`, because `real-prints.zip` is the first).
GitHub refuses a file over 100 MB, so new prints go in zips of their own and the first one stays untouched. Every zip has
the same password, the repository secret `OCR_PRINTS_PASSWORD`, never written anywhere in the repository.

## Why this exists

The reading of the Party panel and the selection screen must be proven on real screenshots, and the maintainer's PC
cannot run the check (Windows App Control blocks the unsigned tool; Windows Sandbox failed to install). The `ocr-real`
workflow (`.github/workflows/ocr-real.yml`) opens every zip on a Windows runner, into one folder, runs `ocr-check.exe` on it and
deletes the extracted files.

## The exception and its limits

The rule is "never commit a game screenshot" (`AGENTS.md`, `scripts/check-images.mjs`). The maintainer allowed one
exception on 2026-11-11 (`.specs/phases/F1/decisions.md`): the encrypted zip, and nothing else.

- `scripts/check-encrypted-zip.mjs` (Lefthook pre-commit and the harness tests in CI) refuses any zip here with an
  entry that is not AES-256 encrypted, and any file here other than a zip and this README.
- No PNG/JPG capture is ever committed; `check-images.mjs` is unchanged.
- The workflow never runs for a fork's pull request, gives the password to the extract step only, never uploads the
  extracted folder and deletes it at the end.
- The Actions log is public: `ocr-check` prints, per file, `PASS` or `FAIL` with a reason that names no character name
  and no game name (counts, and whether each card field settled). `--show-reads` prints those reads too; it is for
  local runs only (`ocr-check.exe --show-reads <folder>`, or `D2RMM_OCR_SHOW_READS=1` with `scripts/agent/ocr-check.mjs`)
  and the workflow never passes it.
- Never decrypt the zip into the repository or paste a screenshot, or what it shows, in an issue or a PR.

## The variations job

The second job of the workflow, `ocr-variations`, measures how robust the reading is. For each of the five screenshots it
makes about 500 deterministic variations in memory (seed fixed in `ocr_variations::run::SEED`), reads each one with the same
production reading and verdict rules as the check above, and classifies the result: **correct**, **refused** (the agent said
it could not read it, so it posts nothing) or **wrong** (a false read, the worst outcome). The families are: `scale` (ten
heights from 720 to 2160), `aspect` (4:3 crop, 21:9 pad), `tone` (gamma, brightness, contrast, saturation, colour
temperature), `blur` (gaussian and unsharp), `jpeg` (quality 90 to 30), `noise`, `quantise` (RGB565), `shift` (1 to 3 px),
`border` (cropped or added edges) and `combo` (seeded mixes of two or three families). Run locally on Windows with
`ocr-check.exe --variations [--combos N] [--shard i/n] [--summary out.md] [--json out.json] <folder>`.

- It is sharded. One job read every print and hit the 120-minute cap (19 prints, 5 to 16 minutes each), so the job
  `ocr-variations-shard` is a matrix of 24 Windows jobs. Shard `i` of 24 (`--shard i/24`) reads the prints at position `i - 1`
  modulo 24 of the sorted list of the files present in the folder, so the shards partition the prints whatever their number.
  Each shard decrypts the zip with the same secret and the same step, reads its prints with the same variations and combos,
  and uploads a partial `ocr-variations.json` (`ocr-variations-shard-<i>`) that also carries a `shard` entry (index, count,
  the prints of the folder and the shard's own). Each keeps `timeout-minutes: 120`.
- Per-print budget: the variations of one print may take 20 minutes (`PRINT_BUDGET_MINUTES` in
  `scripts/agent/ocr-variations-shards.mjs`, `--minutes 20` in the workflow). A print over it fails its shard with its name
  and time, so slow reading code still fails, as the old job-wide cap made it.
- The final job keeps the name `ocr-variations` (the required check). It `needs` the matrix and fails if a shard failed,
  was cancelled or uploaded nothing. `scripts/agent/ocr-variations-shards.mjs merge` then rebuilds the one
  `reports/ocr-variations.json` of an unsharded run (sums, per-print tables, variants) and fails when a shard is missing or
  repeated, when shards disagree on the folder, seed or combos, or when a print is assigned or counted twice or not at all.
  Locally, run each shard on a folder with `--shard i/n` and merge the partials with the script.

- It is held to the quality ratchet (context `ocr`): after the merge the job writes the merged JSON to `reports/ocr-variations.json`
  and runs `quality-collect` and `quality-ratchet --context ocr`. The metrics `ocr.variations.wrong` (ceiling) and
  `ocr.variations.correct` (floor) read `/supported/wrong` and `/supported/correct`, the totals without the
  `unsupported-size` refusals (the log's `Supported totals:` line). More wrong reads or fewer correct ones fail the job; the
  five-file `ocr-real` check is untouched.
- Privacy limits: a variation lives in memory only while it is read, then it is dropped; none is written to disk, uploaded or
  committed. The log, the job summary and the JSON hold counts, family names, variant ids (`gamma-0.8`, `combo-017`),
  screenshot file names, outcome classes and reason classes only: no pixel and no read text beyond what follows. The summary
  lists the reason classes of the refused and of the wrong reads per screenshot, most frequent first. The per-print and all-prints refusal lines and the `refusal_reasons` JSON field (also in the merged shards) keep the `chat-no-phrase` ops out and count every `chat-no-phrase:<ops>` under the bare `chat-no-phrase`, because those ops may carry characters that do not come from a public string.
- What a reason may print, because it is public already: a card read that differs names the value read for its title,
  class and level (game vocabulary: `card0-title=None`, `card0-level=86`); a name is only `name=card0`, `name=card1` (it
  equals an expected card's name, committed in `src/ocr_check.rs`) or `name=other`, never the text. A Party field one or
  two edits from the room name appends the edit operations against the Party room name `PARTY_ROOM_NAME` (committed in the
  same file), `field-other-1-edit:sub(o>0)@9`, with characters outside `[a-z0-9 ]` printed as `?`. For the Party frames
  the JSON also has `field_variants`, the class of each OCR variant's reading in reader order (nearest 3x, bilinear 3x,
  nearest 4x, bilinear 4x, nearest 5x, bilinear 5x): `match`, `masked`, `blank`, `1-edit`, `2-edits` or `far`; the summary
  counts them per variant for the revealed screenshots. Nothing else read is ever printed. The selection screens have no
  per-variant card results (`FrameReading` holds only the settled cards), so they have no such table.
- The artifacts are the partial `ocr-variations-shard-<i>` files and the merged `ocr-variations` (14 days), counts only. The
  extracted screenshots are never uploaded and are deleted at the end of each shard.

## Replacing the zip, or adding one (maintainer)

1. Put the screenshots, named as in `apps/agent/README.md`, in a folder (no subfolders), plus the optional
   `maintainer-party-<gamename>.png` frames of generated game names (recommended: `mmbaalh-19`, `mmchaosh-20`,
   `mmcowsh-38`, `mmtzh-47`, `mmheraldsh-56`, `mmpvpn-10`, `mmbaalm-99`, which cover every glyph the API can generate). Each
   is checked against the name in its file name; the variations job counts them in the same totals and tables, and a
   reason's edit operations are then printed against that file's expected name (a generated name is public).
2. With 7-Zip, add them to an archive: format **zip**, encryption method **AES-256**, password = the value of the
   repository secret `OCR_PRINTS_PASSWORD` (change the secret and **every** zip together if you want a new password). Tick
   nothing else; do not use ZipCrypto.
3. **New prints go in a new zip; do not rebuild `real-prints.zip`.** Name it `real-prints-2.zip` (the next free number:
   `real-prints-3.zip`, …) and commit it at `apps/agent/ocr-lab/real-prints-<n>.zip`. Keep each under 25 MB, well below
   GitHub's 100 MB limit for one file. `real-prints.zip` is only replaced when the prints it holds change.
4. **The zips are opened into one folder, flat**, so no file name may be in two zips, nor twice in one (a folder inside a zip
   does not count: `real-prints/a.png` and `a.png` are the same name, and case is ignored). The sensor
   (`scripts/check-encrypted-zip.mjs`, run by the pre-commit hook and by the harness tests in CI) checks every zip as AES-256,
   refuses a zip named otherwise and refuses a repeated name, naming the zips. The optional
   `maintainer-gamesearch-expected.json` may be in any one of them, and in only one.

## The game-search prints (game-search-reading)

The archive may also hold the game-search screen's prints, named `maintainer-gamesearch-<en|pt>-<window|full>-<case>.png` with
`<case>` one of `list-top`, `list-scrolled`, `selected`, `answer-missing`, `answer-full`, `answer-other`. They are **optional**:
an archive without them passes both jobs, and one present is read by the same two jobs.

- What each print must read is in the optional file `maintainer-gamesearch-expected.json`, **inside the encrypted zip** with the
  prints (the rows are other players' game names, which never enter the repository): `{ "<print>.png": { "rows": [{ "name",
"players" }], "selected": <row index> } }`. Without the file, `ocr-check` checks counts only: the screen is recognised, a list
  has a row, a selected print has a selected row with its details tied, an answer print reads the outcome its name says.
  **The format of `maintainer-gamesearch-expected.json`** (the maintainer creates it; one JSON object, one entry per print that has an
  expectation, keyed by the print's exact file name; a print with no entry is checked on counts only):

  - `rows`: the rows the print shows, **top to bottom as they are on screen**, each `{ "name": <the game's name as written>,
"players": <the count, a whole number from 1 to 8> }`. A print with a scrolled list holds only the rows it shows.
  - `selected` (optional, whole number from 0): the index in `rows` of the selected game; leave it out when none is selected.
  - Nothing else is read; an entry with a row lacking its name or its count is ignored whole, and so is a file that is not JSON.
  - The file lives **inside the encrypted zip only**: the names are other players' games, so it is never committed, printed or
    pasted. The check prints counts, never a name from it.

  An example with made-up names (these are not real games):

  ```json
  {
    "maintainer-gamesearch-en-window-list-top.png": {
      "rows": [
        { "name": "Sample Alpha", "players": 2 },
        { "name": "Sample Bravo", "players": 8 },
        { "name": "Sample Charlie", "players": 5 }
      ]
    },
    "maintainer-gamesearch-pt-full-selected.png": {
      "rows": [
        { "name": "Exemplo Um", "players": 1 },
        { "name": "Exemplo Dois", "players": 3 }
      ],
      "selected": 1
    }
  }
  ```

  A print of an answer dialog (`...-answer-full.png`) needs no entry: its name says the outcome it must read.

- `ocr-check` prints counts and fixed words only (`rows 6/6, refused 0, wrong 0`), never a game name.
- In `ocr-variations` a game-search print is classified correct, refused or wrong like the others, but **counted apart**: the
  report's `gameSearch` section (`variations`, `correct`, `refused`, `wrong`) is not part of `supported`, so adding prints never
  moves the ratchet's existing numbers. The maintainer adds the game-search metrics to `.quality-baseline.json` after the first
  green run (the correct count as a floor, wrong at 0), reading `/gameSearch/correct` and `/gameSearch/wrong`.
- Each print adds 5 to 16 runner minutes to its shard (lesson): count them against the shard budget before adding many.
