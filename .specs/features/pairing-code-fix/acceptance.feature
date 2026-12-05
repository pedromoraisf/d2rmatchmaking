# Acceptance scenarios for pairing-code-fix (ADR 023). Steps: tests/acceptance/steps/agents.steps.ts and
# tests/acceptance/steps/pairing-code-fix.steps.ts.

Feature: A player pairs an agent with the code exactly as the agent shows it

  Background:
    Given the platform is running with a fake clock

  @PCF-01 @PCF-02 @PCF-03 @FR-03 @web
  Scenario: The code typed with the space the agent window shows pairs the agent
    Given "PlayerOne" is signed in on the site
    And an agent shows a pairing code
    When "PlayerOne" types that code on the site as the agent window shows it
    Then the site shows "Agent paired"
    And the agent receives its token when it claims

  @PCF-01 @FR-03 @api
  Scenario Outline: The API pairs a code typed with separators
    Given "PlayerOne" is signed in on the site
    And an agent shows a pairing code
    When "PlayerOne" submits that code to the API written <form>
    Then the answer is ok

    Examples:
      | form                                       |
      | in two groups of three with a space        |
      | in two groups of three with a hyphen       |
      | with spaces before, inside and after it    |

  @PCF-01 @PCF-05 @FR-03 @api
  Scenario: A submission that does not leave six digits is refused
    Given "PlayerOne" is signed in on the site
    And an agent shows a pairing code
    When "PlayerOne" submits that code to the API with its last digit removed
    Then the answer is "invalid-code"
