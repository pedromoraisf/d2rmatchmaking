# Acceptance scenarios for agent-telemetry-fix (ADR 023). English Gherkin. Executed as-is by tests/acceptance (playwright-bdd).
# not-scenario: ATF-01 — the Windows agent is not in the acceptance stack; proved by a Rust unit test that exports a batch through the sanitizing exporter into an in-memory OTLP capture and reads the five resource keys
# not-scenario: ATF-02 — proved by the same unit test with a provider resource that also holds a host name and a process id: only the five keys leave
# not-scenario: ATF-03 — agent only; proved by Rust unit tests on a trace id that starts with zeros (traceparent text and exported span id)
# not-scenario: ATF-05 — a documentation rule; proved by review of telemetry.md and by the TraceQL query run once on grafanacloud-traces
# not-scenario: ATF-06 — proved by Rust unit tests on the pure function at every boundary
# not-scenario: ATF-07 — agent only; proved by Rust unit tests on the pure function and on the sampler with fixed trace ids
# not-scenario: ATF-08 — agent only; proved by Rust unit tests on the pure function and the sampler in the full tier
# not-scenario: ATF-09 — agent only; proved by Rust unit tests on tier_of and the decision for no channel and an unknown channel
# not-scenario: ATF-10 — agent only; proved by a Rust unit test on the sampler with a sampled and an unsampled local parent
# not-scenario: ATF-11 — proved by the harness source rule (no new environment read in the agent) and the existing switch rule, `diagnosticsSwitchViolations`
# not-scenario: ATF-12 — a documentation rule; proved by review of telemetry.md

Feature: A trace id that starts with zeros survives the relay
  The agent's trace ids are 32 hex digits. Tempo's search prints some of them shorter, but the backend keeps the whole id,
  and the relay forwards the agent's batch without changing it.

  @ATF-04 @NFR-09 @slow @api
  Scenario: A batch whose trace id starts with zeros is read back by its 32-digit id
    Given the telemetry backend is running locally
    And the API runs as "staging"
    When an agent posts a trace batch whose trace id is "00a1b2c3d4e5f60718293a4b5c6d7e8f" to the relay
    Then the backend returns the trace "00a1b2c3d4e5f60718293a4b5c6d7e8f" within 30 seconds
