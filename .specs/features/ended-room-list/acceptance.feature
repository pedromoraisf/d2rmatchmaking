# Acceptance scenarios for ended-room-list (ADR 023). Steps: tests/acceptance/steps/room-list-screen.steps.ts,
# tests/acceptance/steps/open-rooms-screen.steps.ts and tests/acceptance/steps/ended-room-list.steps.ts.

Feature: A player whose last room ended is back on the room list, and is told so
  An ended room (closed or expired) frees the player (INV-04). The site shows the room list, its filters, "Create a
  room" and quick match, with a notice that the player has no open room, only ended ones.

  Background:
    Given the platform is running with a fake clock
    And a signed-in player "Ana" in the Americas whose Sorceress is level 80 on ladder in the Lord of Destruction era

  @ERL-01 @ERL-02 @FR-25 @web
  Scenario Outline: A player whose last room ended lands on the room list with the notice
    Given Ana's last room is <stage>
    When she opens the site
    Then she sees the room list with its filters, "Create a room" and "Quick match"
    And she sees the notice that she has no open room, only ended ones

    Examples:
      | stage   |
      | closed  |
      | expired |

  @ERL-02 @RLU-07 @FR-25 @web
  Scenario: The notice is in Portuguese for a player who chose Portuguese
    Given Ana's last room is closed
    And Ana chose Portuguese
    When she opens the site
    Then the notice that she has no open room is in Portuguese

  @ERL-03 @FR-18 @web
  Scenario: Putting the ended room away keeps the list and the notice
    Given Ana's last room is closed
    And she opens the site
    When she puts the ended room away
    Then she sees the room list with its filters, "Create a room" and "Quick match"
    And she sees the notice that she has no open room, only ended ones
    When she reloads the page
    Then she sees the room list with its filters, "Create a room" and "Quick match"
    And she sees the notice that she has no open room, only ended ones

  @ERL-01 @ERL-04 @FR-37 @web
  Scenario: Creating a room from the list after an ended room
    Given Ana's last room is closed
    And she opens the site
    When Ana presses "Create a room"
    And she chooses Baal, Hell and the tags "teleporter" and "fast-runs"
    And she presses "Create"
    Then she is on the room screen of her new room
    And she does not see the notice that she has no open room

  @ERL-01 @FR-06 @web
  Scenario: Quick match is offered after an ended room
    Given Ana's last room is expired
    When she opens the site
    Then "Quick match" is enabled and opens the quick match step

  @ERL-05 @ERL-06 @NFR-01 @api
  Scenario: The newest room is still the one the API answers
    Given Ana's agent is paired and online and her site is open
    And Ana was in three rooms that ended, one after the other
    And she then created a fourth room from the list
    When the site reads Ana's room
    Then it is the fourth room
