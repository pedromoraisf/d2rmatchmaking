# Acceptance scenarios for preview-writes (ADR 023). English Gherkin. Executed as-is by tests/acceptance (playwright-bdd).
# The staging API runs with the preview sign-in mode on for "d2rmatchmaking.pages.dev" (preview-sign-in). A "preview's
# address" is such an address as https://feat-f3-demo.d2rmatchmaking.pages.dev: the scenarios send it as the request's Origin
# with the player's session cookie, because the acceptance stack serves one site origin.
#
# not-scenario: PVW-06 — proved by unit tests with an in-memory span exporter and a log sink, and an integration test over the real log output: a reason code, no header value, origin, token, cookie or account id
# not-scenario: PVW-07 — proved by `pnpm arch` and a unit test that the guards take the rule as a function
# not-scenario: PVW-08 — proved by `pnpm contracts:check`

Feature: Writing from a feature preview
  A tester who signed in on a feature preview can use it: what the site writes and the browser's telemetry are accepted from
  the preview's address, and from no other address the API does not already trust.

  Background:
    Given Battle.net sign-in is configured
    And the preview sign-in mode is on for "d2rmatchmaking.pages.dev"
    And "Alice" is signed in and has a paired agent
    And Alice's agent has registered "Sorc" a level 85 softcore Sorceress with Normal and Nightmare unlocked

  @PVW-01 @FR-02 @api
  Scenario Outline: The player declares ladder and era from an address the API trusts
    When Alice declares "Sorc" as ladder, Expansion from "<origin>"
    Then the answer is "204"
    And "Sorc" is declared as ladder, Expansion

    Examples:
      | origin                                         |
      | the site's own address                         |
      | https://feat-f3-demo.d2rmatchmaking.pages.dev  |
      | https://phase-preview.d2rmatchmaking.pages.dev |

  @PVW-02 @NFR-09 @api
  Scenario Outline: The browser's spans reach the relay from an address the API trusts
    When Alice's browser sends a batch of spans from "<origin>"
    Then the relay accepts the batch

    Examples:
      | origin                                        |
      | the site's own address                        |
      | https://feat-f3-demo.d2rmatchmaking.pages.dev |

  @PVW-03 @FR-02 @NFR-06 @api
  Scenario Outline: No other address is let in
    When Alice declares "Sorc" as ladder, Expansion from "<origin>"
    Then the answer is "403"
    And "Sorc" has no ladder or era declared

    Examples:
      | origin                                                       |
      | https://d2rmatchmaking.pages.dev                             |
      | https://a.b.d2rmatchmaking.pages.dev                         |
      | http://feat-f3-demo.d2rmatchmaking.pages.dev                 |
      | https://feat-f3-demo.d2rmatchmaking.pages.dev:8443           |
      | https://feat-f3-demo.d2rmatchmaking.pages.dev/path           |
      | https://feat-f3-demo.d2rmatchmaking.pages.dev/               |
      | https://user@feat-f3-demo.d2rmatchmaking.pages.dev           |
      | https://FEAT-F3-DEMO.d2rmatchmaking.pages.dev                |
      | https://feat-f3-demo.d2rmatchmaking.pages.dev.               |
      | https://d2rmatchmaking.pages.dev.evil.example                |
      | https://evil.example                                         |

  @PVW-03 @NFR-09 @NFR-06 @api
  Scenario: The relay refuses a batch from an address that is not a preview's
    When Alice's browser sends a batch of spans from "https://a.b.d2rmatchmaking.pages.dev"
    Then the relay refuses the batch with 403

  @PVW-04 @FR-02 @NFR-06 @api
  Scenario: With the mode off only the site's own address is trusted
    Given the preview sign-in mode is off
    And "Carol" is signed in with Battle.net on that API and has a character "Hammer" the agent read
    When Carol declares "Hammer" as ladder, Expansion from "https://feat-f3-demo.d2rmatchmaking.pages.dev"
    Then the answer is "403"
    And "Hammer" has no ladder or era declared

  @PVW-05 @FR-02 @NFR-06 @api
  Scenario: A write from a preview without a session is refused
    When Alice declares "Sorc" as ladder, Expansion from a preview's address without a session
    Then the answer is "401"
    And "Sorc" has no ladder or era declared

  # The sign-out has no body schema, so its guard answers before anything else reads the body: a body that is not JSON is 403.
  # (A declaration is checked against its schema first: Fastify answers 400 before the guard runs, and that order is unchanged.)
  @PVW-05 @NFR-06 @api
  Scenario: A sign-out from a preview's address with a body that is not JSON is refused
    When Alice signs out from a preview's address with a body that is not JSON
    Then the answer is "403"
    And Alice is still signed in
