# Acceptance scenarios for stream-budget (ADR 023). English Gherkin. Executed as-is by tests/acceptance (playwright-bdd).
# not-scenario: SBG-01 — proved by unit tests on the load summary, journey state and `load:publish`, and the nightly's load section
# not-scenario: SBG-05 — proved by API integration tests on each route's headers and status (openapi.int.test.ts pins the routes) and the nightly's bytes by route group
# not-scenario: SBG-07 — proved by `pnpm test:load`, full-summary.check.mjs and the nightly's load run on the last commit
# not-scenario: SBG-08 — proved by `pnpm contracts:check` and stream-events.md in review

Feature: A player-hour costs few bytes, and nothing the player sees is lost
  The free server has 5 GB of egress a month for 100 players at once. The stream carries what each side reads and
  nothing more, a normal player never meets a limit, and a client that asks gets the stream compressed.

  Background:
    Given the platform is running with a fake clock

  @SBG-02 @NFR-14 @api
  Scenario: The site hears a stage change without the member list
    Given a room of two players whose sites are watching
    When the room moves to the next stage
    Then each player's site is told the room and its new stage
    And that message carries an empty member list
    And the agents are told what they were told before

  @SBG-02 @NFR-14 @api
  Scenario: A confirmation still reaches the site with its marks
    Given a room of two players, one of them confirmed in game, whose sites are watching
    When the other player is confirmed in game
    Then each site is told the room's members with both marks confirmed

  @SBG-02 @NFR-14 @web
  Scenario: The room panel keeps its members when a stage change comes without them
    Given a signed-in player in a room of two, one of them confirmed
    When the site receives a stage change of that room with an empty member list
    Then the panel shows the new stage
    And the panel still shows both players and the confirmed mark

  @SBG-02 @NFR-14 @web
  Scenario: A stage change of another room changes nothing
    Given a signed-in player in a room of two
    When the site receives a stage change of a room the player is not in
    Then the panel shows the same room and the same stage

  @SBG-03 @NFR-14 @api
  Scenario: A member in an event has only what the site reads
    Given a room of two players whose sites are watching
    When a member is confirmed in game
    Then each listed member has an account, a join order, a role and a mark
    And no listed member has a character id or a team

  @SBG-03 @NFR-14 @web
  Scenario: The room panel reads a member list without character ids
    Given a signed-in player in a room of two
    When the site receives a member change without character ids or teams
    Then the panel shows both players with their roles and marks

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

  @SBG-06 @NFR-14 @api
  Scenario: A player who reconnects the stream too often is slowed down
    Given a signed-in player who opened the stream 10 times in a minute
    When the player opens it again in that minute
    Then the answer is 429 with a retry-after
    And the streams already open stay open

  @SBG-06 @NFR-14 @api
  Scenario: A normal reconnect is never refused
    Given a signed-in player whose stream dropped
    When the player opens it again once
    Then the stream opens

  @SBG-06 @NFR-14 @api
  Scenario: The room list is limited per account, not per player
    Given a signed-in player who read the room list 60 times in a minute
    When the player reads it again in that minute
    Then the answer is 429 with a retry-after
    And another signed-in player reads the list without trouble

  @SBG-06 @NFR-14 @api
  Scenario: The limit is counted in telemetry
    Given a signed-in player who read the room list 60 times in a minute
    When the player reads it again in that minute
    Then the refusal is counted once with the route and no name or id of a person
