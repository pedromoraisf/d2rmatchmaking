# Acceptance scenarios for agent-reading-fixes (ADR 023). English Gherkin. Executed as-is by tests/acceptance (playwright-bdd).
# The agent is the headless agent with a drawn fixture screen (xtask draws it; no capture is ever committed); its text reader
# returns the fixture's sidecar text, because Linux has no OCR. How the real font is read is proved by `ocr-real` and
# `ocr-variations` on the maintainer's prints (CI, Windows).
# not-scenario: ARF-03 — a pixel tie-break between round glyphs: the headless agent reads sidecar text, not pixels; proved by Rust unit tests on drawn glyphs and by `ocr-real` and `ocr-variations` counts in the pull request
# not-scenario: ARF-04 — the real font at 1920×1080: proved by `ocr-real` on the selection prints resampled to 1080 and by the maintainer's live test (spec D1)
# not-scenario: ARF-05 — agent tooling: Rust unit tests on the `ocr-check` diagnostic lines
# not-scenario: ARF-06 — the contracts drift check and the unchanged Cargo manifests

Feature: The lobby is not mistaken for the automap
  A player opens the lobby's game-search screen with the agent running. The site must not say the automap is open, and the
  agent reads the game-search screen.

  Background:
    Given "Alice" is signed in and has a paired agent

  @ARF-01 @FR-05 @FR-33 @agent
  Scenario Outline: The game-search screen is reported as no known screen and read as the game-search screen
    Given Alice's agent has capture consent and no room
    When the game shows the game-search fixture "<shot>"
    Then the site shows the agent's screen as "Unknown"
    And the agent reads the game-search screen

    Examples:
      | shot                              |
      | game-search-lobby-corner          |
      | game-search-pt-br-lobby-corner    |

  @ARF-02 @FR-05 @agent
  Scenario Outline: The open automap is still recognised
    Given Alice's agent has capture consent and no room
    When the game shows the fixture "<shot>"
    Then the site shows the agent's screen as "Automap open"

    Examples:
      | shot                |
      | automap-window      |
      | automap-fullscreen  |
