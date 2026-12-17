# Acceptance scenarios for card-level-box (ADR 023). English Gherkin. Executed as-is by tests/acceptance (playwright-bdd).
# The agent is the headless agent with a drawn fixture screen (xtask draws it; no capture is ever committed); its text reader
# returns the fixture's sidecar text, because Linux has no OCR, and a sidecar gives one view of each line. The case of this
# feature is several OCR views of one card disagreeing about the width of its level line, which a sidecar cannot express:
# it is proved by Rust unit tests on `find_cards_in_variants` and by `ocr-real` and `ocr-variations` (CI, Windows).
# not-scenario: CLB-01 — reading logic: Rust unit tests of the variants' merge (a first view with a short level line) and of the card read through it; `ocr-real` and `ocr-variations` on the real prints (CI, Windows)
# not-scenario: CLB-02 — agent telemetry: Rust unit tests of the look's span with the in-memory exporter and of the sanitizer in both tiers

Feature: Both characters of the selection screen are read whichever way the first OCR view clips a level line
  A player with two characters opens the selection screen with the agent running, and the site learns both.

  Background:
    Given "Alice" is signed in and has a paired agent

  @CLB-03 @FR-02 @agent
  Scenario Outline: A client's selection screen keeps reading as before
    Given Alice's agent has capture consent and no room
    When the game shows the fixture "<shot>"
    Then the site shows the agent's screen as "<label>"

    Examples:
      | shot          | label               |
      | select-normal | Character selection |
