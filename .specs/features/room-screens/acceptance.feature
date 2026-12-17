# Acceptance scenarios for room-screens (ADR 023). English Gherkin. Executed as-is by tests/acceptance (playwright-bdd).
# Players reach a room by a ready check, each with an online headless agent reading drawn Party fixtures; the stack's
# clock moves the time. Steps are written in batch 1; the room's behaviour itself is proved by lobby-rooms.
#
# not-scenario: RSC-21 — proved by the token checker and its shrinking legacy list (`pnpm lint`), the stories of the stepper and the party tile, and the dependency-cruiser rule; room.css is deleted
# not-scenario: RSC-23 — proved by the contrast manifest tests of the new components (every colour token their CSS uses is covered, AA)
# not-scenario: RSC-27 — proved by the contract tests and the OpenAPI drift check, and by API unit and integration tests that the reserved name is the one the host's next run uses

Feature: The room and the run in progress, from the approved identity
  The player sees the room before the game, the run in progress and the ways a room ends, in their language, by
  mouse or keyboard, on a desktop or a phone.

  Background:
    Given Alice and Bob accepted a ready check for a GM duel on Hell in the Americas, Alice first
    And each has a headless agent with capture consent

  @RSC-01 @FR-18 @FR-15 @web
  Scenario: The host and the member see the headline of their role
    Given the room is Awaiting host
    When Alice and Bob open the site
    Then Alice's room screen says to create the game and offers "Close room" and "Leave room"
    And Bob's room screen says he is waiting for the host and offers "Leave room" only
    And both show the room's activity and difficulty

  @RSC-02 @FR-15 @web
  Scenario: The stage is told by four steps
    Given the room is Awaiting host
    When Bob opens the site
    Then Bob sees the steps Formed, Awaiting host, Created and Active
    And Formed is marked reached, Awaiting host is the current step and Created and Active are marked to come
    And the current step is exposed to assistive technology as the current step
    When the host's agent sees the game name in the Party panel
    Then Created becomes the current step

  @RSC-03 @FR-14 @web
  Scenario: The game name can be copied
    Given the room is Awaiting host
    When Bob opens the site
    Then Bob sees the room's game name with "No password" and a copy button
    When Bob presses the copy button
    Then Bob sees that the game name was copied

  @RSC-03 @FR-14 @web
  Scenario: A browser that refuses the clipboard leaves the name selected
    Given the room is Awaiting host
    And Bob's browser refuses clipboard writes
    When Bob opens the site and presses the copy button
    Then Bob is told to press Ctrl+C
    And the game name is selected

  @RSC-04 @FR-14 @FR-16 @FR-17 @web
  Scenario: Each role sees its own three steps
    Given the room is Awaiting host
    When Alice and Bob open the site
    Then Alice sees to create a public game with the exact name and no password, to open the Party panel, and the 3-minute rule
    And Bob sees to join the game with the exact name, to open the Party panel, and that the screen updates by itself

  @RSC-05 @FR-16 @FR-18 @web
  Scenario: The party shows each member's class, level and marks
    Given the room is Awaiting host
    When Bob opens the site
    Then Bob sees two party tiles in join order, each with a class code, the class and the level
    And Alice's tile carries the host mark and Bob's tile carries the you mark
    And above the tiles Bob sees how many members are in game against how many are in the room

  @RSC-06 @FR-16 @web
  Scenario: Presence is only what the agents confirmed
    Given the room is Created
    When Bob opens the site
    Then Alice is shown as in game and Bob as waiting
    And there is no control to confirm anyone's presence
    And the screen says each player's own desktop agent confirms it
    When Bob's agent sees the game name in the Party panel
    Then Bob is shown as in game

  @RSC-06 @FR-16 @web
  Scenario: A member seen in another game is told apart
    Given the room is Created
    And Bob's agent sees Bob in another game
    When Alice opens the site
    Then Alice sees Bob as in another game

  @RSC-07 @FR-17 @web
  Scenario: The time left to create the game follows the server's clock
    Given the room is Awaiting host
    When Bob opens the site
    Then Bob sees the time left before the room expires as minutes and seconds, 3 minutes at most
    When 1 minute passes
    Then the time left is about 1 minute shorter
    When Bob reloads the site
    Then the time left is the same as before the reload, within a second

  @RSC-07 @FR-17 @web
  Scenario: The screen waits for the server when the countdown reaches zero
    Given the room is Awaiting host
    And Bob has the site open
    When the countdown on Bob's screen reaches zero before the server has expired the room
    Then Bob's screen still shows the room and no expired message
    When 3 minutes have passed on the server
    Then Bob's screen shows that the room expired

  @RSC-08 @FR-15 @web
  Scenario: Closing the room asks first
    Given the room is Awaiting host
    When Alice presses "Close room"
    Then Alice is asked to confirm in a dialog and the room is still open
    When Alice cancels
    Then the room is still open and the focus is back on "Close room"
    When Alice presses "Close room" and confirms
    Then the room is Closed

  @RSC-08 @FR-32 @web
  Scenario: Leaving needs no confirmation and a refused action leaves the screen as it was
    Given the room is Awaiting host
    And the server refuses the next room action
    When Bob presses "Leave room"
    Then Bob is told the action did not go through
    And Bob's screen still shows the room
    When Bob presses "Leave room" again
    Then Bob is no longer in the room

  @RSC-09 @FR-18 @web
  Scenario: The in-game screen replaces the room screen once the room is active
    Given the room is Active on run 1
    When Alice opens the site
    Then Alice sees the in-game screen with run 1 and no stage steps

  @RSC-09 @FR-18 @web
  Scenario: A run after the first stays on the in-game screen while the party rejoins
    Given the room is Active on run 1
    When Alice opens the next run on the site
    Then Alice's site shows the in-game screen with run 2, and no stage steps

  @RSC-10 @FR-18 @web
  Scenario: The run clock counts from the run's opening and survives a reload
    Given the room is Active on run 1
    When Alice opens the site
    And 2 minutes pass
    Then Alice sees a run clock of about 2 minutes
    When Alice reloads the site
    Then the run clock is the same, within a second

  @RSC-11 @FR-16 @web
  Scenario: The in-game screen tells the viewer what their own agent saw
    Given the room is Active on run 1
    When Bob opens the site
    Then Bob sees the current game name, "No password" and a copy button
    And Bob sees that his agent confirmed him for this run
    When Alice opens the next run on the site
    Then Bob sees that his agent is waiting to see the new game

  @RSC-12 @FR-14 @FR-26 @web
  Scenario: The in-game party says that a free slot reopens on the list
    Given the room is Active on run 1
    When Alice opens the site
    Then Alice sees both party tiles with their presence
    And Alice is told a free slot opens in the room list when someone leaves

  @RSC-13 @FR-18 @web
  Scenario: The host sees the next run's name before starting it
    Given the room is Active on run 1
    When Alice opens the site
    Then Alice sees the next run's name and "Start next run"
    When Alice opens the next run on the site
    Then the game name of run 2 is the name Alice saw before
    And Alice now sees the name of run 3 as the next run

  @RSC-13 @FR-18 @web
  Scenario: A member sees the next name and that the host starts it
    Given the room is Active on run 1
    When Bob opens the site
    Then Bob sees the next run's name and that the host starts it
    And Bob has no "Start next run" button

  @RSC-13 @FR-18 @web
  Scenario: No next name is ever made up by the site
    Given the room is Active on run 1 and the server has reserved no next name
    When Alice opens the site
    Then Alice sees the next run card without a name and "Start next run" disabled

  @RSC-14 @FR-18 @web
  Scenario: The group is told when the next run opens
    Given the room is Active on run 1
    And Alice and Bob have the site open
    When Alice opens the next run on the site
    Then Alice and Bob each see run 2, its new game name and a clock that starts again
    And each is told in a status message that run 2 was opened with that name

  @RSC-15 @FR-18 @web
  Scenario: The run history lists every run with its duration
    Given the room is Active on run 2 after run 1 lasted 6 minutes
    When Bob opens the site
    Then Bob sees run 1 with its game name and its duration, and run 2 marked as now with the time it has run
    And Bob sees how long the room has been open

  @RSC-16 @FR-17 @web
  Scenario: An expired room says why and where to go
    Given the room is Awaiting host
    When 3 minutes pass
    Then Alice and Bob each see that the game was not created within 3 minutes and that everyone was released
    And each sees the run history and one primary action "Back to open rooms"

  @RSC-17 @FR-15 @web
  Scenario: A closed room says the host closed it
    Given the room is Awaiting host
    And Bob has the site open
    When Alice closes the room on the site
    Then Bob sees that the host closed the room and that everyone was released
    And Bob sees the run history and "Back to open rooms"

  @RSC-18 @FR-32 @FR-14 @web
  Scenario: A player who leaves is told their slot reopens
    Given the room is Awaiting host
    When Bob presses "Leave room"
    Then Bob sees that he left the room and that his slot reopens on the room list while it has room
    And Bob is offered "Back to open rooms"

  @RSC-18 @FR-32 @INV-12 @web
  Scenario: A player removed by the server is told without a cause
    Given the room is Active
    And Bob has the site open
    When Bob's agent stops sending heartbeats for 105 seconds
    Then Bob sees that he is no longer in the room
    And Bob is not told the cause
    And Bob is offered "Back to open rooms"

  @RSC-19 @FR-32 @INV-12 @web
  Scenario: A new host is told and the others are told who it is by class and level
    Given Cara joined the room third
    And Alice, Bob and Cara have the site open
    When Alice leaves the room on the site
    Then Bob sees that he is the host and sees the host steps, "Close room" and, once active, "Start next run"
    And Cara sees a status message that the room has a new host, by class and level
    And Alice no longer sees host controls

  @RSC-20 @FR-15 @web
  Scenario: An ended room is put away and stays away after a reload
    Given the room is Awaiting host
    And Alice closed the room
    And Bob has the site open
    When Bob puts the ended room away
    Then Bob's site no longer shows the room
    When Bob reloads the site
    Then Bob's site still does not show the room

  @RSC-20 @FR-15 @web
  Scenario: An open room cannot be put away
    Given the room is Awaiting host
    When Bob opens the site
    Then Bob has no way to put the room away

  @RSC-22 @NFR-13 @web
  Scenario: Both screens work by keyboard and announce their changes
    Given the room is Awaiting host
    When Bob opens the site
    Then using only the keyboard Bob can copy the game name and reach "Leave room", in that order
    When the host's agent sees the game name in the Party panel
    Then the change of stage is announced once in a polite live region
    When the room becomes Active
    Then the focus is on the heading of the in-game screen
    And using only the keyboard Alice can reach "Start next run", "Close room" and "Leave room"

  @RSC-24 @NFR-12 @web
  Scenario: The screens are in the player's language
    Given Bob's language is Brazilian Portuguese
    And the room is Awaiting host
    When Bob opens the site
    Then every text of the room screen is in Portuguese
    When the room becomes Active
    Then every text of the in-game screen is in Portuguese
    And the capitals of the headings come from the style and not from the text

  @RSC-25 @NFR-13 @web
  Scenario: Neither screen scrolls sideways on a phone
    Given the viewport is 390 pixels wide
    And the room is Awaiting host
    When Bob opens the site
    Then the room screen does not scroll sideways
    When the room becomes Active
    Then the in-game screen does not scroll sideways, and the run history scrolls only inside its own box

  @RSC-26 @NFR-01 @web
  Scenario: A change reaches the screen without a new request and without any game art
    Given the room is Awaiting host
    And Bob has the site open
    When the host's agent sees the game name in the Party panel
    Then Bob's screen shows the room as Created within 2 seconds
    And the site made no request beyond the room stream and its first read
    And the page loaded no image from outside the site
