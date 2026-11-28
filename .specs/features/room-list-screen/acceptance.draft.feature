# Scenarios of room-list-screen, waiting for their steps. They are not `acceptance.feature` yet: a feature's file reaches the
# phase branch together with its steps (lessons), and playwright-bdd fails generation on a scenario with no step.
# They move here from room-list unchanged; the screen's last batch renames this file and adds the steps.

Feature: The room list screen shows the open rooms of a player's region, live
  The screen is the main one for a signed-in player: rows, filters, the fit of the active character, the empty state with its two
  calls, and the list changing within two seconds of the stream.

  Background:
    Given the platform is running with a fake clock
    And a signed-in player "Ana" in the Americas whose Sorceress is level 80 on ladder in the Lord of Destruction era


  @RLU-06 @NFR-01 @web
  Scenario: A change older than the snapshot is not applied
    Given a client holds a list with sequence number 7
    When it receives a change with sequence number 7
    Then it ignores that change
    When it receives a change with sequence number 8
    Then it applies that change

  @RLU-01 @FR-25 @web
  Scenario: The room list is where a signed-in player lands
    Given Ana is signed in
    When she opens the site
    Then she sees the room list with her agent's status and her profile chip

  @RLU-02 @FR-25 @FR-35 @web
  Scenario: A row says what the room is
    Given a Baal room on Hell with 3 of 8 players is listed
    When Ana looks at the list
    Then she sees its origin mark, its game name, Baal, Hell, ladder, softcore, its era, its stage and "3 / 8"

  @RLU-02 @FR-25 @web
  Scenario: A room that cannot take a join says so
    Given a PvP duel that is active with a free slot is listed
    When Ana looks at the list
    Then its row says it does not accept a join now

  @RLU-03 @FR-25 @web
  Scenario: Filters narrow the list as the player chooses
    Given rooms of several activities and difficulties are listed
    When Ana chooses the activity Baal and the difficulty Hell
    Then only the Hell Baal rooms are shown

  @RLU-03 @FR-25 @web
  Scenario: Only rooms with a free slot and only rooms my character can join
    Given a Baal room she fits and a Chaos room she does not fit are listed
    When Ana chooses only rooms my character can join
    Then only the Baal room is shown

  @RLU-04 @FR-25 @web
  Scenario: A room the character does not fit says why
    Given a room on hardcore ladder is listed and Ana's active character is softcore
    When Ana looks at the list
    Then the row says her character does not fit, and why

  @RLU-05 @FR-25 @web
  Scenario: No room matches
    Given no room is listed
    When Ana looks at the list
    Then she sees the empty state with "Create a room" and "Quick match"
    And both are disabled with the reason shown until their features exist

  @RLU-06 @FR-25 @NFR-01 @web
  Scenario: The list follows the stream
    Given Ana is looking at the list with a Baal room of 3 of 8 players
    When a fourth player joins that room
    Then within 2 seconds her list shows "4 / 8"

  @RLU-06 @NFR-01 @web
  Scenario: A reconnect takes the list again
    Given Ana is looking at the list
    When her site's stream is cut and comes back
    Then her list is the server's list as it stands

  @RLU-07 @NFR-12 @web
  Scenario: The list speaks Portuguese
    Given Ana's language is Brazilian Portuguese
    When she looks at the list
    Then every label, filter and message is in Portuguese

  @RLU-08 @NFR-13 @web
  Scenario: The list is usable with the keyboard alone
    Given a list with several rooms
    When Ana uses only the keyboard
    Then she can reach every filter and every row, and see where she is

  @RLU-08 @NFR-13 @web
  Scenario: The list fits a phone
    Given Ana has a list with several rooms
    When she opens it on a 390 pixel wide screen
    Then the page does not scroll sideways
    And only the room table scrolls inside its own box
