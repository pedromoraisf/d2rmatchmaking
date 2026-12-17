# Acceptance scenarios for agent-window (ADR 023). English Gherkin. Executed as-is by tests/acceptance (playwright-bdd).
# The agent's window is not in the acceptance stack (the agent runs headless there, as in agent-skeleton and
# agent-room-lifecycle), so what the window shows is proved by component tests, stories of each state, the source-rule
# test and the Windows build's `--self-check`. The two scenarios below prove that the new window changes nothing the
# agent reads or sends (AGW-17) and that the accept hotkey still works (AGW-18).
# not-scenario: AGW-01 — proved by a Rust test on tauri.conf.json (320 x 440, not resizable), a component test of the layout and a story of each state
# not-scenario: AGW-02 — proved by Vitest unit tests of windowState over a table of agent views and consents, including the priority order
# not-scenario: AGW-03 — proved by a component test (code in two groups, minutes left, the get_new_code command) and a story
# not-scenario: AGW-04 — proved by a component test and a story
# not-scenario: AGW-05 — proved by a component test (the hotkey of the view, no countdown, no Accept) and a story
# not-scenario: AGW-06 — proved by a component test (name, reveal hint, another game) and a story
# not-scenario: AGW-07 — proved by a component test and a story; the confirmation itself is the @AGW-17 scenario
# not-scenario: AGW-08 — proved by one component test per cause, with a check that no state relies on colour alone, and a story
# not-scenario: AGW-09 — proved by a component test (terms before any state, set_consent on agree, full text and back) and a story; consent before capture stays the characters feature's acceptance scenarios
# not-scenario: AGW-10 — proved by Rust unit tests of the target table and the URL builder, a component test that the window sends a target name and never a URL, and the navigation rule of agent-source-rules
# not-scenario: AGW-11 — proved by Rust unit tests of the tray menu model and the Windows build's --self-check
# not-scenario: AGW-12 — proved by component tests (withdraw, hotkey refusal codes, diagnostics switch and notice, English and pt-BR); the OBT-14 to OBT-17 tests are migrated one to one
# not-scenario: AGW-13 — proved by a component test of the panel on the fixtures of today's DiagnosticsView tests and a story
# not-scenario: AGW-14 — proved by a source-rule test that builds the window for each channel and scans the output, with a fixture a leaking build must fail, and a Rust unit test of the view filter
# not-scenario: AGW-15 — proved by locales.test.ts (same keys in both files, no empty value, the panel's files separate) and a source rule against literal text in the window's components
# not-scenario: AGW-16 — proved by scripts/design/check-tokens.mjs over the window, contrast and keyboard component tests, and the design system's Storybook accessibility checks

Feature: The agent's lean window changes what the player sees, not what the agent does
  A player who installs the agent sees the new window, and the matchmaking journey behind it is the one that already
  worked: presence is confirmed by the same observation, and the hotkey still accepts a ready check.

  @AGW-17 @FR-05 @agent
  Scenario: Presence is confirmed by the same observation as before the new window
    Given Alice is the host of a room awaiting the host, with her agent online
    When Alice's agent sees the game name of the current run
    Then Alice's agent shows the room as presence confirmed

  @AGW-18 @FR-12 @agent
  Scenario: The accept hotkey still accepts, whatever the window shows
    Given Alice and Bob are ready to queue for a GM duel on Hell in the Americas
    And Alice and Bob have joined that queue
    And Alice's agent is the headless agent
    When Alice presses the agent's accept hotkey
    Then Alice's acceptance is recorded within 2 seconds
    And the agent sent nothing to the game
