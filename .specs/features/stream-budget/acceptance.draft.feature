# Scenarios of stream-budget waiting for their change: SBG-04's (the compressed stream, T6, steps to write) and two of SBG-02's (the lean stage change, T8b: the site drops an empty member list until the contract allows it; their steps are in stream-budget.steps.ts). They are not `acceptance.feature` yet: a
# feature's file reaches the phase branch together with its steps (lessons), and playwright-bdd fails generation on a scenario
# with no step. T6 writes the steps and moves them back unchanged.

Feature: A player-hour costs few bytes, and nothing the player sees is lost
  The stream carries what each side reads and nothing more, and a client that asks gets it compressed.

  Background:
    Given the platform is running with a fake clock

  @SBG-04 @NFR-14 @api
  Scenario: A client that asks gets the stream compressed and still gets every event at once
    Given a signed-in player whose site stream asks for gzip
    When an event of the player is written to the stream
    Then the stream answers compressed
    And the player has the event, readable, within 2 seconds
    And the bytes on the wire are fewer than the same event written plain

  @SBG-04 @NFR-14 @api
  Scenario: A client that does not ask gets the stream as before
    Given a signed-in player whose site stream does not ask for gzip
    When an event of the player is written to the stream
    Then the stream answers plain
    And the player has the event within 2 seconds

  @SBG-02 @NFR-14 @api
  Scenario: The site hears a stage change without the member list
    Given a room of two players whose sites and agents are watching
    When the host's agent fetches the room assignment
    Then each player's site is told the room and its new stage
    And that message carries an empty member list
    And the agents are told nothing about the stage

  @SBG-02 @NFR-14 @api
  Scenario: A confirmation reaches the sites with its marks, and the stage change after it lists no one
    Given a room of two players whose sites and agents are watching
    And the room is Created
    When the other player's agent sees the room's game name
    Then each player's site is told the room's members with both marks confirmed
    And each player's site is then told the room is active with an empty member list
