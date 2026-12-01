# Draft scenarios for era-change (ADR 023). They move to acceptance.feature, replacing its stub, together with their steps in the
# last task. Not read by playwright-bdd while they are in this file.
# not-scenario: ERC-08 — unit test: the use case holds no ratings port, so a change cannot reach a rating
# not-scenario: ERC-10 — unit tests with an in-memory span exporter and a stubbed browser tracer
# not-scenario: ERC-11 — `pnpm contracts:check` and `openapi.int.test.ts`

Feature: A player changes the era of a character after declaring it
  The ladder stays declared once; the era can change while the character is not in a queue, a ready check or a room.

  Background:
    Given "Alice" is signed in and has a paired agent
    And Alice's agent has registered "Sorc" a level 85 softcore Sorceress with Normal and Nightmare unlocked
    And Alice has declared "Sorc" as ladder, Expansion

  @ERC-01 @FR-02 @api
  Scenario: The era of a declared character changes and the ladder stays
    When Alice changes the era of "Sorc" to Reign of the Warlock
    Then the answer is "204"
    And "Sorc" is ladder, Reign of the Warlock

  @ERC-02 @FR-02 @api
  Scenario: A second declaration cannot change the ladder
    When Alice declares "Sorc" as non-ladder, Expansion from the site
    Then the answer is "409"
    And "Sorc" is ladder, Expansion

  @ERC-02 @FR-02 @api
  Scenario: The era route takes no ladder
    When Alice changes the era of "Sorc" to classic and also sends a ladder
    Then the answer is "400"
    And "Sorc" is ladder, Expansion

  @ERC-03 @FR-02 @api
  Scenario: A character that was never declared goes through the first declaration
    Given Alice's agent has registered "Hammer" a level 88 hardcore Paladin with Normal, Nightmare and Hell unlocked
    When Alice changes the era of "Hammer" to classic
    Then the answer is "409"
    And "Hammer" has no ladder or era declared

  @ERC-04 @FR-02 @api
  Scenario Outline: The era cannot change while the character is in use
    Given <situation>
    When Alice changes the era of "Sorc" to Reign of the Warlock
    Then the answer is "409"
    And "Sorc" is ladder, Expansion

    Examples:
      | situation                                          |
      | Alice waits in the queue with "Sorc"               |
      | Alice is in a ready check with "Sorc"              |
      | Alice is in an open room with "Sorc"               |

  @ERC-04 @FR-02 @api
  Scenario: The era changes once the character has left the queue
    Given Alice waits in the queue with "Sorc"
    And Alice leaves the queue
    When Alice changes the era of "Sorc" to Reign of the Warlock
    Then the answer is "204"
    And "Sorc" is ladder, Reign of the Warlock

  @ERC-05 @FR-02 @api
  Scenario: Asking for the era already declared changes nothing
    When Alice changes the era of "Sorc" to Expansion
    Then the answer is "204"
    And "Sorc" is ladder, Expansion

  @ERC-06 @NFR-06 @api
  Scenario Outline: A change that is not the player's or not from the site changes nothing
    Given "Bob" is signed in and has a paired agent
    And Bob's agent has registered "Hammer" a level 88 hardcore Paladin with Normal, Nightmare and Hell unlocked
    And Bob has declared "Hammer" as ladder, Expansion
    When <who> changes the era of "Hammer" to classic <how>
    Then the answer is "<status>"
    And "Hammer" is ladder, Expansion

    Examples:
      | who   | how                 | status |
      | Alice | from the site       | 404    |
      | Bob   | without a session   | 401    |
      | Bob   | from another origin | 403    |

  @ERC-06 @FR-02 @api
  Scenario: An era that is not one of the three is refused
    When Alice changes the era of "Sorc" to "lod2"
    Then the answer is "400"
    And "Sorc" is ladder, Expansion

  @ERC-07 @FR-02 @web
  Scenario: The profile changes the era, by keyboard only
    When Alice opens the profile and, using only the keyboard, changes the era of "Sorc" to Reign of the Warlock
    Then she sees "Sorc" as ladder, Reign of the Warlock
    And "Sorc" offers no control to change the ladder

  @ERC-07 @FR-02 @web
  Scenario: Save stays off until a different era is chosen
    When Alice opens the profile and chooses "Change" for "Sorc"
    Then "Save" is off for "Sorc"
    And the era chosen for "Sorc" is Expansion

  @ERC-07 @FR-02 @web
  Scenario: A refused change says why and keeps the choice open
    Given Alice waits in the queue with "Sorc"
    When Alice opens the profile and tries to change the era of "Sorc" to Reign of the Warlock
    Then she sees "This character is in the queue, a ready check or a room. Leave it first, then change the era." on "Sorc"
    And she sees "Sorc" as ladder, Expansion

  @ERC-09 @NFR-12 @NFR-13 @web
  Scenario: The control works in Portuguese on a phone
    Given Alice's language is Portuguese and her screen is 390 pixels wide
    When Alice opens the profile and changes the era of "Sorc" using only the keyboard
    Then every label of the control is in Portuguese
    And the page does not scroll sideways
