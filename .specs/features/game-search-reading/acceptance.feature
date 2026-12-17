# Acceptance scenarios for game-search-reading (ADR 023). English Gherkin. Executed as-is by tests/acceptance (playwright-bdd).
# The agent is the headless agent with a drawn fixture screen (xtask draws it; no capture is ever committed); its text reader
# returns the fixture's sidecar text, because Linux has no OCR. Nothing of this reading is sent, so the headless agent prints one
# `reading` line per look at the game-search screen (counts and fixed words only, never a game name), and the scenarios read
# that line. How well the real font is read is proved by `ocr-real` and `ocr-variations` on the maintainer's prints (CI, Windows).
# not-scenario: GSR-09 — proved by Rust unit tests that count the text reader's calls per screen, written first as pinning tests
# not-scenario: GSR-10 — proved by `ocr-real` on the prints and a finding in the phase's decisions.md; the shape of a password mark is known only from the prints
# not-scenario: GSR-11 — agent tooling: Rust unit tests of the `ocr_check` and `ocr_variations` expectations (optional print names) and the ratchet's `quality-collect` test
# not-scenario: GSR-13 — proved by `ocr-real` on every print it had and the `ocr-variations` counts before and after in the pull request (CI, Windows)

Feature: The agent reads the game-search screen
  A player opens the game-search screen of the game with the agent running. The agent reads the list of games, the selected
  game and the game's answer to a join attempt, for itself, and sends nothing about it.

  Background:
    Given "Alice" is signed in and has a paired agent

  @GSR-01 @GSR-07 @GSR-08 @FR-33 @NFR-03 @agent
  Scenario Outline: The game-search screen is recognised in every language and window mode
    Given Alice's agent has capture consent and no room
    When the game shows the game-search fixture "<shot>"
    Then the agent reads the game-search screen

    Examples:
      | shot                      |
      | game-search-window        |
      | game-search-fullscreen    |
      | game-search-pt-br-window  |
      | game-search-pt-br-fullscreen |

  @GSR-01 @FR-33 @agent
  Scenario Outline: Other screens are not mistaken for the game-search screen
    Given Alice's agent has capture consent and no room
    When the game shows the fixture "<shot>"
    Then the agent does not read the game-search screen

    Examples:
      | shot                  |
      | select-normal         |
      | in-game-window        |
      | automap-window        |
      | game-search-only-words |
      | menu                  |

  @GSR-02 @FR-33 @agent
  Scenario: Every complete row of the list is read
    Given Alice's agent has capture consent and no room
    When the game shows the game-search fixture "game-search-list"
    Then the agent reads every row of that fixture with its name and its player count

  @GSR-02 @GSR-05 @FR-33 @agent
  Scenario: A row the agent could not read completely is refused and the others are read
    Given Alice's agent has capture consent and no room
    When the game shows the game-search fixture "game-search-list" with one row's count unreadable
    Then the agent reads every other row of that fixture
    And the agent refuses the row whose count was unreadable

  @GSR-02 @GSR-05 @FR-33 @agent
  Scenario: A player count above the game's limit is refused
    Given Alice's agent has capture consent and no room
    When the game shows the game-search fixture "game-search-impossible-count"
    Then the agent refuses the row with the impossible count
    And the agent reads every other row of that fixture

  @GSR-03 @FR-33 @agent
  Scenario: The selected game's details are tied to the selected row
    Given Alice's agent has capture consent and no room
    When the game shows the game-search fixture "game-search-selected"
    Then the agent reads the details of the selected game
    And the details belong to the selected row of that fixture

  @GSR-03 @GSR-05 @FR-33 @agent
  Scenario: Details that cannot be tied to one row are refused
    Given Alice's agent has capture consent and no room
    When the game shows the game-search fixture "game-search-details-ambiguous"
    Then the agent reads no details

  @GSR-04 @FR-33 @agent
  Scenario Outline: The game's answer to a join attempt is read as an outcome
    Given Alice's agent has capture consent and no room
    When the game shows the game-search fixture "<shot>"
    Then the agent reads the answer "<outcome>"

    Examples:
      | shot                         | outcome        |
      | game-search-answer-missing   | does not exist |
      | game-search-answer-full      | full           |
      | game-search-answer-other     | other          |
      | game-search-answer-pt-br-full | full          |

  @GSR-04 @GSR-05 @FR-33 @agent
  Scenario: An answer the agent cannot place is read as no answer
    Given Alice's agent has capture consent and no room
    When the game shows the game-search fixture "game-search-answer-blurred"
    Then the agent reads no answer

  @GSR-05 @FR-33 @agent
  Scenario Outline: A frame the agent cannot read well reads as no rows
    Given Alice's agent has capture consent and no room
    When the game shows the game-search fixture "<shot>"
    Then the agent reads no rows

    Examples:
      | shot                          |
      | game-search-low-contrast      |
      | game-search-covered-by-popup  |
      | game-search-unsupported-size  |

  @GSR-06 @NFR-04 @FR-33 @agent
  Scenario: The agent sends nothing of what it reads
    Given Alice's agent has capture consent and no room
    When the game shows the game-search fixture "game-search-selected"
    Then the agent reads the game-search screen
    And the site shows the agent's screen as "Unknown"
    And the agent has posted no observation

  @GSR-12 @NFR-04 @FR-33 @agent
  Scenario: The reading carries counts and fixed words, never a game name
    Given Alice's agent has capture consent and no room
    When the game shows the game-search fixture "game-search-selected"
    Then the agent's reading line holds only counts and fixed words
    And no game name of that fixture is in the agent's output
