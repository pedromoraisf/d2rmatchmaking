# Acceptance scenarios for any-resolution-reading (ADR 023). English Gherkin. Executed as-is by tests/acceptance (playwright-bdd).
# The agent is the headless agent with a drawn fixture screen (xtask draws it; no capture is ever committed); its text reader
# returns the fixture's sidecar text, because Linux has no OCR. How well the real font is read at each size is proved by
# `ocr-variations` per height (ARR-07) and by the field telemetry (ARR-02), not here.
# not-scenario: ARR-01 — proved by Rust unit tests of the enlargement factor per height and by the `ocr-real` and `ocr-variations` counts before and after (CI, Windows)
# not-scenario: ARR-02 — proved by Rust unit tests with the in-memory exporter and the sanitizer tests of both tiers
# not-scenario: ARR-03 — proved by Rust unit tests of the nearest-word tags and line shapes with the in-memory exporter
# not-scenario: ARR-04 — proved by the sanitizer tests per tier and a source-rule test of the new span keys
# not-scenario: ARR-05 — proved by Rust unit tests of the sampler
# not-scenario: ARR-07 — proved by Rust unit tests of the report and the per-height ratchet metrics (CI, `ocr-variations`)
# not-scenario: ARR-08 — proved by a Vitest of the agent window in English and pt-BR and a Rust unit test of the rule
# not-scenario: ARR-09 — proved by Rust unit tests on the drawn matrix with shifted layouts and by `ocr-real` and `ocr-variations` (CI, Windows)
# not-scenario: ARR-10 — proved by `ocr-real` on every real print and the `ocr-variations` wrong ceiling, total and per height (CI, Windows)

Feature: The agent reads the game at every resolution the game offers
  A player picks any resolution of the game's video menu, in a window or full screen, in English or Portuguese, and the
  site shows the screen the agent sees and the characters it read.

  Background:
    Given "Alice" is signed in and has a paired agent

  @ARR-06 @FR-05 @NFR-03 @NFR-12 @agent
  Scenario Outline: The selection screen is recognised at every game resolution
    Given Alice's agent has capture consent and no room
    When the game shows the fixture "<shot>"
    Then the site shows the agent's screen as "Character selection" within 20 seconds

    Examples:
      | shot                           |
      | select-1280x720-full-en        |
      | select-1280x800-window-pt-br   |
      | select-1366x768-full-pt-br     |
      | select-1440x900-window-pt-br   |
      | select-1600x900-window-en      |
      | select-1760x990-full-en        |
      | select-1680x1050-window-en     |
      | select-1920x1080-full-pt-br    |

  @ARR-06 @FR-05 @NFR-03 @NFR-12 @agent
  Scenario Outline: The in-game screen is recognised at every game resolution
    Given Alice's agent has capture consent and no room
    When the game shows the fixture "<shot>"
    Then the site shows the agent's screen as "In game" within 20 seconds

    Examples:
      | shot                            |
      | in-game-1280x720-window-pt-br   |
      | in-game-1280x800-full-en        |
      | in-game-1366x768-window-en      |
      | in-game-1440x900-full-en        |
      | in-game-1600x900-full-pt-br     |
      | in-game-1760x990-window-pt-br   |
      | in-game-1680x1050-full-pt-br    |
      | in-game-1920x1080-window-en     |

  @ARR-06 @FR-02 @NFR-12 @agent
  Scenario Outline: The characters are read at a small and at a 16:10 resolution
    Given Alice's agent has capture consent and no room
    When the game shows the character selection screen fixture "<shot>"
    Then the site lists every character of that fixture with its fields

    Examples:
      | shot                           |
      | select-1280x720-full-en        |
      | select-1440x900-window-pt-br   |
