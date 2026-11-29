# Scenarios of open-rooms still waiting for their steps: the staging bots' (OPR-16, T12). The others moved to acceptance.feature
# with their steps (T10).
# not-scenario: OPR-14 — proved by unit tests with an in-memory span exporter and a counter read with reader.collect()
# not-scenario: OPR-15 — proved by `pnpm contracts:check` and openapi.int.test.ts, which pins every route

Feature: A player creates an open room or joins one directly
  From the room list a signed-in player creates a room with an activity, a difficulty and predefined tags and becomes its host.
  Another player joins it directly, with no queue and no ready check, under the same rules queueing has. A slot a member frees
  reopens on the list.

  Background:
    Given the platform is running with a fake clock
    And a signed-in player "Ana" in the Americas whose Sorceress is level 80 on ladder in the Lord of Destruction era
    And Ana's agent is paired and online and her site is open



  @OPR-16 @FR-37 @FR-26 @api
  Scenario: Staging bots join the room the maintainer created
    Given the maintainer created a Baal room on Hell on staging
    When 3 bots are started with the scenario "join-open-room" for Baal on Hell
    Then the 3 bots are members of that room
    And their fake agents confirmed presence

  @OPR-16 @FR-37 @api
  Scenario: A staging bot creates a room the maintainer can join
    When a bot is started with the scenario "host-open-room" for Baal on Hell
    Then an open Baal room of the bot is listed
    And its game was created by the bot's fake agent

  @OPR-16 @api
  Scenario: The bots refuse a target that is not staging
    When the bots are started with the scenario "join-open-room" against a production API
    Then they stop before any request
