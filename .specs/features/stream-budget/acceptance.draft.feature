# Scenarios of stream-budget SBG-04 (the compressed stream), waiting for their steps. They are not `acceptance.feature` yet: a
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
