# Draft scenarios for quick-match (ADR 023). They move to acceptance.feature, replacing its stub, together with their steps in
# the last task. Not read by playwright-bdd while they are in this file.

Feature: A player finds a match from the room list with quick match

  Background:
    Given the platform is running with a fake clock
    And a signed-in player "Ana" in the Americas whose Sorceress is level 80 on ladder in the Lord of Destruction era
    And Ana's agent is paired and online and her site is open
    And Ana is on the room list

  @QMT-01 @FR-06 @FR-07 @web
  Scenario: The filters set the activity and the difficulty
    Given Ana filters the list by Baal and Hell
    When she presses "Quick match"
    Then the short step shows Baal and Hell read-only
    And it asks for her role and the minimum level only

  @QMT-01 @FR-06 @web
  Scenario: An open filter is asked in the short step
    Given Ana has no activity and no difficulty filter
    When she presses "Quick match"
    Then the short step asks for the activity and the difficulty

  @QMT-01 @FR-06 @web
  Scenario Outline: Quick match is disabled with the reason
    Given <situation>
    Then "Quick match" is disabled and shows "<reason>"

    Examples:
      | situation                                    | reason                         |
      | Ana's character has not declared ladder and era | declare ladder and era first |
      | Ana's agent is offline                       | your agent is offline          |
      | Ana is already in a room                     | you are already in a room      |

  @QMT-02 @FR-06 @web
  Scenario: A PvP quick match asks for format and rules
    Given Ana filters the list by PvP and Hell
    When she presses "Quick match"
    Then the short step asks for the format and the rules
    And "Search" is disabled until both are chosen

  @QMT-02 @FR-07 @web
  Scenario: The minimum level cannot go under the floor
    Given Ana filters the list by Baal and Hell
    When she presses "Quick match" and types a minimum level under the floor of Hell
    Then "Search" is disabled and the floor is shown

  @QMT-02 @web
  Scenario: The short step closes without queuing
    When Ana presses "Quick match" and then Escape
    Then no ticket exists for Ana

  @QMT-03 @FR-07 @web
  Scenario: Searching shows the banner
    Given Ana filters the list by Baal and Hell
    When she presses "Quick match", chooses the role teleporter, a minimum level and presses "Search"
    Then a ticket exists for Ana with Baal, Hell and her Sorceress
    And the list shows the searching banner

  @QMT-03 @web
  Scenario: A refused search keeps the step open with the reason
    Given the API refuses the ticket because the pool is full
    When Ana presses "Search" in the short step
    Then the short step stays open and shows the reason

  @QMT-04 @FR-06 @web
  Scenario: Ana keeps browsing while she searches
    Given Ana is searching
    When she changes the list's filters
    Then the list follows the filters and the banner stays
    And the banner shows the time waited and the players in her pool

  @QMT-04 @web
  Scenario: Leaving the queue brings the button back
    Given Ana is searching
    When she presses "Leave queue"
    Then the banner is gone and "Quick match" is back

  @QMT-05 @FR-26 @web
  Scenario: Joining a room cancels the search
    Given Ana is searching and an open room fits her
    When she joins that room from the list
    Then the banner is gone within 2 seconds
    And she sees that her search ended because she joined a room

  @QMT-05 @web
  Scenario: A silent agent ends the search with the reason
    Given Ana is searching
    When her agent goes offline
    Then the banner is gone and she sees that the search ended because her agent went offline

  @QMT-06 @FR-12 @web
  Scenario: The ready check opens over the list
    Given Ana is searching and a group forms with her
    Then the ready check is shown over the blurred list with the countdown and "Accept"
    And no page of the site is the ready check's

  @QMT-06 @FR-12 @web
  Scenario: The ready check appears over another screen
    Given Ana is on her profile and a group forms with her
    Then the ready check is shown over the profile

  @QMT-07 @FR-12 @web
  Scenario: Everyone accepts and the room opens
    Given a ready check is open for Ana and her group
    When every member accepts
    Then Ana is on the room screen of her group

  @QMT-07 @FR-13 @web
  Scenario: A member declines with no penalty
    Given a ready check is open for Ana and her group
    When another member declines
    Then Ana sees that the others went back to the top of the queue
    And the banner is back with her ticket

  @QMT-07 @FR-13 @web
  Scenario: No answer costs five minutes
    Given a ready check is open for Ana and her group
    When the minute passes and Ana did not answer
    Then she sees that she waits five minutes before searching again
    And "Quick match" is disabled with the time left

  @QMT-08 @web
  Scenario: The matchmaking page is gone
    When Ana opens the old matchmaking address
    Then she lands on the room list
    And no menu entry, link or panel of the matchmaking page exists

  @QMT-09 @NFR-12 @NFR-13 @web
  Scenario: Pt-BR, keyboard and a narrow screen
    Given Ana's language is Portuguese and her screen is 390 pixels wide
    When she opens the short step and the searching banner using the keyboard only
    Then every string is in Portuguese and the page does not scroll sideways
