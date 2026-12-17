# Acceptance scenarios for layout-fix (ADR 023). Steps: tests/acceptance/steps/layout-fix.steps.ts.

Feature: The open rooms table and the landing hero fit the page as in the prototype
  Measured in a browser at the widths the maintainer uses, not by screenshots.

  Background:
    Given the platform is running with a fake clock

  @LYF-01 @LYF-02 @RLU-08 @web
  Scenario: The room table shows all five columns at 1280 px without scrolling sideways
    Given a signed-in player "Ana" in the Americas whose Sorceress is level 80 on ladder in the Lord of Destruction era
    And a Baal room on Hell with 3 of 8 players is listed
    When Ana opens the room list in a window 1280 px wide
    Then the room table shows its five columns including "Join"
    And the room table's box does not scroll sideways
    And the agent status is not in a column beside the list

  @LYF-04 @LYF-05 @LYF-06 @LYF-07 @web
  Scenario Outline: The landing's hero is full-bleed and its mascot sits in the text column
    When a visitor opens the site in a window <width> px wide
    Then the hero spans the window from edge to edge
    And the hero's text starts where the header's content starts
    And the mascot is above the eyebrow in the text column
    And the hero scene stays inside the content container

    Examples:
      | width |
      | 1280  |
      | 1920  |
