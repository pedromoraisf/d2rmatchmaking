# Scenarios of open-rooms, waiting for their steps (ADR 023). English Gherkin, tagged with the requirement they prove.
# Part A (@api, OPR-) moves to acceptance.feature in T10 with its steps; Part B (@web, OPW-) moves with the split feature in T11.
# not-scenario: OPR-14 — proved by unit tests with an in-memory span exporter and a counter read with reader.collect()
# not-scenario: OPR-15 — proved by `pnpm contracts:check` and openapi.int.test.ts, which pins every route

Feature: A player creates an open room or joins one directly
  From the room list a signed-in player creates a room with an activity, a difficulty and predefined tags and becomes its host.
  Another player joins it directly, with no queue and no ready check, under the same rules queueing has. A slot a member frees
  reopens on the list.

  Background:
    Given the platform is running with a fake clock
    And a signed-in player "Ana" in the Americas whose Sorceress is level 80 on ladder in the Lord of Destruction era
    And Ana's agent is paired and online and her site is open

  @OPR-01 @FR-37 @FR-14 @api
  Scenario: Creating a room makes the player its host
    When Ana creates a Baal room on Hell with the tag "teleporter"
    Then the answer is created
    And the room is in the Americas, ladder, softcore, Lord of Destruction, with room for 8
    And Ana is its host and only member
    And the room is "formed" and its game name starts with "mmbaalh-"
    And the room has no password

  @OPR-01 @FR-37 @api
  Scenario Outline: A room's capacity follows its activity
    When Ana creates a <activity> room on Hell
    Then the room has room for <capacity>

    Examples:
      | activity | capacity |
      | heralds  | 8        |
      | duel1v1  | 2        |
      | duel2v2  | 4        |
      | arena6   | 6        |

  @OPR-02 @FR-37 @api
  Scenario: A room carries only the tags it was created with
    When Ana creates a Cows room on Normal with the tags "leechers-welcome" and "chill"
    Then the room is listed with the tags "leechers-welcome" and "chill"

  @OPR-02 @FR-37 @api
  Scenario Outline: Anything outside the predefined tags is refused
    When Ana creates a Baal room on Hell with the tags <tags>
    Then the request is refused as invalid
    And no room was created

    Examples:
      | tags                                                          |
      | "meet me at the waypoint"                                     |
      | "teleporter" and "teleporter"                                 |
      | "teleporter", "chill", "fast-runs" and "no-leechers"          |

  @OPR-03 @FR-31 @FR-37 @api
  Scenario Outline: A player who fails an entry check cannot create a room
    Given <condition>
    When Ana creates a Baal room on Hell
    Then the answer is "<reason>"
    And no room was created

    Examples:
      | condition                                           | reason               |
      | Ana has no Battle.net account linked                | not-linked           |
      | Ana's agent is offline                              | agent-offline        |
      | Ana's site is closed                                | site-not-open        |
      | Ana's character has no declared ladder and era      | undeclared-character |
      | Ana's character has not unlocked Hell               | difficulty-locked    |
      | Ana's character is level 30                         | below-floor          |

  @OPR-03 @FR-31 @api
  Scenario: Someone who is not signed in cannot create a room
    Given a visitor with no session
    When the visitor creates a Baal room on Hell
    Then the answer is "unauthenticated"
    And no room was created

  @OPR-03 @FR-31 @api
  Scenario: A request from another origin cannot create a room
    When Ana creates a Baal room on Hell from another origin
    Then the answer is "forbidden"
    And no room was created

  @OPR-04 @INV-04 @api
  Scenario Outline: A player in a room or a ready check cannot create or join another
    Given Ana is <where>
    And an open Baal room of Bruno
    When Ana <action>
    Then the answer is "<answer>"

    Examples:
      | where                         | action                      | answer          |
      | a member of an open room      | creates a Chaos room on Hell | already-in-room |
      | a member of an open room      | joins Bruno's room          | already-in-room |
      | a member of an open ready check | creates a Chaos room on Hell | in-ready-check  |
      | a member of an open ready check | joins Bruno's room          | in-ready-check  |

  @OPR-04 @INV-04 @AD-184 @api
  Scenario Outline: Creating or joining a room removes the player's quick-match ticket
    Given Ana waits in the queue for a Baal match on Hell
    And an open Baal room of Bruno on Hell
    When Ana <action>
    Then Ana is no longer in the queue
    And Ana is in a room

    Examples:
      | action                       |
      | creates a Chaos room on Hell |
      | joins Bruno's room           |

  @OPR-04 @INV-04 @api
  Scenario: A refused join leaves the quick-match ticket alone
    Given Ana waits in the queue for a Baal match on Hell
    And a full Baal room of Bruno on Hell
    When Ana joins Bruno's room
    Then the answer is "room-full"
    And Ana is still in the queue

  @OPR-04 @api
  Scenario: Creating rooms over and over is limited
    Given Ana created 5 rooms and closed each one within the last 10 minutes
    When Ana creates a Baal room on Hell
    Then the answer is "too-many-rooms"
    And no room was created

  @OPR-05 @FR-37 @FR-25 @NFR-01 @api
  Scenario: A new room appears on the list of the other players within two seconds
    Given Bruno watches the room list
    When Ana creates a Baal room on Hell with the tag "fast-runs"
    And 2 seconds pass
    Then Bruno's list received that room as one added row
    And that row says Baal, Hell, ladder, softcore, Lord of Destruction, 1 of 8, the tag "fast-runs" and its origin is the platform

  @OPR-05 @FR-37 @api
  Scenario: A room leaves the list when its last slot is taken
    Given a PvP duel room of Ana for 2 on Hell, ladder, Lord of Destruction
    And Bruno watches the room list
    When Bruno joins Ana's room
    And 2 seconds pass
    Then Bruno's list received that room as removed because it is full
    And Ana asking for the open rooms does not list it

  @OPR-06 @FR-26 @api
  Scenario: Joining puts the player in the room with no queue and no ready check
    Given an open Baal room of Ana on Hell
    And Bruno is signed in with a Paladin level 82 on ladder in the Lord of Destruction era, his agent online and his site open
    When Bruno joins Ana's room
    Then the answer is ok
    And Bruno is a member of the room after Ana
    And the room lists 2 of 8
    And no ready check was opened for Bruno

  @OPR-07 @FR-26 @FR-08 @api
  Scenario Outline: A join is refused when the character does not fit the room
    Given an open <room>
    When Ana joins that room
    Then the answer is "<reasons>"
    And Ana is not in the room

    Examples:
      | room                                              | reasons                      |
      | Baal room on Hell for non-ladder                  | ladder-mismatch              |
      | Baal room on Hell in the Reign of the Warlock era | era-mismatch                 |
      | Baal room on Hell for hardcore                    | ladder-mismatch              |
      | Cows room on Hell, Ana's character locked to Nightmare | difficulty-locked       |
      | Chaos room on Hell, Ana's character level 30      | below-floor                  |

  @OPR-07 @FR-26 @FR-31 @api
  Scenario Outline: A join needs the agent and the site, like queueing
    Given an open Baal room of Bruno on Hell
    And <condition>
    When Ana joins Bruno's room
    Then the answer is "<reason>"

    Examples:
      | condition                                      | reason        |
      | Ana's agent is offline                         | agent-offline |
      | Ana's site is closed                           | site-not-open |
      | Ana has no Battle.net account linked           | not-linked    |

  @OPR-07 @FR-08 @api
  Scenario: A room of another region is not revealed
    Given an open Baal room of Bruno in Europe
    When Ana joins that room
    Then the answer is "room-not-found"

  @OPR-08 @FR-26 @api
  Scenario Outline: A leveling room takes a join at any live stage, a PvP room only before it starts
    Given an open <mode> room that is <stage> with a free slot
    When Ana joins that room
    Then the answer is <answer>

    Examples:
      | mode     | stage         | answer              |
      | leveling | formed        | ok                  |
      | leveling | awaiting_host | ok                  |
      | leveling | created       | ok                  |
      | leveling | active        | ok                  |
      | PvP      | formed        | ok                  |
      | PvP      | created       | ok                  |
      | PvP      | active        | "room-not-joinable" |

  @OPR-08 @FR-26 @api
  Scenario Outline: A full or ended room refuses a join
    Given an open Baal room that is <state>
    When Ana joins that room
    Then the answer is "<answer>"

    Examples:
      | state            | answer      |
      | full, 8 of 8     | room-full   |
      | closed           | room-closed |
      | expired          | room-closed |

  @OPR-08 @FR-26 @api
  Scenario: A join to a room that does not exist is not found
    When Ana joins a room that does not exist
    Then the answer is "room-not-found"

  @OPR-08 @FR-26 @api
  Scenario: Two players asking for the last slot at once, one gets it
    Given an open Baal room on Hell with 7 of 8 players
    And Bruno and Carla are signed in and eligible
    When Bruno and Carla join that room at the same moment
    Then exactly one of them is a member
    And the other is answered "room-full"
    And the room holds 8 members

  @OPR-09 @INV-06 @FR-26 @api
  Scenario: A player joins an active leveling room and stays unconfirmed
    Given an active Baal room of Ana on Hell with 3 of 8 players, all confirmed
    When Bruno joins that room
    Then the room is "active"
    And Bruno is a member who is not confirmed
    And the other 3 members are still confirmed

  @OPR-09 @INV-06 @api
  Scenario: A new member is confirmed when their agent reads the game name
    Given an active Baal room of Ana on Hell where Bruno joined and is not confirmed
    When Bruno's agent reads the room's game name
    Then Bruno is confirmed
    And the room is "active"

  @OPR-10 @INV-06 @FR-15 @api
  Scenario: A host alone never starts the room
    Given Ana created a Baal room on Hell
    When Ana's agent reads the room's game name
    Then the room is "created"
    And Ana is confirmed

  @OPR-10 @INV-06 @FR-15 @api
  Scenario: A room starts when its members are confirmed
    Given a created Baal room of Ana on Hell where Ana is confirmed
    And Bruno joined and the room is "created"
    When Bruno's agent reads the room's game name
    Then the room is "active"

  @OPR-10 @INV-06 @FR-26 @api
  Scenario: A PvP room with open slots waits for the last one
    Given a created PvP room for 4 of Ana on Hell where Ana and Bruno are confirmed
    When Bruno's agent reads the room's game name
    Then the room is "created"
    And the room still accepts joins
    When Carla and Dani join and their agents read the room's game name
    Then the room is "active"
    And the room no longer accepts joins

  @OPR-11 @FR-16 @FR-26 @api
  Scenario: A joiner's agent is told which game to look for
    Given an open Baal room of Ana on Hell in run 1
    When Bruno joins Ana's room
    Then Bruno's agent receives the assignment of run 1 with the room's game name
    And Ana sees Bruno in the party, not confirmed
    And Bruno's agent was sent no command

  @OPR-11 @FR-26 @api
  Scenario: A joiner sees the room as theirs
    Given an open Baal room of Ana on Hell
    When Bruno joins Ana's room
    Then Bruno asking for his current room gets that room
    And Bruno is not the host

  @OPR-12 @FR-26 @FR-37 @api
  Scenario: A slot a member frees reopens on the list
    Given an open Baal room on Hell with 8 of 8 players
    And Bruno watches the room list
    When one member leaves the room
    And 2 seconds pass
    Then Bruno's list received that room as one added row with 7 of 8
    And Ana joining that room is accepted

  @OPR-12 @FR-32 @INV-12 @api
  Scenario: A member dropped by the agent's absence frees the slot too
    Given an open Baal room on Hell with 8 of 8 players
    When one member's agent has been offline beyond the tolerance
    And 2 seconds pass
    Then the room is listed again with 7 of 8

  @OPR-12 @INV-12 @api
  Scenario: The host leaving a room passes the role on
    Given Ana created a Baal room on Hell and Bruno joined
    When Ana leaves the room
    Then Bruno is the host
    And the room is listed with 1 of 8

  @OPR-12 @FR-37 @api
  Scenario: The last member leaving closes the room
    Given Ana created a Baal room on Hell
    When Ana leaves the room
    Then the room is "closed"
    And the open rooms do not list it

  @OPR-13 @INV-07 @FR-17 @api
  Scenario: A room whose host never creates the game expires with its joiners
    Given Ana created a Baal room on Hell and Bruno joined
    When 3 minutes pass without Ana's agent reading the game name
    Then the room is "expired"
    And Ana and Bruno are free to create or join another room
    And the open rooms do not list it

  @OPR-16 @FR-37 @FR-26 @api
  Scenario: Staging bots join the room the maintainer created
    Given the maintainer created a Baal room on Hell on staging
    When 3 bots are started with the scenario "join-open-room" for Baal on Hell
    Then the 3 bots are members of that room
    And their fake agents confirmed presence

  @OPR-16 @FR-37 @api
  Scenario: A staging bot creates a room the maintainer can join
    When a bot is started with the scenario "host-open-room" for Baal on Hell
    Then an open Baal room of the bot is listed
    And its game was created by the bot's fake agent

  @OPR-16 @api
  Scenario: The bots refuse a target that is not staging
    When the bots are started with the scenario "join-open-room" against a production API
    Then they stop before any request

  @OPW-01 @FR-37 @web
  Scenario: Creating a room from the list
    Given Ana is on the room list
    When Ana presses "Create a room"
    And she chooses Baal, Hell and the tags "teleporter" and "fast-runs"
    And she presses "Create"
    Then she is on the room screen of her new room
    And the form showed her character's ladder, core and Lord of Destruction era read-only

  @OPW-02 @FR-37 @FR-09 @web
  Scenario: The form offers only what the character may do
    Given Ana's character has unlocked Normal and Nightmare
    When Ana opens the create form
    Then the difficulties offered are Normal and Nightmare
    And the activities offered are Baal, Chaos, Cows, Terror Zone, Heralds, Duel 1v1, Duel 2v2 and Arena 6
    And she cannot choose a fourth tag after three

  @OPW-02 @FR-37 @FR-31 @web
  Scenario Outline: The create button is disabled with its reason
    Given <condition>
    When Ana opens the create form
    Then "Create" is disabled and says <reason>

    Examples:
      | condition                                        | reason                                      |
      | Ana's character has no declared ladder and era   | "Declare the ladder and era on your profile" |
      | Ana's agent is offline                           | "Your agent is offline"                     |
      | Ana is already in a room                         | "You are already in a room"                 |

  @OPW-03 @FR-26 @web
  Scenario: Joining a room from its row
    Given Ana is on the room list with an open Baal room of Bruno that her character fits
    When Ana presses "Join" on that row
    Then she is on the room screen of that room

  @OPW-03 @FR-26 @web
  Scenario Outline: A row that cannot be joined says why
    Given Ana is on the room list with <row>
    Then the "Join" of that row is disabled and says <reason>

    Examples:
      | row                                              | reason                            |
      | a full room                                      | "Full"                            |
      | a PvP room that already started                  | "Already started"                 |
      | a room of another ladder                         | "Different ladder"                |

  @OPW-03 @FR-26 @web
  Scenario: A join refused after the click keeps the player on the list
    Given Ana is on the room list with a room that fills up just before she joins
    When Ana presses "Join" on that row
    Then she sees "This room is full" and stays on the list

  @OPW-04 @FR-37 @web
  Scenario: A row shows its tags
    Given Ana is on the room list with a room tagged "teleporter" and "chill"
    Then that row shows the tags "Teleporter" and "Chill"

  @OPW-05 @FR-37 @web
  Scenario: The empty state's call to create a room works
    Given Ana is on the room list and no room is open
    When Ana presses "Create a room" in the empty state
    Then the create form is open

  @OPW-06 @NFR-12 @NFR-13 @web
  Scenario: The form works in Portuguese, by keyboard, on a phone
    Given Ana's language is Portuguese and her screen is 390 pixels wide
    When she creates a room using only the keyboard
    Then every label of the form is in Portuguese
    And the page does not scroll sideways
