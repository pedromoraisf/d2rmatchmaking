# Acceptance scenarios for stream-budget (ADR 023). English Gherkin. Executed as-is by tests/acceptance (playwright-bdd).
# The site's reducer for SBG-02 is proved by site-state.test.ts, and end to end by the lobby-rooms scenarios "both sites show the room Active and both members confirmed", which run against the changed API.
# not-scenario: SBG-01 — proved by unit tests on the load summary, journey state and `load:publish`, and the nightly's load section
# not-scenario: SBG-05 (headers) — the held T7; proved by API integration tests on the headers and the nightly's bytes by route group
# not-scenario: SBG-06 (telemetry) — the refusal is counted by the request metrics (route and status class) and marks its span with the group: guards.test.ts and route-limit.test.ts
# not-scenario: SBG-09 — proved by unit tests of the stream (`stream.test.ts`), the client (`api-client.test.ts`) and the app (`App.test.tsx`)
# not-scenario: SBG-07 — proved by `pnpm test:load`, full-summary.check.mjs and the nightly's load run on the last commit
# not-scenario: SBG-08 — proved by `pnpm contracts:check` and stream-events.md in review

Feature: A player-hour costs few bytes, and nothing the player sees is lost
  The free server has 5 GB of egress a month for 100 players at once. The stream carries what each side reads and
  nothing more, a normal player never meets a limit, and a client that asks gets the stream compressed.

  Background:
    Given the platform is running with a fake clock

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

  @SBG-02 @NFR-14 @api
  Scenario: The stage that confirms the host still lists the members
    Given a room of two players whose sites and agents are watching
    When the host's agent has the assignment and sees the room's game name
    Then each player's site is told the room is created with both players listed
    And the host is confirmed in that list and the other player is not

  @SBG-03 @NFR-14 @api
  Scenario: A member in an event has only what the site reads
    Given a room of two players whose sites and agents are watching
    And the room is Created
    When the other player's agent sees the room's game name
    Then each listed member has an account, a join order, a role and a mark
    And no listed member has a character id or a team

  @SBG-04 @NFR-14 @api
  Scenario: A client that asks gets the stream compressed and still gets every event at once
    Given a signed-in player whose agent is paired, with one stream that asks for gzip and one that does not
    When the agent reports ten changes of what the game shows
    Then the stream that asked answers compressed and the other answers plain
    And each of the ten events reaches the compressed stream within 2 seconds, readable
    And the compressed stream carries fewer bytes on the wire than the plain one

  @SBG-04 @NFR-14 @api
  Scenario: A client that does not ask gets the stream as before
    Given a signed-in player whose agent is paired, with one stream that asks for gzip and one that does not
    When the agent reports ten changes of what the game shows
    Then the plain stream has the ten events as text, in order

  @SBG-05 @NFR-14 @api
  Scenario: A join answers the id of the ticket, and the ticket's view reaches the site on its stream
    Given a signed-in player whose agent is online, with a character that may join a PvP duel on Hell
    And the player's site is watching the stream
    When the player joins the PvP duel queue on Hell in the Americas
    Then the answer holds the ticket's id and its status and nothing else
    And the player's site is told the waiting ticket with its mode, options, joined time and pool size
    And the ticket in that message has the id the answer gave

  @SBG-06 @NFR-14 @api
  Scenario: A player who reconnects the stream too often is slowed down
    Given a signed-in player who opened the stream 10 times in a minute
    When the player opens the stream again in that minute
    Then the answer is 429 with a retry-after
    And the streams the player already holds stay open

  @SBG-06 @NFR-14 @api
  Scenario: A normal reconnect is never refused
    Given a signed-in player whose stream dropped
    When the player opens the stream once more
    Then the stream opens

  @SBG-06 @NFR-14 @api
  Scenario: The room list is limited per account, not per player
    Given a signed-in player who read the room list 60 times in a minute
    When the player reads the room list again in that minute
    Then the answer is 429 with a retry-after
    And another signed-in player reads the room list without trouble
