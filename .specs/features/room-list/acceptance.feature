# Acceptance scenarios for room-list (ADR 023). English Gherkin. Executed as-is by tests/acceptance (playwright-bdd).
# Part A (@api, RLS-) is delivered by room-list; Part B (@web, RLU-) moves with its steps to room-list-screen (tasks.md T7).
# not-scenario: RLS-16 — proved by unit tests with an in-memory span exporter and a counter read with reader.collect()
# not-scenario: RLS-17 — proved by `pnpm contracts:check` and openapi.int.test.ts, which pins every route
# not-scenario: RLS-18 — proved by `pnpm test:load`, full-summary.check.mjs and the nightly's load section

Feature: A signed-in player sees the open rooms of their region, live
  The room list is the main screen. It lists the platform rooms that still have a free slot, only in the player's
  region, tells whether the player's character fits each one, and changes within two seconds when a room does.

  Background:
    Given the platform is running with a fake clock
    And a signed-in player "Ana" in the Americas whose Sorceress is level 80 on ladder in the Lord of Destruction era

  @RLS-01 @FR-25 @api
  Scenario: A room opened by a match remembers where it is
    Given a match of a PvP duel on Hell, ladder, Lord of Destruction in the Americas has formed
    When the room of that match is read
    Then the room is in the Americas on ladder in the Lord of Destruction era with room for 2

  @RLS-01 @FR-25 @api
  Scenario: A room that has no facts is never listed
    Given a room that was opened before rooms kept their facts and is still live
    When Ana asks for the open rooms
    Then that room is not in the list

  @RLS-02 @FR-25 @api
  Scenario: The list shows live rooms with a free slot
    Given a leveling room for Baal on Hell in the Americas with 3 of 8 players
    And a leveling room for Cows on Normal in the Americas with 8 of 8 players
    And a leveling room for Chaos on Hell in the Americas that closed a minute ago
    When Ana asks for the open rooms
    Then the list has exactly the Baal room
    And that row says Baal, Hell, ladder, softcore, Lord of Destruction, 3 of 8 and its stage
    And that row says its origin is the platform

  @RLS-02 @FR-25 @api
  Scenario: Rooms come oldest first
    Given a Baal room opened at 10:00 and a Chaos room opened at 09:00, both with free slots
    When Ana asks for the open rooms
    Then the Chaos room comes before the Baal room

  @RLS-03 @FR-25 @api
  Scenario: Someone who is not signed in sees nothing
    Given a visitor with no session
    When the visitor asks for the open rooms
    Then the answer is "unauthenticated" and lists no room

  @RLS-04 @FR-25 @FR-08 @api
  Scenario: Only the player's region is listed
    Given a Baal room in the Americas with free slots
    And a Baal room in Europe with free slots
    When Ana asks for the open rooms
    Then the list names the Americas as its region
    And the list has only the Americas room

  @RLS-04 @FR-25 @api
  Scenario: There is no region filter
    When Ana asks for the open rooms of Europe
    Then the request is refused as invalid

  @RLS-05 @FR-25 @api
  Scenario Outline: Each filter keeps only the rooms that match
    Given open rooms of every activity, difficulty, ladder and core in the Americas
    When Ana asks for the open rooms with <filter>
    Then every room listed matches <filter>
    And no matching room is missing

    Examples:
      | filter                 |
      | origin platform        |
      | activity heralds       |
      | activity duel2v2       |
      | difficulty nightmare   |
      | ladder non-ladder      |
      | core hardcore          |

  @RLS-05 @FR-25 @api
  Scenario: Filters combine
    Given open rooms of every activity, difficulty, ladder and core in the Americas
    When Ana asks for the open rooms with activity baal, difficulty hell and core hardcore
    Then every room listed is a Hell hardcore Baal room

  @RLS-05 @FR-25 @api
  Scenario: An activity outside the glossary is refused
    When Ana asks for the open rooms with activity "rush"
    Then the request is refused as invalid

  @RLS-06 @FR-25 @FR-26 @api
  Scenario: Only rooms that accept a join now
    Given a leveling room for Baal that is active with 5 of 8 players
    And a PvP duel room that is active with 1 of 2 players after a member left
    And a PvP duel room that is awaiting its host with 1 of 2 players
    When Ana asks for the open rooms with only rooms with a free slot
    Then the list has the Baal room and the duel that is awaiting its host
    And the active duel is not in it

  @RLS-06 @FR-25 @FR-26 @api
  Scenario: Without the filter the list shows a room that cannot take a join as such
    Given a PvP duel room that is active with 1 of 2 players after a member left
    When Ana asks for the open rooms
    Then the duel is in the list and says it does not accept a join

  @RLS-07 @FR-25 @api
  Scenario: A character that fits is told so
    Given a leveling room for Baal on Hell on ladder in the Lord of Destruction era with free slots
    When Ana asks for the open rooms for her Sorceress
    Then that row says her Sorceress fits

  @RLS-07 @FR-25 @api
  Scenario Outline: A character that does not fit is told every reason
    Given a leveling room <room> with free slots
    And Ana's Sorceress is <character>
    When Ana asks for the open rooms for her Sorceress
    Then that row says her Sorceress does not fit because of <reasons>

    Examples:
      | room                                                | character                                                         | reasons                           |
      | on Hell on ladder in the Lord of Destruction era    | level 60, unlocked up to Hell, on ladder, Lord of Destruction     | below-floor                       |
      | on Hell on non-ladder in the Lord of Destruction era | level 80, unlocked up to Hell, on ladder, Lord of Destruction    | ladder-mismatch                   |
      | on Hell on ladder in the Reign of the Warlock era   | level 80, unlocked up to Hell, on ladder, Lord of Destruction     | era-mismatch                      |
      | on Hell on ladder in the Lord of Destruction era    | level 80, unlocked up to Nightmare, on ladder, Lord of Destruction | difficulty-locked                 |
      | on Hell on ladder in the Lord of Destruction era    | level 80, unlocked up to Hell, with no ladder and era declared    | undeclared-character              |
      | on Hell on non-ladder in the Reign of the Warlock era | level 30, unlocked up to Normal, on ladder, Lord of Destruction | below-floor, difficulty-locked, ladder-mismatch, era-mismatch |

  @RLS-07 @FR-25 @api
  Scenario: A character that is not the player's is refused
    Given another player's Paladin
    When Ana asks for the open rooms for that Paladin
    Then the answer is "not found"

  @RLS-08 @FR-25 @api
  Scenario: Only the rooms my character can join
    Given a Baal room Ana's Sorceress fits and a Chaos room on non-ladder that she does not
    When Ana asks for the open rooms for her Sorceress with only rooms my character can join
    Then the list has only the Baal room

  @RLS-08 @FR-25 @api
  Scenario: The fit filter needs a character
    When Ana asks for the open rooms with only rooms my character can join and no character
    Then the request is refused as invalid

  @RLS-09 @FR-25 @api
  Scenario: Spotted rooms are not listed in F3
    Given a Baal room in the Americas with free slots
    When Ana asks for the open rooms from the origin "spotted"
    Then the list is empty

  @RLS-10 @FR-25 @NFR-04 @api
  Scenario: A row says nothing about who is in the room
    Given a leveling room for Baal with 3 of 8 players
    When Ana asks for the open rooms
    Then the row carries counts only
    And the answer names no account, BattleTag or character

  @RLS-11 @FR-25 @NFR-01 @api
  Scenario: A stream that watches starts with the list
    Given a Baal room in the Americas with free slots
    When Ana's site opens its stream watching the room list
    Then its first event is the list as it stands, with the region and a sequence number
    And that event has the same rooms as asking for the open rooms

  @RLS-11 @NFR-14 @api
  Scenario: A stream that does not watch gets no list
    Given a Baal room in the Americas with free slots
    When Ana's site opens its stream without watching the room list
    Then it receives no room list event

  @RLS-12 @FR-25 @NFR-01 @api
  Scenario: A joining member changes the list within two seconds
    Given Ana's site is watching the room list and a Baal room has 3 of 8 players
    When a fourth player joins the Baal room
    Then within 2 seconds Ana's site is told that room now has 4 of 8

  @RLS-12 @NFR-01 @api
  Scenario: Changes within one second leave together, once per room
    Given Ana's site is watching the room list and two rooms are listed
    When one room gains a player, then another, then the first loses one within one second
    Then Ana's site gets one change event
    And each of the two rooms appears once, with its last state

  @RLS-12 @NFR-14 @api
  Scenario: A change that leaves a room as it was sends nothing
    Given Ana's site is watching the room list and a Baal room has 3 of 8 players
    When a player joins and leaves within one second
    Then Ana's site gets no change event

  @RLS-13 @NFR-14 @api
  Scenario: A room that enters, changes and leaves is sent as little as possible
    Given Ana's site is watching the room list
    When a room opens with a free slot
    Then the change event carries that room whole
    When that room gains a player
    Then the change event carries only the room's id, its player count and its stage
    When that room fills
    Then the change event carries only the room's id and the reason "full"

  @RLS-13 @FR-25 @api
  Scenario Outline: A room that ends leaves the list with its reason
    Given Ana's site is watching the room list and a Baal room is listed
    When the room <ends>
    Then Ana's site is told the room left, with the reason "<reason>"

    Examples:
      | ends                          | reason  |
      | is closed by its host         | closed  |
      | expires with no host          | expired |

  @RLS-14 @NFR-01 @api
  Scenario: The sequence number rises and the snapshot says where it stands
    Given Ana's site is watching the room list
    When three changes leave the server in three separate seconds
    Then their sequence numbers are one higher each than the one before
    And a stream opened after the second change starts with a list whose sequence number is the second's

  @RLU-06 @NFR-01 @web
  Scenario: A change older than the snapshot is not applied
    Given a client holds a list with sequence number 7
    When it receives a change with sequence number 7
    Then it ignores that change
    When it receives a change with sequence number 8
    Then it applies that change

  @RLS-15 @NFR-14 @api
  Scenario: Another region's changes do not reach Ana
    Given Ana's site is watching the room list
    When a Baal room opens in Europe
    Then Ana's site gets no event

  @RLU-01 @FR-25 @web
  Scenario: The room list is where a signed-in player lands
    Given Ana is signed in
    When she opens the site
    Then she sees the room list with her agent's status and her profile chip

  @RLU-02 @FR-25 @FR-35 @web
  Scenario: A row says what the room is
    Given a Baal room on Hell with 3 of 8 players is listed
    When Ana looks at the list
    Then she sees its origin mark, its game name, Baal, Hell, ladder, softcore, its era, its stage and "3 / 8"

  @RLU-02 @FR-25 @web
  Scenario: A room that cannot take a join says so
    Given a PvP duel that is active with a free slot is listed
    When Ana looks at the list
    Then its row says it does not accept a join now

  @RLU-03 @FR-25 @web
  Scenario: Filters narrow the list as the player chooses
    Given rooms of several activities and difficulties are listed
    When Ana chooses the activity Baal and the difficulty Hell
    Then only the Hell Baal rooms are shown

  @RLU-03 @FR-25 @web
  Scenario: Only rooms with a free slot and only rooms my character can join
    Given a Baal room she fits and a Chaos room she does not fit are listed
    When Ana chooses only rooms my character can join
    Then only the Baal room is shown

  @RLU-04 @FR-25 @web
  Scenario: A room the character does not fit says why
    Given a room on hardcore ladder is listed and Ana's active character is softcore
    When Ana looks at the list
    Then the row says her character does not fit, and why

  @RLU-05 @FR-25 @web
  Scenario: No room matches
    Given no room is listed
    When Ana looks at the list
    Then she sees the empty state with "Create a room" and "Quick match"
    And both are disabled with the reason shown until their features exist

  @RLU-06 @FR-25 @NFR-01 @web
  Scenario: The list follows the stream
    Given Ana is looking at the list with a Baal room of 3 of 8 players
    When a fourth player joins that room
    Then within 2 seconds her list shows "4 / 8"

  @RLU-06 @NFR-01 @web
  Scenario: A reconnect takes the list again
    Given Ana is looking at the list
    When her site's stream is cut and comes back
    Then her list is the server's list as it stands

  @RLU-07 @NFR-12 @web
  Scenario: The list speaks Portuguese
    Given Ana's language is Brazilian Portuguese
    When she looks at the list
    Then every label, filter and message is in Portuguese

  @RLU-08 @NFR-13 @web
  Scenario: The list is usable with the keyboard alone
    Given a list with several rooms
    When Ana uses only the keyboard
    Then she can reach every filter and every row, and see where she is

  @RLU-08 @NFR-13 @web
  Scenario: The list fits a phone
    Given Ana has a list with several rooms
    When she opens it on a 390 pixel wide screen
    Then the page does not scroll sideways
    And only the room table scrolls inside its own box
