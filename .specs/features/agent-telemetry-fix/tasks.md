# Agent Telemetry Fix — Tasks

Spec: `spec.md` · Scenarios: `acceptance.feature` · Branch: `feat/F3-agent-telemetry-fix` → `phase/F3`

Rules:

- One PR for the feature into `phase/F3`. `acceptance.feature` reaches the phase branch only inside that PR, with its
  steps (lessons: `missingSteps: 'fail-on-gen'`), so T6 and the feature file travel together.
- `CARGO` = `cargo` in `apps/agent/src-tauri`. The Windows app crate (`d2rmm-agent`) is proven by CI; the pre-push hook
  builds it here (Tauri Linux libs, `pnpm --filter @d2rmm/agent build` once in a fresh checkout).
- No crate is added (`opentelemetry_sdk` already holds `ShouldSample`), so no task runs `cargo deny`; a task that adds one must.
- Only `adapters/src/telemetry/*`, `src/app.rs` (if the sampler wiring needs it), `docs/engineering/telemetry.md`, the
  harness source rule and the acceptance steps change. No `packages/contracts`, no remote-config schema, no file of
  `scripts/agent/reading-modules.json` (rule 14): if a task seems to need one, stop and report.
- No mutation in a gate (ADR 029). No sensor, baseline or test is weakened (rules 3 and 4).
- Gates are the forms run once on 2026-11-28 in the cloud session; a command that does not run as written is fixed in this
  file in the same commit.

## Batch 1 — the resource, the width of the id, the decision and the docs

- [x] T1 — Resource (ATF-01, ATF-02): `SanitizingExporter::set_resource` forwards the resource to the inner exporter keeping
      only `sanitize_resource_key` keys; `init` calls `set_resource(&agent_resource(...))` on the exporter before spawning
      the export task. Unit test: a recording exporter behind the sanitizer receives a resource with the five keys
      (`service.name` = `d2rmm-agent`) when the provider resource also holds `host.name` and `process.pid`, and only the
      five. Gate: `cargo nextest run -p d2rmm-agent-adapters --lib telemetry`
- [x] T2 — Trace id width (ATF-03): unit tests that a trace id `00a1b2c3d4e5f60718293a4b5c6d7e8f` (and one with all but
      the last digit zero) gives a 32-digit `traceparent` through `traceparent_for`, and a 16-byte id with the same value
      in the exported `SpanData`, and the OTLP request through a local server (`adapters/extra-tests/trace_id_width.rs`, a
      new file there because `adapters/tests/` takes no new test file), which also proves ATF-01 and ATF-02 on the wire
      with a polluted resource. No production
      line changes unless a test fails (then stop and report). Gate: `cargo nextest run -p d2rmm-agent-adapters --test trace_id_width --test telemetry --lib telemetry`
- [x] T3 — The decision (ATF-06, ATF-07, ATF-08, ATF-09): in `adapters/src/telemetry/tier.rs`, a pure
      `SpanClass` (`Vision`, `RoomPath`, `Other`), `class_of(name)` over the allow-list of the spec (deny by default) and
      `span_ratio(tier, name, production_ratio) -> f64` (full: 1.0 for every name; production: 0.01 vision, the
      production ratio for the room path, 0.0 otherwise). Unit tests at every boundary: each room-path name, `agent.vision.`
      prefix with and without a suffix, `agent.vision` alone, a name that merely contains `heartbeat`, an empty name, a
      name not starting with `agent.`, ratios 0.0 and 1.0 as the production ratio, no channel and an unknown channel through
      `tier_of`. Gate: `cargo nextest run -p d2rmm-agent-adapters --lib telemetry::tier`
- [x] T4 — Every span name is classified (ATF-07): a harness test reads the `agent.` span names in
      `apps/agent/src-tauri/{core,adapters,src}` and requires each to be in the room-path list, the vision prefix or an
      explicit `other` list kept beside `class_of`; a fixture proves the test fails for an unlisted name. Add to
      `scripts/test/agent-source-rules.test.mjs`. Gate: `node --test scripts/test/agent-source-rules.test.mjs`
- [x] T5 — The sampler (ATF-07, ATF-08, ATF-10, ATF-11): `ChannelSampler` implementing `ShouldSample` in
      `adapters/src/telemetry/mod.rs`, replacing `agent_sampler` in `init`: a span with a local parent follows its
      parent's sampled flag; a root or a remote parent is sampled by `TraceIdRatioBased(span_ratio(...))`, a ratio of 0
      never. `ExportConfig` keeps `ratio` as the production ratio and gains nothing from the environment; `app.rs` passes
      `SAMPLER_RATIO`. Unit tests with fixed trace ids (the golden file of `agent_sampler` is kept and still passes for a
      full-tier room-path name): production vision at 1 % over a table of ids, room path at 10 %, `agent.heartbeat` never,
      full tier always, a sampled and an unsampled local parent. The diagnostics-switch source rule stays green.
      Gate: `cargo nextest run -p d2rmm-agent-adapters --lib telemetry && cargo clippy -p d2rmm-agent-adapters --all-targets -- -D warnings && node --test scripts/test/agent-source-rules.test.mjs scripts/test/telemetry-tier-source.test.mjs`
- [x] T6 — Acceptance steps for `@ATF-04` (ATF-04): the steps of `acceptance.feature` (a staging API, the local backend,
      an OTLP/protobuf or JSON batch with the given trace id posted to the relay with an agent token, the trace read by
      its 32-digit id, lessons: read by id, not by search). Traced scenarios run alone with one worker.
      Gate: `pnpm exec turbo run test:acceptance -- --grep @ATF- --workers=1 --trace off` and `pnpm acceptance:check`
- [x] T7 — Docs (ATF-05, ATF-12): `docs/engineering/telemetry.md`: the "defects seen" note says the service name was missing
      and fixed, and that Tempo's search drops leading zeros while the agent's ids are whole; the TraceQL queries read by
      padded id and select on `resource.service.name = "d2rmm-agent"`; the agent term and the share are recomputed from the
      T12 counts at the production decision (≈ 5,800 bytes per player-hour, share ≈ 1.16 with the API); the proof queries of
      `spec.md` are copied in. Gate: `pnpm exec prettier --check docs/engineering/telemetry.md .specs/features/agent-telemetry-fix && pnpm specs:check`
- [x] T8 — Whole-feature gate (all ATF): the agent crates and the harness. Gate:
      `cargo nextest run -p d2rmm-agent-domain -p d2rmm-agent-core -p d2rmm-agent-adapters --lib && cargo clippy --all-targets -- -D warnings && pnpm test:harness`

## Checklist for the maintainer (settings that must exist)

None. The switch is the build channel already set by the delivery pipeline; no Render, Cloudflare or GitHub setting changes.
