# Acceptance scenarios for design-system (ADR 023). English Gherkin. Executed as-is by tests/acceptance (playwright-bdd).
#
# The system is a package and its workbench: most of its requirements are proved where they live, not in a browser
# against the whole stack. The scenarios below prove what a player sees on the site once the page shell is in use.
#
# not-scenario: DSY-03 — proved by unit tests on the token checker with drawn fixtures and by pnpm lint
# not-scenario: DSY-04 — proved by the contrast unit tests over every component's manifest
# not-scenario: DSY-05 — proved by component tests and by the stories of each component, run by the story job
# not-scenario: DSY-07 — proved by component tests and story interaction tests (focus trap, Escape, focus return, switch state)
# not-scenario: DSY-10 — proved by the harness check on the token pages and the built Storybook
# not-scenario: DSY-11 — proved by the harness check and the story test run
# not-scenario: DSY-12 — proved by the story test job (axe and play functions) in CI
# not-scenario: DSY-13 — proved by the visual snapshot job in CI and scripts/check-images.mjs
# not-scenario: DSY-14 — proved by harness unit tests with drawn fixtures
# not-scenario: DSY-15 — proved by a script test on the site artifact and the staging smoke on the published Storybook
# not-scenario: DSY-17 — proved by the agent's test and build and a dependency-cruiser rule
# not-scenario: DSY-18 — proved by a harness test that the guide names every command, and by the review

Feature: The site wears the official design system
  Players see one look across the site, in their language, by mouse or keyboard, on a desktop or a phone. The look
  comes from the shared tokens, fonts and page shell, and no page reaches outside the site's own origin for it.

  @DSY-01 @NFR-13 @web
  Scenario: A player who asks for less motion gets none
    Given "Alice" is signed in and has a paired agent that is online
    And Alice's system asks for reduced motion
    When Alice opens the site
    Then nothing on the page is animated or transitions

  @DSY-02 @NFR-07 @web
  Scenario: The site's fonts come from the site itself
    Given "Alice" is signed in and has a paired agent that is online
    When Alice opens the site
    Then the headings, the body text and the numbers are drawn in the three official families
    And every font file was served by the site's own origin
    And no request went to another origin

  @DSY-06 @NFR-13 @web
  Scenario: The whole header works from the keyboard
    Given "Alice" is signed in and has a paired agent that is online
    When Alice opens the site and presses Tab repeatedly
    Then the focus visits the skip link, the Open rooms entry, the agent status and the profile chip, in that order
    And each focused control shows a focus ring
    And pressing Enter on the skip link moves the focus to the page's main content

  @DSY-08 @FR-01 @NFR-12 @web
  Scenario Outline: The header offers the product's entries in the player's language
    Given "Alice" is signed in and has a paired agent that is online
    And Alice reads the site in <language>
    When Alice opens the site
    Then the header shows "<open rooms>", the agent state and Alice's profile chip
    And the header has no Ranking entry

    Examples:
      | language   | open rooms    |
      | English    | Open rooms    |
      | Portuguese | Salas abertas |

  @DSY-09 @NFR-13 @web
  Scenario Outline: The page fits a phone without sideways scrolling
    Given "Alice" is signed in and has a paired agent that is online
    When Alice opens the site on a screen <width> pixels wide
    Then the page does not scroll sideways
    And the header is fully visible

    Examples:
      | width |
      | 390   |
      | 360   |

  @DSY-16 @NFR-12 @web
  Scenario: The site still shows who is signed in and sends the player out
    Given "Alice" is signed in and has a paired agent that is online
    When Alice opens the site
    Then the header shows "Alice", a sign-out control and the agent state "Agent online · game closed"
    And the page's content sits in the main area
