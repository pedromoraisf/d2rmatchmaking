# Acceptance scenarios for pt-br-select-screen (ADR 023). English Gherkin. Executed as-is by tests/acceptance (playwright-bdd).
# The agent is the headless agent with a drawn fixture screen (xtask draws it; no capture is ever committed); its text reader
# returns the fixture's sidecar text, because Linux has no OCR. The headless agent reads with the words the app ships
# (English, with the pt-BR file as its fallback), as the product does. That the real pt-BR client says those words, and how
# the real font is read, is proved by `ocr-real` and `ocr-variations` on the maintainer's pt-BR prints (CI, Windows).
# not-scenario: PBS-05 — agent tooling: Rust unit tests of the `ocr_check` verdict and expectations and of the `ocr_variations` classification for the pt-BR file names, with the shipped pack
# not-scenario: PBS-06 — agent tooling: `xtask` tests (every glyph of the pt-BR words has an outline in the fixture font; the drawn fixtures are reproducible) and `scripts/check-images.mjs`
# not-scenario: PBS-07 — agent tooling: Rust unit tests on the diagnostics lines of a pt-BR print (counts and fixed words only)

Feature: A pt-BR client's character selection screen is read
  A player with the game in Brazilian Portuguese opens the character selection screen with the agent running, and the site
  learns their characters, from a database that knows none.

  Background:
    Given "Alice" is signed in and has a paired agent

  @PBS-01 @FR-02 @agent
  Scenario Outline: The pt-BR selection screen is recognised in every window mode
    Given Alice's agent has capture consent and no room
    When the game shows the fixture "<shot>"
    Then the site shows the agent's screen as "Character selection" within 20 seconds

    Examples:
      | shot                       |
      | select-pt-br               |
      | select-pt-br-window        |
      | select-pt-br-fullscreen    |

  @PBS-02 @FR-02 @agent
  Scenario: Every complete card of the pt-BR selection screen is registered
    Given Alice's agent has capture consent and no room
    When the game shows the character selection screen fixture "select-pt-br"
    Then the site lists every character of that fixture with its fields

  @PBS-02 @FR-02 @agent
  Scenario: A pt-BR card the agent could not read completely is not registered
    Given Alice's agent has capture consent and no room
    When the game shows the character selection screen fixture "select-pt-br" with one card's level unreadable
    Then the site lists every other character of that fixture
    And the site does not list the character whose level was unreadable

  @PBS-03 @FR-02 @FR-09 @agent
  Scenario: The pt-BR difficulty popup sets the character's unlocked difficulties
    Given Alice's agent has capture consent and no room
    And the game showed the character selection screen fixture "select-pt-br"
    When the game shows the difficulty popup fixture "select-pt-br-difficulty" for the selected character
    Then the site shows that character with the difficulties of that fixture unlocked

  @PBS-04 @FR-02 @agent
  Scenario Outline: An English client keeps reading as before
    Given Alice's agent has capture consent and no room
    When the game shows the fixture "<shot>"
    Then the site shows the agent's screen as "<label>"

    Examples:
      | shot          | label               |
      | select-normal | Character selection |
      | in-game       | In game             |
      | automap       | Automap open        |
      | menu          | Unknown             |

  @PBS-08 @FR-02 @agent
  Scenario: A fresh pt-BR account lists its characters from an empty database
    Given Alice's agent has capture consent and no room
    Then the site shows no characters for Alice
    When the game shows the character selection screen fixture "select-pt-br"
    Then the site lists every character of that fixture with its fields
