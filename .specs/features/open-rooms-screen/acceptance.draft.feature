# Scenarios of open-rooms-screen, waiting for their steps. They are not `acceptance.feature` yet: a feature's file reaches the
# phase branch together with its steps (lessons), and playwright-bdd fails generation on a scenario with no step.
# They moved here unchanged from open-rooms (its T11); the screen's last batch renames this file and adds the steps.

Feature: A player creates an open room or joins one directly from the list
  On the room list a signed-in player creates a room with an activity, a difficulty and predefined tags, and joins a row
  directly, in the approved identity.

  Background:
    Given the platform is running with a fake clock
    And a signed-in player "Ana" in the Americas whose Sorceress is level 80 on ladder in the Lord of Destruction era
    And Ana's agent is paired and online and her site is open


  @OPW-01 @FR-37 @web
  Scenario: Creating a room from the list
    Given Ana is on the room list
    When Ana presses "Create a room"
    And she chooses Baal, Hell and the tags "teleporter" and "fast-runs"
    And she presses "Create"
    Then she is on the room screen of her new room
    And the form showed her character's ladder, core and Lord of Destruction era read-only

  @OPW-02 @FR-37 @FR-09 @web
  Scenario: The form offers only what the character may do
    Given Ana's character has unlocked Normal and Nightmare
    When Ana opens the create form
    Then the difficulties offered are Normal and Nightmare
    And the activities offered are Baal, Chaos, Cows, Terror Zone, Heralds, Duel 1v1, Duel 2v2 and Arena 6
    And she cannot choose a fourth tag after three

  @OPW-02 @FR-37 @FR-31 @web
  Scenario Outline: The create button is disabled with its reason
    Given <condition>
    When Ana opens the create form
    Then "Create" is disabled and says <reason>

    Examples:
      | condition                                        | reason                                      |
      | Ana's character has no declared ladder and era   | "Declare the ladder and era on your profile" |
      | Ana's agent is offline                           | "Your agent is offline"                     |
      | Ana is already in a room                         | "You are already in a room"                 |

  @OPW-03 @FR-26 @web
  Scenario: Joining a room from its row
    Given Ana is on the room list with an open Baal room of Bruno that her character fits
    When Ana presses "Join" on that row
    Then she is on the room screen of that room

  @OPW-03 @FR-26 @web
  Scenario Outline: A row that cannot be joined says why
    Given Ana is on the room list with <row>
    Then the "Join" of that row is disabled and says <reason>

    Examples:
      | row                                              | reason                            |
      | a full room                                      | "Full"                            |
      | a PvP room that already started                  | "Already started"                 |
      | a room of another ladder                         | "Different ladder"                |

  @OPW-03 @FR-26 @web
  Scenario: A join refused after the click keeps the player on the list
    Given Ana is on the room list with a room that fills up just before she joins
    When Ana presses "Join" on that row
    Then she sees "This room is full" and stays on the list

  @OPW-04 @FR-37 @web
  Scenario: A row shows its tags
    Given Ana is on the room list with a room tagged "teleporter" and "chill"
    Then that row shows the tags "Teleporter" and "Chill"

  @OPW-05 @FR-37 @web
  Scenario: The empty state's call to create a room works
    Given Ana is on the room list and no room is open
    When Ana presses "Create a room" in the empty state
    Then the create form is open

  @OPW-06 @NFR-12 @NFR-13 @web
  Scenario: The form works in Portuguese, by keyboard, on a phone
    Given Ana's language is Portuguese and her screen is 390 pixels wide
    When she creates a room using only the keyboard
    Then every label of the form is in Portuguese
    And the page does not scroll sideways
