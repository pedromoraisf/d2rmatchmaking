# Agent Telemetry Fix Specification

**Approved**: 2026-11-28 - user: "Aprovo tudo" (the phase brief of F3, input 6, option (a); the brief covers every spec of the phase)

## Problem Statement

Two defects and one open decision were carried out of F2 (`docs/engineering/telemetry.md` § Agent and site bound; F3 brief,
exit criterion "Telemetry carry-overs from F2 closed"):

1. **Agent spans arrive without `service.name`.** Measured cause: `init` in `adapters/src/telemetry/mod.rs` gives the
   resource to the tracer provider (`builder.with_resource(agent_resource(...))`), but the provider hands a resource only
   to its span processors and exporters through `set_resource`, and the agent bypasses both: `DropOldestProcessor`
   (`export.rs`) keeps the SDK's no-op `set_resource`, and `SanitizingExporter` (`sanitize.rs`) does not forward it
   either, so the OTLP exporter inside it never receives the resource. Every batch leaves with an empty resource. Tempo then
   reports the root as `<root span not yet received>` (read on staging, 2026-11-28: 40 of 40 `agent.heartbeat` traces).
   `sanitize_resource_key` (the five allowed keys) exists and is tested but nothing calls it.
2. **Trace ids "with fewer than 32 hex digits".** Measured cause: not the agent. The agent never builds a trace id; the
   SDK's random generator makes 16 bytes and the OTLP exporter sends them whole. The short ids are what Tempo's **search**
   prints: it drops leading zeros. On staging 2026-11-28 the search returned 31-digit ids for the API's own traces
   (`f3e728ab2a119cfc269003f18029009`, `lobby.drop-absent-members`, `d2rmm-api`) and for the agent's
   (`8369ac7b8dee3a3dcad34e57aea79a2`); fetching the agent's by the padded id `08369ac7b8dee3a3dcad34e57aea79a2` returned
   the trace. `observability-e2e` T54 found the same ("the search returns trace ids without leading zeros"). The "not yet
   received" label seen with it is defect 1 (no service name on the root), not the id. So the work for this defect is to
   pin that the agent loses nothing, and to correct the note and the proof query so nobody chases it again.
3. **Egress (AD-128).** T12 measured about 9,474 agent spans per player-hour, 43 % of the total, a share of about 1.89 of
   the 5 GiB budget against the 0.10 limit. The maintainer chose option (a) on 2026-11-28 ("Aprovo tudo"): in production the
   agent exports only its room-path spans and samples the per-frame vision spans at 1 %; staging keeps 100 %.

## Goals

- [ ] Every batch the agent exports names its service, version, environment and tier, and nothing else, on every tier.
- [ ] The agent's trace ids reach the backend with all 32 hex digits, leading zeros included, and the notes say where
      the shorter ids come from.
- [ ] Production exports the room path and a 1 % sample of the vision spans; staging and preview export everything.
- [ ] The decision is one pure function with boundary tests; no new runtime setting.

## Out of Scope

| Feature                                                         | Reason                                                                                              |
| --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| The "send diagnostics" choice (ADR 037, OBT-15, OBT-16, OBT-17) | The maintainer left it as is; the switch is still read only by the span processor and export loop   |
| What a span carries (sanitizer allow-list, tiers, redaction)    | ADR 037 stands; only the resource and the choice of which spans leave change                        |
| The API's and the site's sampling and the relay's budgets       | Another share of the egress figure; the API alone is 1.086 (telemetry.md) and is not this feature   |
| Reaching a share of 0.10                                        | The decision is the maintainer's option (a); the new figure is reported, not promised               |
| Packages `contracts` and remote configuration                   | No contract or remote-config change is needed; a need for one stops the work                        |
| The reading modules of `scripts/agent/reading-modules.json`     | The choice is made in the sampler, not at the span's creation, so no reading line changes (rule 14) |
| Tempo's search display                                          | A backend behaviour; this feature documents it                                                      |

---

## Assumptions & Open Questions

| Assumption / decision                                                         | Chosen default                                                                                                                                                                                                                                                                                 | Rationale                                                                                                                                     | Confirmed?                       |
| ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| Where the resource is set                                                     | `SanitizingExporter` forwards `set_resource` to the OTLP exporter, filtered by `sanitize_resource_key`; `init` calls it once before the export task starts                                                                                                                                     | The exporter is the only component that serialises a resource; the filter already exists and is tested                                        | y - measured                     |
| What "room-path spans" are                                                    | An allow-list of span names: `agent.assignment.dropped`, `agent.pairing.claim`, `agent.stream.connect`, `agent.observation.post`, `agent.run.*`, `agent.presence_changed`, `agent.other_game.post`, `agent.http.{assignment,ready_check,my_ready_check,observation,stream,claim,request_code}` | The spans T12 counted as the room path (assignment, ready check, stream, observations, run confirmations); deny by default like the sanitizer | **n - maintainer should see it** |
| Room-path ratio in production                                                 | The production ratio the agent has today (`SAMPLER_RATIO` = 0.1)                                                                                                                                                                                                                               | The brief says "export only the room-path spans", not "export all"; nothing in it raises the ratio                                            | **n - maintainer should see it** |
| Heartbeat, config fetch, update check, chat, exe and test spans in production | Not exported (ratio 0)                                                                                                                                                                                                                                                                         | Not room path; "only" in the decision; they were 5 % of T12's count and carry no confirmation failure                                         | **n - maintainer should see it** |
| Vision spans in production                                                    | `agent.vision.*` at 1 %, by the trace id's ratio rule like today's sampler                                                                                                                                                                                                                     | The decision's number                                                                                                                         | y - brief input 6                |
| How children are sampled                                                      | A span with a local parent follows its parent; a root or a remote parent is decided by its own name's ratio                                                                                                                                                                                    | A trace stays whole; the same shape as `agent_sampler` today                                                                                  | n - assumed                      |
| How the channel switches it                                                   | The existing compile-time channel through `tier_of`: `preview` and `staging` are full, `production`, none and unknown are production                                                                                                                                                           | "No new runtime setting if one can be avoided"; a typo cannot widen what leaves the machine (OBT-01)                                          | y - brief input 6                |
| Defect 2 needs no agent change                                                | Pin it with a test; correct `telemetry.md`; the proof query reads by padded id                                                                                                                                                                                                                 | Measured above; changing the wire format would hide nothing                                                                                   | n - maintainer should see it     |
| Settings on Render, Cloudflare, GitHub                                        | None needed                                                                                                                                                                                                                                                                                    | The channel is baked in at build time                                                                                                         | y - checklist: nothing to tick   |

**Open questions:** none blocking; the four rows marked for the maintainer are defaults that a constant or a name list reverses.

---

## User Stories

### P1: The agent's spans name their service ⭐ MVP

**User Story**: As the maintainer, I want every agent span in Tempo to carry `service.name` so that I can query and read agent traces by service.

**Acceptance Criteria**:

1. ATF-01: WHEN the agent exports a batch THEN the OTLP request's resource SHALL carry `service.name` = `d2rmm-agent`, `service.version`, `deployment.environment`, `d2r.agent.version` and `d2r.telemetry.tier`
2. ATF-02: The exported resource SHALL carry no attribute outside those five, whatever the resource the provider was given held

### P1: The agent's trace ids arrive whole ⭐ MVP

**User Story**: As the maintainer, I want an agent trace id to be the same 32 hex digits everywhere so that I can follow a trace from the agent's `traceparent` to Tempo.

**Acceptance Criteria**:

3. ATF-03: The `traceparent` the agent sends and the trace id of every exported span SHALL have all 32 hex digits, for a trace id that starts with one or more zero digits as for any other
4. ATF-04: WHEN a batch holding a trace whose id starts with a zero digit reaches the relay THEN the backend SHALL return that trace by its 32-digit id (the relay forwards the bytes unchanged)
5. ATF-05: `docs/engineering/telemetry.md` SHALL say that Tempo's search drops leading zeros and that the agent's ids are whole, and its TraceQL queries SHALL read a trace by the padded 32-digit id

### P1: Production exports the room path and a sample of vision ⭐ MVP

**User Story**: As the maintainer, I want production to send far fewer agent spans so that telemetry stays inside the egress budget while a failed confirmation can still be diagnosed.

**Acceptance Criteria**:

6. ATF-06: The decision "is this span exported in this tier, at what ratio" SHALL be one pure function of the tier, the span name and the production ratio, with no clock, I/O or environment read
7. ATF-07: WHILE the tier is production THE agent SHALL sample a root span named `agent.vision.*` at 1 %, a root room-path span at the production ratio, and SHALL export no other span
8. ATF-08: WHILE the tier is full (`preview`, `staging`) THE agent SHALL export every span at ratio 1.0, as today
9. ATF-09: IF the build channel is missing or unknown THEN the tier SHALL be production, and so SHALL be this decision
10. ATF-10: WHEN a span has a local parent THEN the sampler SHALL follow the parent's decision, so a sampled trace is whole and an unsampled one leaves no child
11. ATF-11: The feature SHALL add no environment variable, remote-configuration field or setting, and the "send diagnostics" switch SHALL still be read only by the span processor and the export loop
12. ATF-12: WHEN the feature is done THEN `docs/engineering/telemetry.md` SHALL give the agent's spans per player-hour and the egress share at the production decision, recomputed from the T12 counts

**Independent Test**: build the agent with the `staging` channel and read `agent.heartbeat` traces on staging by TraceQL: `{ resource.service.name = "d2rmm-agent" }` returns them with a root service name; the production build's decision is the unit tests.

---

## Edge Cases

- ATF-01 and ATF-02 hold in every tier: the resource is the same five keys; the tier changes only its `d2r.telemetry.tier` value.
- A batch that is exported before the first `set_resource` cannot exist: `init` sets the resource before it spawns the export task.
- Vision spans that are children of a room-path span (none today) follow their parent (ATF-10); a root `agent.vision.*` span in a trace the API started is not a case, the agent starts its own.
- A new span name added later is not exported in production until it is added to the room-path list (deny by default); a test lists every `agent.` span name in the source and requires each to be classified (T4).
- ATF-04 is the relay's side of defect 2: the API forwards the bytes unchanged (`relay-forwarder.ts`), so the scenario posts an OTLP batch whose trace id is `00…` and reads it back by id. It does not exercise the agent.
- ATF-07's 1 % uses the SDK's `TraceIdRatioBased`, deterministic per trace id, like `agent_sampler`.

Implicit dimensions: observability is the feature; privacy (nothing new leaves, less leaves; the sanitizer is unchanged, ATF-02 narrows the resource); failure states (unknown channel, ATF-09); settings (none, ATF-11). Remaining dimensions N/A.

---

## Requirement Traceability

| Requirement ID | Story                                             | Phase | Status  |
| -------------- | ------------------------------------------------- | ----- | ------- |
| ATF-01         | P1: The agent's spans name their service          | Tasks | Pending |
| ATF-02         | P1: The agent's spans name their service          | Tasks | Pending |
| ATF-03         | P1: The agent's trace ids arrive whole            | Tasks | Pending |
| ATF-04         | P1: The agent's trace ids arrive whole            | Tasks | Pending |
| ATF-05         | P1: The agent's trace ids arrive whole            | Tasks | Pending |
| ATF-06         | P1: Production exports the room path and a sample | Tasks | Pending |
| ATF-07         | P1: Production exports the room path and a sample | Tasks | Pending |
| ATF-08         | P1: Production exports the room path and a sample | Tasks | Pending |
| ATF-09         | P1: Production exports the room path and a sample | Tasks | Pending |
| ATF-10         | P1: Production exports the room path and a sample | Tasks | Pending |
| ATF-11         | P1: Production exports the room path and a sample | Tasks | Pending |
| ATF-12         | P1: Production exports the room path and a sample | Tasks | Pending |

**Coverage:** 12 total, 12 mapped to tasks, 0 unmapped

---

## Sources

- `docs/product/prd.md#NFR-09` - traces, metrics and logs in OpenTelemetry from day 0 → ATF-01 to ATF-05, ATF-12
- ADR 013 - OTLP only, no provider SDK → ATF-01, ATF-04
- ADR 037 - telemetry tiers; the "send diagnostics" choice stays → ATF-08, ATF-09, ATF-11
- AD-100 and AD-102 in `.specs/STATE.md` - the sampler's shape (parent-based, ratio rule) → ATF-07, ATF-10
- AD-128 in `.specs/STATE.md` - the telemetry limit, report-only; `docs/engineering/telemetry.md` § Agent and site bound (T12) - the counts and the two defects → problem statement, ATF-07, ATF-12
- `.specs/phases/F3/brief.md` - exit criterion "Telemetry carry-overs from F2 closed", input 6 answered "Aprovo tudo" = option (a) → ATF-07, ATF-08
- `.specs/phases/F3/decisions.md` - "agent-telemetry-fix" row, answered 2026-11-28 → ATF-07
- `apps/agent/src-tauri/adapters/src/telemetry/{mod,export,sanitize,tier}.rs` - the resource, the processor, the exporter, the tier → ATF-01, ATF-02, ATF-06 to ATF-10
- `apps/agent/src-tauri/src/app.rs` `export_config` and `SAMPLER_RATIO` - where the channel and the ratio meet → ATF-07, ATF-09, ATF-11
- `.specs/features/observability-e2e/tasks.md` T54 - Tempo search drops leading zeros → ATF-03 to ATF-05
- `apps/api/src/platform/http/relay-forwarder.ts` - the forward carries the body unchanged → ATF-04
- AGENTS.md rules 1, 4, 5, 12, 13, 14 - architecture, no sensor relaxed, read-only agent, unit-tested decisions, config from the environment → ATF-06, ATF-11

---

## Decisions

Gray areas took the conservative default (SKILL.md). Marked ★ for the maintainer to see in the phase review.

| #   | Decision                                                                                                                                                       | Reversal                                 |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| D1  | ★ Defect 2 is Tempo's search display, not the agent: no change to ids, only a test, the docs and the proof query                                               | none needed                              |
| D2  | ★ Production exports the room path at the existing 10 % and drops heartbeat, config, update, chat, exe and test spans (reading of "only the room-path spans")  | edit the name list or the ratio constant |
| D3  | ★ The room-path list is an allow-list of names; an unclassified name is not exported in production                                                             | add the name                             |
| D4  | The decision lives in `adapters/src/telemetry/tier.rs` (pure function) and a sampler in `telemetry/mod.rs`; no reading module and no core file changes         | revert the sampler                       |
| D5  | The resource is forwarded by `SanitizingExporter::set_resource` (filtered), not by a processor                                                                 | none                                     |
| D6  | The exit-criterion proof (TraceQL, nightly figure) is run by the orchestrator after the staging deploy; the figure is computed from T12's counts, not promised | none                                     |

## Proofs for the phase review

- **TraceQL on staging, after the deploy of a `staging`-channel agent** (Grafana Explore → `grafanacloud-traces`):
  `{ resource.service.name = "d2rmm-agent" && name = "agent.heartbeat" } | select(resource.service.name, resource.deployment.environment)`
  Expect rows; the result's root service is `d2rmm-agent`, not `<root span not yet received>`. For the id: open one row's
  trace by the **32-digit** id (pad the search result with zeros on the left); the trace must open, and its id must equal
  the `traceparent` the API logged for the same heartbeat.
- **Empty service must be gone**: `{ resource.service.name = "" && name =~ "agent\\..*" } | count()` returns 0 for spans started after the deploy.
- **The nightly egress figure**: the load report's telemetry share plus the agent term recomputed in `telemetry.md` (ATF-12). From T12's counts the agent term falls from about 59,900 to about 5,800 bytes per player-hour (≈ 90 vision spans at 1 % plus ≈ 2 room-path spans at 10 %, 63 bytes each) and the share from about 1.89 to about 1.16, because the API alone is 1.086; the 0.10 limit is not reached by this feature.

## Success Criteria

- [ ] The proof queries above return what they expect on staging.
- [ ] Rust unit tests pin the resource, the trace id width, the span classification and the decision at each boundary.
- [ ] `pnpm specs:check`, `cargo clippy -D warnings` and the harness source rules stay green; no sensor or baseline changes.
