# Acceptance scenarios for game-closed-mirror (ADR 023). English Gherkin. Executed as-is by tests/acceptance (playwright-bdd).
# The agent is the headless agent with a drawn fixture screen, or the agent client that sends heartbeats (xtask draws the
# screens; no capture is ever committed).
# not-scenario: GCM-04 — proved by domain unit tests on LobbyRoom (stage, host, run unchanged; unconfirmed member, other stages)
# not-scenario: GCM-05 — proved by Rust unit tests in core (game stops: confirmation and Party progress forgotten, assignment kept)
# not-scenario: GCM-06 — the contracts drift check in CI
# not-scenario: GCM-07 — the i18n key check
# not-scenario: GCM-08 — proved by unit tests with the in-memory span exporter

Feature: The site shows a closed game as closed
  A player who closes the game is not shown as confirmed in their room. When they are back in the room's game, the agent
  confirms them again.

  @GCM-01 @GCM-02 @FR-16 @FR-18 @agent
  Scenario: Closing the game takes the confirmation away on every site
    Given Alice hosts a room "mmbaalh-28" with Bob, and her headless agent confirmed her presence
    When Alice's agent reports that the game is not running
    Then Bob's site shows Alice "Game closed"
    And Alice's site shows herself "Game closed"

  @GCM-03 @FR-16 @agent
  Scenario: Back in the room's game, the player is confirmed again
    Given Alice hosts a room "mmbaalh-28" with Bob, and her headless agent confirmed her presence
    And Alice's agent reported that the game is not running
    When Alice's agent reports that the game is running
    And Alice's agent reads the game name "mmbaalh-28" in the Party panel
    Then Bob's site shows Alice "Confirmed by the agent"
