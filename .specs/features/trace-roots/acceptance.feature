# Acceptance scenarios for trace-roots (ADR 023). English Gherkin. Executed as-is by tests/acceptance (playwright-bdd).
# They run on the traced stack of observability-e2e: the site is built with telemetry on, the API exports to a local backend,
# and every request is sampled.
#
# The two @TRR-01 scenarios guard the SDK's own flush on `visibilitychange` (they pass without the site's `pagehide` listener); the
# listener on the window is pinned by unit tests (packages/telemetry web-sdk.test.ts, apps/web shared/telemetry.test.ts).
#
# not-scenario: TRR-03 — proved by the existing sampler tests of the telemetry package and the API, which stay green unchanged (OBS-43, AD-100)
# not-scenario: TRR-04 — proved by a unit test over the API's whole route table: every span name and `http.route` is a registered template, with no identifier and no query; `@TRR-02` reads one of each
# not-scenario: TRR-05 — proved by a harness test that `docs/engineering/telemetry.md` names `http.route` and the three causes

Feature: A trace names its root and its route
  The maintainer reads the API's traces in Grafana. A visit that ends quickly still leaves the site's spans, and each API
  span says which route it served, so a list of traces says what happened without opening each one.

  Background:
    Given the telemetry backend is running locally
    And "PlayerOne" is signed in on the site

  @TRR-01 @NFR-09 @slow @web
  Scenario: A page that is hidden still hands its spans to the relay before the next batch (the SDK's flush)
    When "PlayerOne" opens the profile and the page is hidden at once
    Then the telemetry backend holds the site's navigation span of that page within 3 seconds

  @TRR-01 @NFR-09 @slow @web
  Scenario: A page that is left still hands its spans to the relay too (the SDK's flush)
    When "PlayerOne" opens the profile and leaves the page at once
    Then the telemetry backend holds the site's navigation span of that page within 3 seconds

  @TRR-02 @NFR-09 @slow @api
  Scenario Outline: The API's server span is named by its route
    When a client sends "<request>" to the traced API
    Then the telemetry backend holds a server span named "<name>" with the route "<route>"

    Examples:
      | request                                         | name                        | route                 |
      | GET /v1/me with the session                     | GET /v1/me                  | /v1/me                |
      | PUT /v1/me/region without a session             | PUT /v1/me/region           | /v1/me/region         |
      | PUT /v1/me/region from another origin           | PUT /v1/me/region           | /v1/me/region         |
      | PATCH /v1/me/characters/any-id with the session | PATCH /v1/me/characters/:id | /v1/me/characters/:id |

  @TRR-02 @NFR-09 @slow @api
  Scenario: A path that matches no route keeps the method alone
    When a client sends "GET /v1/nothing-here" to the traced API
    Then the telemetry backend holds a server span named "GET" with no route
