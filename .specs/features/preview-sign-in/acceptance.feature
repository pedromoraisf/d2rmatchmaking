# Acceptance scenarios for preview-sign-in (ADR 023). English Gherkin. Executed as-is by tests/acceptance (playwright-bdd).
# Battle.net is the acceptance stack's fake OAuth provider. The API runs with the preview sign-in mode on for the allowed
# domain "d2rmatchmaking.pages.dev". A "preview" is an address such as https://feat-f3-demo.d2rmatchmaking.pages.dev:
# the @api scenarios send that address as the request's Origin and carry cookies between steps by hand, because the
# acceptance stack serves one site origin; the @web scenario reaches a preview host through the browser's host mapping.
#
# not-scenario: PSI-10 — proved by unit tests: log redaction covers the exchange body's code, no code in an error body, a span or a metric, the browser telemetry's recorded URL drops the fragment; the response headers (no-store, no Referer-bearing link) are read in @PSI-03 and @PSI-04
# not-scenario: PSI-11 — proved by unit tests with an in-memory span exporter: bounded attributes (outcome, mode), never the code, state, verifier, binder or return address
# not-scenario: PSI-12 — proved by `pnpm contracts:check` and the API's OpenAPI route-list integration test

Feature: Signing in with Battle.net on a feature preview
  Battle.net only returns to the staging callback. A tester who opens a feature's preview signs in through that
  callback and ends signed in on the preview's own address, without anyone registering the preview with Battle.net.

  Background:
    Given Battle.net sign-in is configured
    And the preview sign-in mode is on for "d2rmatchmaking.pages.dev"
    And Battle.net will sign in "Alice#1234"

  @PSI-01 @FR-01 @api
  Scenario: A preview starts the sign-in through the staging callback
    When a visitor on "https://feat-f3-demo.d2rmatchmaking.pages.dev" starts the Battle.net sign-in
    Then Battle.net receives an authorize request for the staging site's callback, never the preview's
    And the authorize request has a state and an S256 code challenge
    And the visitor holds a binder cookie for the preview's address

  @PSI-02 @FR-01 @api
  Scenario Outline: Only the project's own preview addresses are accepted as the return address
    When a visitor starts the Battle.net sign-in asking to return to "<return>"
    Then the sign-in is <outcome>

    Examples:
      | return                                                      | outcome                         |
      | https://feat-f3-demo.d2rmatchmaking.pages.dev               | sent to Battle.net              |
      | https://phase-preview.d2rmatchmaking.pages.dev              | sent to Battle.net              |
      | https://evil.example                                        | refused with no cookie set      |
      | https://d2rmatchmaking.pages.dev.evil.example               | refused with no cookie set      |
      | https://a.b.d2rmatchmaking.pages.dev                        | refused with no cookie set      |
      | https://user@feat-f3-demo.d2rmatchmaking.pages.dev          | refused with no cookie set      |
      | https://feat-f3-demo.d2rmatchmaking.pages.dev:8443          | refused with no cookie set      |
      | https://feat-f3-demo.d2rmatchmaking.pages.dev/path          | refused with no cookie set      |
      | https://feat-f3-demo.d2rmatchmaking.pages.dev?x=1           | refused with no cookie set      |
      | https://feat-f3-demo.d2rmatchmaking.pages.dev.              | refused with no cookie set      |
      | http://feat-f3-demo.d2rmatchmaking.pages.dev                | refused with no cookie set      |
      | https://FEAT-F3-DEMO.d2rmatchmaking.pages.dev               | refused with no cookie set      |
      | https://d2rmatchmaking.pages.dev                            | refused with no cookie set      |

  @PSI-03 @FR-01 @api
  Scenario: Battle.net returns and the browser is sent back to its preview with a code
    Given a visitor on "https://feat-f3-demo.d2rmatchmaking.pages.dev" has started the Battle.net sign-in
    When Battle.net sends the visitor back to the staging callback
    Then the visitor is redirected to the preview's address with a sign-in code in the fragment
    And the redirect is not cacheable
    And the staging address sets no session cookie
    And no sign-in code is in the redirect's path or query

  @PSI-04 @FR-01 @web
  Scenario: The preview exchanges the code and is signed in on its own address
    Given the visitor opens the preview "https://feat-f3-demo.d2rmatchmaking.pages.dev"
    When the visitor signs in with Battle.net
    Then the site shows "Signed in as Alice"
    And the visitor holds an HttpOnly, Secure session cookie for the preview's address
    And the address bar has no sign-in code
    When the visitor reloads the site
    Then the site shows "Signed in as Alice"

  @PSI-04 @FR-01 @api
  Scenario: The exchange opens a new session with the normal cookie attributes
    Given a visitor on "https://feat-f3-demo.d2rmatchmaking.pages.dev" holds a sign-in code from Battle.net
    When the visitor exchanges the code from the same address and the same browser
    Then the exchange answers 200 with the player "Alice"
    And the answer sets a new HttpOnly, Secure, SameSite=Lax session cookie
    And the binder cookie is cleared

  @PSI-05 @FR-01 @api
  Scenario Outline: A code that cannot be exchanged opens no session
    Given a visitor on "https://feat-f3-demo.d2rmatchmaking.pages.dev" holds a sign-in code from Battle.net
    When <attempt>
    Then the exchange answers 400 "invalid-code" and opens no session
    And the code cannot be exchanged afterwards by anyone

    Examples:
      | attempt                                                                 |
      | the code is exchanged from "https://other.d2rmatchmaking.pages.dev"     |
      | the code is exchanged by a browser without the binder cookie            |
      | the code is exchanged by a browser with another binder cookie           |
      | the code is exchanged with a request that has no Origin                 |

  @PSI-05 @FR-01 @api
  Scenario Outline: A code that does not exist opens no session
    When a visitor on "https://feat-f3-demo.d2rmatchmaking.pages.dev" exchanges "<code>"
    Then the exchange answers 400 "invalid-code" and opens no session

    Examples:
      | code                                         |
      | never-issued-0123456789abcdefghijklmnopqrstu |
      |                                              |
      | a b                                          |

  @PSI-05 @FR-01 @api
  Scenario Outline: A failed Battle.net sign-in on a preview sends it home signed out
    Given a visitor on "https://feat-f3-demo.d2rmatchmaking.pages.dev" has started the Battle.net sign-in
    And Battle.net will answer the sign-in with "<failure>"
    When Battle.net sends the visitor back to the staging callback
    Then the visitor is redirected to the preview's address with the sign-in failed marker
    And no sign-in code is created

    Examples:
      | failure                      |
      | the visitor refused access   |
      | a code it does not accept    |
      | a userinfo error             |

  @PSI-05 @FR-01 @web
  Scenario: The preview's failure message is shown after a failed sign-in
    Given the visitor opens the preview "https://feat-f3-demo.d2rmatchmaking.pages.dev"
    And Battle.net will answer the sign-in with "the visitor refused access"
    When the visitor signs in with Battle.net
    Then the site shows "Sign-in with Battle.net failed. Please try again."
    And the visitor is still signed out

  @PSI-06 @FR-01 @api
  Scenario: A code works once
    Given a visitor on "https://feat-f3-demo.d2rmatchmaking.pages.dev" holds a sign-in code from Battle.net
    When the visitor exchanges the code from the same address and the same browser
    And the visitor exchanges the same code again
    Then the second exchange answers 400 "invalid-code" and opens no session

  @PSI-06 @FR-01 @api
  Scenario: A code is refused after its lifetime
    Given the sign-in code lives 30 seconds
    And a visitor on "https://feat-f3-demo.d2rmatchmaking.pages.dev" holds a sign-in code from Battle.net
    When 31 seconds pass
    And the visitor exchanges the code from the same address and the same browser
    Then the exchange answers 400 "invalid-code" and opens no session

  @PSI-06 @FR-01 @api
  Scenario: A callback is refused after the attempt's ten minutes and works once
    Given a visitor on "https://feat-f3-demo.d2rmatchmaking.pages.dev" has started the Battle.net sign-in
    When 11 minutes pass
    And Battle.net sends the visitor back to the staging callback
    Then the visitor is redirected to the preview's address with the sign-in failed marker
    And no sign-in code is created

  @PSI-06 @FR-01 @api
  Scenario: The same callback opened twice creates one code
    Given a visitor on "https://feat-f3-demo.d2rmatchmaking.pages.dev" has started the Battle.net sign-in
    When Battle.net sends the visitor back to the staging callback
    And the visitor opens the same Battle.net callback again
    Then the second callback does not create a second sign-in code

  @PSI-07 @FR-01 @api
  Scenario: With the mode off a preview cannot start a sign-in or exchange a code
    Given the preview sign-in mode is off
    When a visitor on "https://feat-f3-demo.d2rmatchmaking.pages.dev" starts the Battle.net sign-in
    Then the sign-in answers 404 and sets no cookie
    When the visitor exchanges "any-code-at-all"
    Then the exchange answers 404

  @PSI-07 @FR-01 @api
  Scenario: With the mode off a callback takes only the normal flow
    Given the preview sign-in mode is off
    When a visitor opens a Battle.net callback whose state names no sign-in the visitor started
    Then the visitor is redirected to the site with the sign-in failed marker
    And no sign-in code is created

  @PSI-08 @FR-01 @web
  Scenario: The staging site signs in as before
    When a visitor opens the site
    And the visitor signs in with Battle.net
    Then the site shows "Signed in as Alice"
    And the visitor holds an HttpOnly, Secure session cookie

  @PSI-08 @FR-01 @api
  Scenario Outline: A sign-in that is not a preview's takes the normal flow
    When a visitor starts the Battle.net sign-in <request>
    Then Battle.net receives an authorize request for the staging site's callback
    And the visitor holds the normal sign-in state cookie and no binder cookie

    Examples:
      | request                                        |
      | with no return address                         |
      | asking to return to the staging site's own address |

  @PSI-08 @FR-01 @api
  Scenario: A callback with no preview attempt is checked against the browser's cookie
    Given a visitor has started the Battle.net sign-in on the staging site
    When Battle.net sends the visitor back with a state that does not match
    Then the visitor is redirected to the site with the sign-in failed marker
    And no sign-in code is created

  @PSI-09 @FR-01 @web
  Scenario: The page drops the fragment before it does anything else
    Given a visitor holds a sign-in code from Battle.net on the preview "https://feat-f3-demo.d2rmatchmaking.pages.dev"
    When the preview opens with the code in its address
    Then the address bar has no sign-in code before the first request of the page
    And the code is sent to the exchange once
    And the site shows "Signed in as Alice"

  @PSI-09 @FR-01 @web
  Scenario: A fragment on the staging site is dropped and never sent
    When a visitor opens the site with a sign-in code in its address
    Then the address bar has no sign-in code
    And no exchange request is made
    And the visitor is still signed out

  @PSI-09 @FR-01 @web
  Scenario: A page that is not a preview does not ask to return anywhere
    When a visitor opens the site
    And the visitor chooses "Sign in with Battle.net"
    Then the request to start the sign-in carries no return address
