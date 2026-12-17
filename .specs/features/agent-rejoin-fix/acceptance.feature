# Acceptance scenarios for agent-rejoin-fix (ADR 023). English Gherkin. Executed as-is by tests/acceptance (playwright-bdd).
# The agent is the headless agent with a drawn fixture screen (xtask draws it; no capture is ever committed).
# not-scenario: ARJ-04 — proved by Rust unit tests on the device state and the window view
# not-scenario: ARJ-05 — proved by Rust unit tests in core (the same assignment twice: one observation, still confirmed)
# not-scenario: ARJ-06 — proved by Rust unit tests with the in-memory span exporter
# not-scenario: ARJ-08 — proved by Rust unit tests on the device state and the window view (the headless agent has no window)
# not-scenario: ARJ-07 — the contracts drift check in CI

Feature: A player who leaves a room and joins it again is confirmed again
  A player leaves a room on the site and comes back to it from the room list. Their agent must forget the old
  confirmation and confirm them again when they are in the game.

  @ARJ-01 @ARJ-02 @FR-17 @agent
  Scenario: The agent drops the room its player left
    Given Alice hosts a room "mmbaalh-28" with Bob, and her headless agent confirmed her presence
    When Alice leaves the room on the site
    Then Alice's agent no longer holds a room

  @ARJ-03 @FR-16 @FR-26 @agent
  Scenario: Coming back to the same run confirms the player again
    Given Alice hosts a room "mmbaalh-28" with Bob, and her headless agent confirmed her presence
    And Alice left the room on the site and her agent no longer holds a room
    When Alice joins the room again from the room list
    And Alice's agent reads the game name "mmbaalh-28" in the Party panel
    Then Bob's site shows Alice "Confirmed by the agent"
    And Alice's agent shows the room as presence confirmed
