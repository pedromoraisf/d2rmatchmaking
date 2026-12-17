# Acceptance scenarios for site-home (ADR 023). English Gherkin. Executed as-is by tests/acceptance (playwright-bdd).
#
# not-scenario: SHM-15 — a stylesheet rule is not something a player observes; proved by `pnpm lint:root` (the token checker fails when a listed file is clean, when an unlisted file has a raw value and when the legacy list grows) and by the harness test of the legacy list
#
# Scenarios in Portuguese never reuse a step that waits for English text: the signed-in ones open the site with "opens the
# site in Portuguese", which waits for the sign-out control and the page language (lessons, 2026-11-28).

Feature: The site's front door
  A visitor who is not signed in learns what D2R Match Making is, signs in, downloads the read-only agent and knows how
  to connect it; a new player pairs it by following three steps. All of it is in the approved identity, in English and
  Portuguese, by keyboard or by phone, and none of it uses anything of Blizzard's.

  @SHM-01 @FR-01 @web
  Scenario: A visitor lands on the home page
    Given Battle.net sign-in is configured
    When a visitor opens the site
    Then the page's only level 1 heading is "Find your party. Skip the lobby."
    And the site shows "Open rooms with the filters the game never had. You play. We organize."
    And the site shows the action "Browse open rooms"
    And the site shows the action "See how it works"
    And the brand in the header is a link and not a heading

  @SHM-02 @web
  Scenario: The hero is drawn in the page around the mascot
    When a visitor opens the site
    Then the hero shows the mascot from the site's own origin
    And the hero's scene is made of vector shapes and hidden from assistive technology
    And the hero loads no raster image, video or font beyond the site's three families

  @SHM-03 @NFR-13 @web
  Scenario: A visitor who asks for less motion gets a still hero
    Given the visitor's system asks for reduced motion
    When a visitor opens the site
    Then nothing on the page is animated or transitions
    And the hero still shows the mascot

  @SHM-04 @web
  Scenario: The site says it is not Blizzard's and shows nothing of theirs
    When a visitor opens the site
    Then the site shows "D2R Match Making is a community project and is not affiliated with Blizzard Entertainment."
    And the site shows "Diablo is a trademark of Blizzard Entertainment, Inc."
    And every image on the page is a drawing of the project's own, served by the site

  @SHM-05 @FR-01 @web
  Scenario: The calls to sign in lead to the same Battle.net address as the header
    Given Battle.net sign-in is configured
    When a visitor opens the site
    Then "Browse open rooms" and "Sign in with Battle.net" lead to the same address
    And "Sign in to start" and "Sign in with Battle.net" lead to the same address

  @SHM-05 @FR-01 @web
  Scenario: Without Battle.net credentials the page has no call that leads nowhere
    Given Battle.net sign-in is not configured
    When a visitor opens the site
    Then the site does not offer "Sign in with Battle.net"
    And the site does not offer "Browse open rooms"
    And the site does not offer "Sign in to start"

  @SHM-05 @FR-01 @web
  Scenario: A refused Battle.net sign-in tells the visitor on the home page
    Given Battle.net sign-in is configured
    And Battle.net will answer the sign-in with "the visitor refused access"
    When a visitor opens the site
    And the visitor signs in with Battle.net
    Then the site shows "Sign-in with Battle.net failed. Please try again."
    And the page's only level 1 heading is "Find your party. Skip the lobby."

  @SHM-05 @FR-01 @web
  Scenario: Staging keeps its test sign-in on the home page
    Given test sign-in is enabled
    When a visitor opens the site
    Then the site shows "Sign in with a test account"
    And the site shows the field "Player name" and the action "Sign in"

  @SHM-06 @FR-25 @FR-26 @web
  Scenario: The home page explains what the product does and what the agent never does
    When a visitor opens the site
    Then the page has the sections "A timeless classic, finally organized", "Features" and "A read-only agent"
    And the features are "Open rooms with filters", "Quick match with a ready check", "Presence you can trust", "Game names, generated" and "English and Portuguese"
    And the agent section lists "Never reads or writes game memory."
    And the agent section lists "Never sends clicks or keys into the game."
    And the page shows no ranking, rating or season claim

  @SHM-07 @FR-29 @web
  Scenario: The download is one link, with the installer's honesty beside it
    When a visitor opens the site
    Then the page has exactly one link "Download the agent"
    And "Download the agent" links to "https://github.com/pedromoraisf/d2rmatchmaking/releases/latest/download/D2RMatchMaking-setup.exe"
    And the site shows "The installer is not code-signed yet, so Windows SmartScreen may warn you before it runs." next to "Download the agent"
    And the download section links to the code signing policy and to the source code

  @SHM-07 @FR-03 @J4 @web
  Scenario: A visitor sees how it starts before signing in
    When a visitor opens the site
    Then the steps of "How it starts" are, in order, "Sign in with Battle.net", "Download and install the agent", "Accept the capture terms and read the code" and "Type the code here"

  @SHM-08 @FR-03 @J4 @web
  Scenario: A new player sees the three steps to connect the agent
    Given "PlayerOne" is signed in on the site
    And "PlayerOne" has no paired agent
    When "PlayerOne" opens the site
    Then the pairing steps "Download and install the agent", "Open the agent, accept the capture terms and read the code" and "Type the code here" are shown in order
    And the site shows the field "Pairing code" and the action "Pair agent"
    And the page has exactly one link "Download the agent"

  @SHM-08 @FR-03 @J4 @web
  Scenario: A new player pairs the agent by following the steps
    Given "PlayerOne" is signed in on the site
    And an agent shows a pairing code
    When "PlayerOne" types that code on the site
    Then the site shows "Agent paired"
    And the pairing steps are gone

  @SHM-08 @FR-03 @NFR-12 @J4 @web
  Scenario: The pairing steps speak Portuguese
    Given "Alice" is signed in and has no paired agent
    When Alice opens the site in Portuguese
    Then the pairing steps "Baixe e instale o agente", "Abra o agente, aceite os termos de captura e leia o código" and "Digite o código aqui" are shown in order
    And the site shows the field "Código de pareamento" and the action "Parear agente"

  @SHM-09 @FR-25 @web
  Scenario: A signed-in player is not shown the landing page
    Given "Alice" is signed in and has a paired agent that is online
    When Alice opens the site
    Then the home page's headline "Find your party. Skip the lobby." is not shown
    And the page has exactly one level 1 heading

  @SHM-09 @FR-01 @web
  Scenario: Signing out returns to the landing page
    Given Battle.net sign-in is configured
    And "Alice#1234" is signed in with Battle.net
    When the player signs out
    Then the page's only level 1 heading is "Find your party. Skip the lobby."

  @SHM-10 @NFR-12 @web
  Scenario Outline: The home page follows the browser's language
    Given the browser prefers "<language>"
    When a visitor opens the site
    Then the page's only level 1 heading is "<headline>"
    And the headline is shown in capitals by the style, not typed in capitals

    Examples:
      | language | headline                          |
      | en-US    | Find your party. Skip the lobby.  |
      | pt-BR    | Encontre seu grupo. Pule o lobby. |
      | fr-FR    | Find your party. Skip the lobby.  |

  @SHM-11 @NFR-13 @web
  Scenario: The whole home page works from the keyboard
    Given Battle.net sign-in is configured
    When a visitor presses Tab through the whole home page
    Then the skip link is the first stop
    And every link and button of the page receives focus in reading order with a visible outline
    And pressing Enter on "See how it works" moves the focus to the steps section

  @SHM-12 @NFR-13 @web
  Scenario Outline: The home page fits a phone without sideways scrolling
    When a visitor opens the site on a screen <width> pixels wide
    Then the page does not scroll sideways
    And the headline and the call to download are fully visible

    Examples:
      | width |
      | 390   |
      | 360   |

  @SHM-12 @NFR-13 @web
  Scenario: The pairing steps fit a phone
    Given "Alice" is signed in and has no paired agent
    When Alice opens the site on a screen 390 pixels wide
    Then the page does not scroll sideways
    And the site shows the field "Pairing code" and the action "Pair agent"

  @SHM-12 @NFR-13 @web
  Scenario: The code signing policy page fits a phone
    When a visitor opens the code signing policy page on a screen 390 pixels wide
    Then the page does not scroll sideways

  @SHM-13 @NFR-07 @web
  Scenario: The home page asks nothing of another origin
    When a visitor opens the site
    Then no request went to another origin
    And every font file was served by the site's own origin

  @SHM-14 @web
  Scenario: The code signing policy page wears the site's shell
    When a visitor opens the code signing policy page
    Then the page has the site's header with the brand and the site's footer notice
    And the page has exactly one level 1 heading
    And the page keeps its title "Code signing policy" as a level 2 heading
