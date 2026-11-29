# Acceptance scenarios for profile (ADR 023). English Gherkin. Executed as-is by tests/acceptance (playwright-bdd).
# The agent here is the acceptance suite's agent client: it sends heartbeats and character readings over HTTP with its
# token, as the real agent does. Scenarios tagged @PRF-05 and @PRF-11 need the room list and the region field of
# `room-list` (PR #225); their steps are written in Batch 2, after it merges, and this file reaches the phase branch
# together with all its steps (lessons).
#
# not-scenario: PRF-12 — proved by a component test: every Preferences row is a label, a help line and a control, and no placeholder, disabled control or "coming soon" text stands for the sightings switch
# not-scenario: PRF-13 — proved by the locale completeness test (same keys in en.json and pt-BR.json, no empty value), a source rule against literal text in the profile's components and a test that no string is typed in capitals; pt-BR is read in @PRF-09
# not-scenario: PRF-15 — proved by unit tests with an in-memory span exporter: bounded attributes on the region route and the page's reads, no character name, account id or pairing code
# not-scenario: PRF-16 — proved by `pnpm contracts:check` and the API's OpenAPI route-list integration test (PUT /v1/me/region, `region` on MeResponse)

Feature: The profile holds the player's account, characters, agent and preferences
  A signed-in player opens one page for what the agent read, what they declare once, the state of their desktop agent
  and the few settings that are theirs. A character without ladder and era cannot queue or join a room, and says why.

  Background:
    Given "Alice" is signed in and has a paired agent

  @PRF-01 @FR-02 @web
  Scenario: A signed-in player opens the profile from the header
    When Alice opens the site and follows the profile chip in the header
    Then she is on "/profile"
    And she sees "Alice" and "Signed in with Battle.net"
    And she sees the sections "Desktop agent", "Your characters" and "Preferences" in that order

  @PRF-01 @FR-02 @web
  Scenario: A visitor who is not signed in does not see the profile
    Given Alice is signed out
    When she opens "/profile"
    Then she sees the landing page
    And she sees no account name and no character

  @PRF-02 @FR-02 @NFR-01 @web
  Scenario: The profile lists what the agent read and a new reading arrives without a reload
    Given Alice's agent has registered "Sorc" a level 85 softcore Sorceress with Normal and Nightmare unlocked
    And Alice has the profile open
    When Alice's agent registers "Hammer" a level 88 hardcore Paladin with Normal, Nightmare and Hell unlocked
    Then the profile lists "Hammer" within 2 seconds
    And she sees "Sorc", Sorceress, level 85, softcore, with Normal and Nightmare unlocked
    And she sees "Declare ladder and era to queue with this character" on "Sorc"

  @PRF-02 @FR-02 @web
  Scenario: With no characters the profile says how they appear
    When Alice opens the profile
    Then she sees "Enter a game with it once. The agent sees it and it shows up here."
    And she sees no control to add a character by hand

  @PRF-03 @FR-02 @web
  Scenario: The player declares ladder and era once, by keyboard only
    Given Alice's agent has registered "Sorc" a level 85 softcore Sorceress with Normal and Nightmare unlocked
    When Alice opens the profile and, using only the keyboard, declares "Sorc" as non-ladder, Expansion
    Then she sees "Sorc" as non-ladder, Expansion
    And she sees "Ready to queue" on "Sorc"
    And she no longer sees "Declare ladder and era to queue with this character" on "Sorc"

  @PRF-03 @FR-02 @web
  Scenario: A declared character keeps its declaration and offers no way to change it
    Given Alice's agent has registered "Sorc" a level 85 softcore Sorceress with Normal and Nightmare unlocked
    And Alice has declared "Sorc" as ladder, Reign of the Warlock
    When Alice's agent registers "Sorc" a level 86 softcore Sorceress with Normal and Nightmare unlocked
    And Alice opens the profile
    Then she sees "Sorc" at level 86 as ladder, Reign of the Warlock
    And "Sorc" offers no control to change ladder or era

  @PRF-03 @FR-02 @web
  Scenario: Save stays off until both ladder and era are chosen
    Given Alice's agent has registered "Sorc" a level 85 softcore Sorceress with Normal and Nightmare unlocked
    When Alice opens the profile and chooses only ladder for "Sorc"
    Then "Save" is off for "Sorc"

  @PRF-04 @FR-02 @web
  Scenario: A character without ladder and era cannot queue, and the profile says why
    Given Alice's agent has registered "Sorc" a level 85 softcore Sorceress with Normal and Nightmare unlocked
    When Alice opens the profile
    Then "Sorc" shows "Declare ladder and era to queue with this character" in words
    And Alice cannot queue with "Sorc"

  @PRF-05 @FR-02 @FR-26 @web
  Scenario: A character without ladder and era cannot join a room, and the room list says the same words
    Given Alice's agent has registered "Sorc" a level 85 softcore Sorceress with Normal and Nightmare unlocked
    And an open platform room that suits a level 85 softcore Sorceress
    When Alice opens the room list with "Sorc"
    Then the room is not joinable and the reason reads "Declare ladder and era to queue with this character"
    When Alice declares "Sorc" as ladder, Reign of the Warlock
    Then the room is joinable without a reload

  @PRF-06 @FR-05 @web
  Scenario Outline: The profile shows the state of the desktop agent
    Given Alice's agent is <state>
    When Alice opens the profile
    Then the "Desktop agent" section shows "<text>"
    And the section says the agent is read-only

    Examples:
      | state                                       | text                          |
      | online with the game closed                 | Online · game closed          |
      | online with the game open on character select | Online · game open          |
      | offline                                     | Offline                       |

  @PRF-06 @FR-05 @web
  Scenario: A player with no agent sees the pairing steps
    Given Alice has no paired agent
    When Alice opens the profile
    Then the "Desktop agent" section shows "No agent paired"
    And she sees the steps to pair this PC

  @PRF-06 @FR-05 @NFR-01 @web
  Scenario: The agent's state reaches the open profile without a reload
    Given Alice has the profile open
    When Alice's agent stops sending heartbeats
    Then the "Desktop agent" section shows "Offline" within 50 seconds

  @PRF-07 @FR-04 @web
  Scenario: The player revokes the agent after a confirmation, by keyboard only
    Given Alice has the profile open
    When Alice, using only the keyboard, asks to revoke her agent
    Then a dialog says "This PC stops confirming your presence"
    When she confirms
    Then the "Desktop agent" section shows "No agent paired"
    And the revoked agent's token is refused

  @PRF-07 @FR-04 @web
  Scenario: Cancelling the revoke changes nothing
    Given Alice has the profile open
    When Alice asks to revoke her agent and presses Escape
    Then the dialog closes and the focus returns to the control that opened it
    And her agent is still paired

  @PRF-08 @FR-04 @FR-05 @web
  Scenario: A new PC takes the place of the current one
    Given Alice has the profile open
    When Alice asks to pair another PC and enters a valid code from a second agent
    Then the "Desktop agent" section shows the second agent
    And the first agent's token is refused

  @PRF-08 @FR-04 @FR-05 @web
  Scenario: A refused code leaves the current agent paired
    Given Alice has the profile open
    When Alice asks to pair another PC and enters a code that does not exist
    Then she sees why the code was refused
    And her first agent is still paired

  @PRF-09 @NFR-12 @web
  Scenario: The player switches the language and the choice stays in this browser
    Given Alice's browser prefers English
    When Alice opens the profile and chooses Portuguese (Brazil) as the site language
    Then the profile shows "Seus personagens" without a reload
    When she opens the profile again in a new tab
    Then the profile still shows "Seus personagens"
    And the language line says the agent follows the Windows display language

  @PRF-09 @NFR-12 @web
  Scenario: A browser that keeps nothing still switches the language
    Given Alice's browser refuses to store site data
    When Alice opens the profile and chooses Portuguese (Brazil) as the site language
    Then the profile shows "Seus personagens" without a reload

  @PRF-10 @FR-12 @web
  Scenario: The profile says where the accept hotkey is set and offers no way to change it
    When Alice opens the profile
    Then the "Preferences" section says the accept hotkey is set in the agent, in Agent options from the tray menu
    And it says the default is "Ctrl+Shift+A"
    And it does not show "Ctrl+Shift+A" as her current key
    And it has no field that changes the hotkey
    And the site sent the agent no command

  @PRF-11 @FR-25 @FR-08 @web
  Scenario: The player sets the region and the room list follows it
    Given a platform room in Europe and a platform room in the Americas are open
    And Alice sees the Americas room on the room list
    When Alice opens the profile and chooses Europe as her region
    Then she sees "Europe" chosen
    And the room list shows the Europe room and not the Americas room

  @PRF-11 @FR-25 @api
  Scenario Outline: A region that is not allowed, or not asked by the player, changes nothing
    When <who> sets the region to "<region>" <how>
    Then the answer is "<status>"
    And Alice's region is still "americas"

    Examples:
      | who   | region   | how                 | status |
      | Alice | mars     | from the site       | 400    |
      | Alice | europe   | without a session   | 401    |
      | Alice | europe   | from another origin | 403    |

  @PRF-14 @NFR-13 @web
  Scenario: The profile is operable by keyboard alone, in reading order
    Given Alice's agent has registered "Sorc" a level 85 softcore Sorceress with Normal and Nightmare unlocked
    When Alice opens the profile and presses Tab through the page
    Then the focus visits Sign out, the agent's controls, the character's declaration, the language and the region, in that order
    And every focused control shows a focus ring

  @PRF-14 @NFR-13 @web
  Scenario Outline: The profile does not scroll sideways on a phone
    Given Alice's agent has registered "Sorc" a level 85 softcore Sorceress with Normal and Nightmare unlocked
    When Alice opens the profile on a screen <width> pixels wide
    Then the page does not scroll sideways

    Examples:
      | width |
      | 390   |
      | 360   |
