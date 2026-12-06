//! Telemetry of the agent (AGS-12, ADR 013, OBS-18 to OBS-19, OBS-32, OBS-43): one `tracing` subscriber with an OpenTelemetry
//! layer that propagates W3C `traceparent`. With an `ExportConfig` the sampled spans also go to the relay, sanitized and
//! queued (`sanitize`, `queue`, `relay_client`); without one no span leaves the process. The release build always has one
//! (ADR 037 lifted AD-098); the tier (`tier`) decides how much detail a span carries.

pub mod export;
pub mod failure_budget;
pub mod ocr_values;
pub mod queue;
pub mod relay_client;
pub mod sanitize;
pub mod switch;
pub mod tier;

use std::collections::HashMap;
use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, Instant};

use opentelemetry::trace::{
    Link, SpanKind, TraceContextExt, TraceId, TraceState, TracerProvider as _,
};
use opentelemetry::{Context, KeyValue, global};
use opentelemetry_otlp::{RetryPolicy, WithExportConfig, WithHttpConfig};
use opentelemetry_sdk::Resource;
use opentelemetry_sdk::error::OTelSdkResult;
use opentelemetry_sdk::propagation::TraceContextPropagator;
use opentelemetry_sdk::trace::{
    ParentBasedSampler, Sampler, SamplingDecision, SamplingResult, SdkTracerProvider, ShouldSample,
    SpanExporter,
};
use tracing::{Level, Span};
use tracing_opentelemetry::OpenTelemetrySpanExt;
use tracing_subscriber::filter::Targets;
use tracing_subscriber::layer::SubscriberExt;
use tracing_subscriber::util::{SubscriberInitExt, TryInitError};

use d2rmm_agent_core::detail;
use export::{DropOldestProcessor, EXPORT_INTERVAL, SpanQueue, export_loop};
use failure_budget::TokenBucket;
use queue::{BoundedQueue, SPAN_QUEUE_CAPACITY};
use relay_client::{HeaderSource, RelayHttpClient};
use sanitize::SanitizingExporter;
pub use switch::{DiagnosticsSwitch, FileDiagnosticsStore};
pub use tier::{SpanClass, TelemetryTier, class_of, class_ratio, ratio_of, span_ratio, tier_of};

const INSTRUMENTATION_SCOPE: &str = "d2rmm-agent";
/// The `service.name` of every agent span.
pub const SERVICE_NAME: &str = "d2rmm-agent";
/// Export errors reach the log at most once in this window (OBS-37).
pub const ERROR_LOG_WINDOW: Duration = Duration::from_secs(60);

/// Which events the subscriber keeps. `Release` keeps `info` and quiets the HTTP crates.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mode {
    Test,
    Debug,
    Release,
}

/// Where the agent exports its spans and how. The composition root builds it for every release build (ADR 037);
/// `None` keeps every span in the process (tests, debug profile).
pub struct ExportConfig {
    /// The relay's traces URL.
    pub endpoint: String,
    /// The bearer token and the agent version, read per request.
    pub headers: Arc<dyn HeaderSource>,
    /// The sampling ratio, from zero to one.
    pub ratio: f64,
    /// The agent version: `service.version` and `d2r.agent.version`.
    pub agent_version: String,
    /// `deployment.environment`.
    pub environment: String,
    /// The detail tier: the `d2r.telemetry.tier` resource attribute and what the sanitizer lets through.
    pub tier: TelemetryTier,
    /// The player's "send diagnostics" switch (OBT-16): while it is off no span is queued or exported. The window flips the
    /// same flag at run time.
    pub switch: DiagnosticsSwitch,
}

/// Owns the tracer provider. `shutdown` flushes what is still queued; the composition root calls it on exit.
#[derive(Debug)]
pub struct TelemetryGuard {
    provider: SdkTracerProvider,
}

impl TelemetryGuard {
    /// Flushes the queued spans and stops the provider.
    pub fn shutdown(&self) -> OTelSdkResult {
        self.provider.shutdown()
    }
}

/// Why telemetry did not start.
#[derive(Debug, thiserror::Error)]
pub enum InitError {
    #[error("the tracing subscriber is already installed")]
    Subscriber(#[from] TryInitError),
    #[error("the relay client cannot be built")]
    Client(#[from] reqwest::Error),
    #[error("the span exporter cannot be built")]
    Exporter(#[from] opentelemetry_otlp::ExporterBuildError),
}

/// Installs the process-wide subscriber and the tracer provider. With an `ExportConfig` the spans also go through the
/// agent's queue and export task to the relay. Fails when a subscriber is already installed; the app calls it once.
pub fn init(mode: Mode, export: Option<ExportConfig>) -> Result<TelemetryGuard, InitError> {
    global::set_text_map_propagator(TraceContextPropagator::new());
    let mut builder = SdkTracerProvider::builder();
    let mut export_task = None;
    if let Some(config) = export {
        let queue: SpanQueue = Arc::new(Mutex::new(BoundedQueue::new(SPAN_QUEUE_CAPACITY)));
        let resource = agent_resource(&config.agent_version, &config.environment, config.tier);
        let exporter = with_resource(span_exporter(&config)?, &resource);
        builder = builder
            .with_resource(resource)
            .with_sampler(ChannelSampler::new(config.tier, config.ratio))
            .with_span_processor(DropOldestProcessor::new(
                Arc::clone(&queue),
                config.switch.clone(),
            ));
        export_task = Some((queue, exporter, config.switch.clone()));
    }
    let provider = builder.build();
    let tracer = provider.tracer(INSTRUMENTATION_SCOPE);
    global::set_tracer_provider(provider.clone());

    tracing_subscriber::registry()
        .with(level_filter(mode))
        .with(tracing_opentelemetry::layer().with_tracer(tracer))
        .try_init()?;
    if let Some((queue, exporter, switch)) = export_task {
        let report = |message: &str| tracing::warn!("{message}");
        export_runtime().spawn(export_loop(
            queue,
            exporter,
            switch,
            EXPORT_INTERVAL,
            report,
        ));
    }
    Ok(TelemetryGuard { provider })
}

/// The OTLP/HTTP exporter to the relay: no redirects, no retries of its own (the relay client and the export loop decide
/// what a refusal means, AD-101), and every span sanitized first (OBS-28).
fn span_exporter(
    config: &ExportConfig,
) -> Result<SanitizingExporter<opentelemetry_otlp::SpanExporter>, InitError> {
    let client = RelayHttpClient::new(Arc::clone(&config.headers))?;
    let exporter = opentelemetry_otlp::SpanExporter::builder()
        .with_http()
        .with_endpoint(config.endpoint.clone())
        .with_http_client(client)
        .with_retry_policy(RetryPolicy::disabled())
        .build()?;
    Ok(SanitizingExporter::new(exporter, config.tier))
}

/// Gives the exporter its resource. The export loop owns the exporter outside the provider's processors, so the provider
/// never hands it one (ATF-01): without this every batch leaves with an empty resource and no `service.name`.
fn with_resource<E: SpanExporter>(mut exporter: E, resource: &Resource) -> E {
    exporter.set_resource(resource);
    exporter
}

/// The runtime of the export task: the caller's when it runs inside one, otherwise a thread of its own, so the app starts
/// telemetry before any runtime exists.
fn export_runtime() -> tokio::runtime::Handle {
    if let Ok(handle) = tokio::runtime::Handle::try_current() {
        return handle;
    }
    let (sender, receiver) = std::sync::mpsc::channel();
    std::thread::Builder::new()
        .name("d2rmm-telemetry-export".to_string())
        .spawn(move || {
            let runtime = tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build()
                .expect("a current-thread runtime for the exporter");
            let _ = sender.send(runtime.handle().clone());
            runtime.block_on(std::future::pending::<()>());
        })
        .expect("the export thread starts");
    receiver
        .recv()
        .expect("the export thread reports its runtime")
}

fn level_filter(mode: Mode) -> Targets {
    match mode {
        Mode::Release => Targets::new()
            .with_default(Level::INFO)
            .with_target("hyper", Level::WARN)
            .with_target("reqwest", Level::WARN),
        Mode::Debug => Targets::new().with_default(Level::DEBUG),
        Mode::Test => Targets::new().with_default(Level::TRACE),
    }
}

/// The resource of every agent span: the service name, the version and the environment, the agent version under its own
/// key (OBS-32) and the telemetry tier (OBT-02). Nothing else; no host or process attribute.
pub fn agent_resource(agent_version: &str, environment: &str, tier: TelemetryTier) -> Resource {
    Resource::builder_empty()
        .with_attributes([
            KeyValue::new("service.name", SERVICE_NAME.to_string()),
            KeyValue::new("service.version", agent_version.to_string()),
            KeyValue::new("deployment.environment", environment.to_string()),
            KeyValue::new("d2r.agent.version", agent_version.to_string()),
            KeyValue::new("d2r.telemetry.tier", tier.name()),
        ])
        .build()
}

/// The agent's sampler (AD-100, AD-102): a local parent is followed, and a root or a remote parent is sampled by the
/// ratio rule of the SDK's `TraceIdRatioBased`, so the same trace id gets the same decision on every sender.
pub fn agent_sampler(ratio: f64) -> ParentBasedSampler {
    ParentBasedSampler::new(Sampler::TraceIdRatioBased(ratio))
        .with_remote_parent_sampled(Sampler::TraceIdRatioBased(ratio))
        .with_remote_parent_not_sampled(Sampler::TraceIdRatioBased(ratio))
}

/// The agent's sampler by span class (ATF-07 to ATF-10): a span with a local parent follows its parent, so a trace is whole;
/// a root, or a span with a remote parent, is sampled by the ratio rule of its name's class in this tier (`span_ratio`):
/// every span in the full tier; in production vision spans at 1 %, room-path spans at the production ratio and no other
/// span. One `agent_sampler` per class, built once, so the shared ratio rule (AD-100) is the one that decides.
///
/// **Failed looks (ARR-05).** In production a sampler cannot see how a look ended when it decides, so while the last look ended
/// as an unknown screen or a refusal (`detail::look_failed`) a vision root is admitted whatever the ratio, up to
/// `FAILURES_PER_MINUTE` a minute (`TokenBucket`); beyond the budget the 1 % rule decides. The failing look itself is the next
/// look's predecessor: a screen the agent cannot read stays unreadable for many looks, and each is exported until the budget ends.
#[derive(Clone)]
pub struct ChannelSampler {
    vision: ParentBasedSampler,
    room_path: ParentBasedSampler,
    other: ParentBasedSampler,
    /// The failing-look budget, shared by every clone: the sampler is cloned into the provider.
    failures: Arc<Mutex<TokenBucket>>,
    /// Whether the last look failed, and the instant: the process's, except in tests.
    failing: fn() -> bool,
    now: fn() -> Instant,
    keeps_failures: bool,
}

impl std::fmt::Debug for ChannelSampler {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter
            .debug_struct("ChannelSampler")
            .field("keeps_failures", &self.keeps_failures)
            .finish_non_exhaustive()
    }
}

impl ChannelSampler {
    /// `production_ratio` is the room-path ratio of the production tier; the full tier ignores it.
    pub fn new(tier: TelemetryTier, production_ratio: f64) -> Self {
        Self::with_signals(tier, production_ratio, detail::look_failed, Instant::now)
    }

    /// `new` with the failure signal and the instant given: the composition reads the process's; a test passes its own.
    pub fn with_signals(
        tier: TelemetryTier,
        production_ratio: f64,
        failing: fn() -> bool,
        now: fn() -> Instant,
    ) -> Self {
        let of = |class| agent_sampler(class_ratio(tier, class, production_ratio));
        Self {
            vision: of(SpanClass::Vision),
            room_path: of(SpanClass::RoomPath),
            other: of(SpanClass::Other),
            failures: Arc::new(Mutex::new(TokenBucket::per_minute())),
            failing,
            now,
            // The full tier exports every span already.
            keeps_failures: tier == TelemetryTier::Production,
        }
    }

    /// Whether a vision root is kept because the last look failed and the minute's budget has a token left.
    fn keeps_failed_look(&self, parent_context: Option<&Context>) -> bool {
        let has_parent =
            parent_context.is_some_and(|context| context.span().span_context().is_valid());
        if !self.keeps_failures || has_parent || !(self.failing)() {
            return false;
        }
        let mut bucket = self.failures.lock().unwrap_or_else(PoisonError::into_inner);
        bucket.take((self.now)())
    }
}

impl ShouldSample for ChannelSampler {
    fn should_sample(
        &self,
        parent_context: Option<&Context>,
        trace_id: TraceId,
        name: &str,
        span_kind: &SpanKind,
        attributes: &[KeyValue],
        links: &[Link],
    ) -> SamplingResult {
        if class_of(name) == SpanClass::Vision && self.keeps_failed_look(parent_context) {
            return SamplingResult {
                decision: SamplingDecision::RecordAndSample,
                attributes: Vec::new(),
                trace_state: TraceState::default(),
            };
        }
        let sampler = match class_of(name) {
            SpanClass::Vision => &self.vision,
            SpanClass::RoomPath => &self.room_path,
            SpanClass::Other => &self.other,
        };
        sampler.should_sample(parent_context, trace_id, name, span_kind, attributes, links)
    }
}

/// Lets one error through per window, so a dead relay costs one log line a minute. Pure: the caller passes the instant.
#[derive(Debug, Clone, Copy)]
pub struct LogGate {
    window: Duration,
    last: Option<Instant>,
}

impl LogGate {
    pub fn new(window: Duration) -> Self {
        Self { window, last: None }
    }

    /// Whether an error at `now` may be logged.
    pub fn allow(&mut self, now: Instant) -> bool {
        let open = self
            .last
            .is_none_or(|last| now.duration_since(last) >= self.window);
        if open {
            self.last = Some(now);
        }
        open
    }
}

/// The W3C `traceparent` of `span`, or `None` when no OpenTelemetry layer is installed.
pub fn traceparent_for(span: &Span) -> Option<String> {
    let context = span.context();
    let mut carrier: HashMap<String, String> = HashMap::new();
    global::get_text_map_propagator(|propagator| propagator.inject_context(&context, &mut carrier));
    carrier.remove("traceparent")
}

#[cfg(test)]
mod tests {
    use std::time::{Duration, Instant};

    use opentelemetry::trace::{SpanKind, TraceId};
    use opentelemetry::{Key, Value};
    use opentelemetry_sdk::trace::{SamplingDecision, ShouldSample};
    use serde_json::Value as Json;

    use super::{
        ChannelSampler, LogGate, TelemetryTier, agent_resource, agent_sampler, sanitize,
        with_resource,
    };

    /// The vector every sender reads (AD-100), inside this crate so mutation runs copy it with the crate.
    const SAMPLER_VECTOR: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/test-vectors/sampler.json");

    #[test]
    fn agent_resource_carries_the_agent_version() {
        let resource = agent_resource("1.2.3", "development", TelemetryTier::Full);

        assert_eq!(
            resource.get(&Key::new("d2r.agent.version")),
            Some(Value::from("1.2.3"))
        );
        assert_eq!(
            resource.get(&Key::new("service.name")),
            Some(Value::from("d2rmm-agent"))
        );
        assert_eq!(
            resource.get(&Key::new("service.version")),
            Some(Value::from("1.2.3"))
        );
        assert_eq!(
            resource.get(&Key::new("deployment.environment")),
            Some(Value::from("development"))
        );
        assert_eq!(
            resource.get(&Key::new("d2r.telemetry.tier")),
            Some(Value::from("full"))
        );
        let production = agent_resource("1.2.3", "production", TelemetryTier::Production);
        assert_eq!(
            production.get(&Key::new("d2r.telemetry.tier")),
            Some(Value::from("production"))
        );
        for (key, _) in resource.iter() {
            assert!(
                sanitize::sanitize_resource_key(key.as_str()),
                "{} is not a resource key the exporter sends",
                key.as_str()
            );
        }
    }

    /// Keeps the resource it is given, as the OTLP exporter does for its requests.
    #[derive(Debug, Default)]
    struct KeepsResource(Option<opentelemetry_sdk::Resource>);

    impl opentelemetry_sdk::trace::SpanExporter for KeepsResource {
        async fn export(
            &self,
            _batch: Vec<opentelemetry_sdk::trace::SpanData>,
        ) -> opentelemetry_sdk::error::OTelSdkResult {
            Ok(())
        }

        fn set_resource(&mut self, resource: &opentelemetry_sdk::Resource) {
            self.0 = Some(resource.clone());
        }
    }

    #[test]
    fn the_exporter_is_given_the_agent_resource_with_its_service_name() {
        let resource = agent_resource("1.2.3", "staging", TelemetryTier::Full);
        let exporter = with_resource(KeepsResource::default(), &resource);
        let given = exporter.0.expect("the exporter was given a resource");
        assert_eq!(
            given.get(&Key::new("service.name")),
            Some(Value::from("d2rmm-agent"))
        );
        assert_eq!(given.len(), 5);
    }

    #[test]
    fn sampler_decisions_match_the_shared_vector() {
        let text = std::fs::read_to_string(SAMPLER_VECTOR).expect("the shared sampler vector");
        let vector: Json = serde_json::from_str(&text).expect("the vector is JSON");
        let cases = vector["cases"].as_array().expect("the vector has cases");
        assert!(!cases.is_empty(), "the vector holds cases");

        for case in cases {
            let trace_id = TraceId::from_hex(case["traceId"].as_str().expect("a trace id"))
                .expect("a hex trace id");
            let ratio: f64 = case["ratio"]
                .as_str()
                .expect("a ratio")
                .parse()
                .expect("a number");
            let decision = agent_sampler(ratio)
                .should_sample(None, trace_id, "agent.check", &SpanKind::Internal, &[], &[])
                .decision;
            let sampled = decision == SamplingDecision::RecordAndSample;
            assert_eq!(
                sampled,
                case["expected"] == "sampled",
                "trace {} at ratio {ratio}",
                case["traceId"]
            );
        }
    }

    #[test]
    fn log_gate_allows_one_error_a_minute() {
        let start = Instant::now();
        let mut gate = LogGate::new(Duration::from_secs(60));

        assert!(gate.allow(start), "the first error is logged");
        assert!(
            !gate.allow(start + Duration::from_secs(59)),
            "an error inside the minute is not"
        );
        assert!(
            gate.allow(start + Duration::from_secs(60)),
            "the next minute logs again"
        );
        assert!(!gate.allow(start + Duration::from_secs(61)));
    }

    /// A trace id the ratio rule drops at 0.5 and at 0.05 (the shared vector), and one it keeps at 0.5 and at 0.05.
    const DROPPED: &str = "4bf92f3577b34da6a3ce929d0e0e4736";
    const KEPT: &str = "00000000000000000000000000000001";

    fn decision(sampler: &ChannelSampler, name: &str, id: &str) -> SamplingDecision {
        sampler
            .should_sample(
                None,
                TraceId::from_hex(id).expect("a trace id"),
                name,
                &SpanKind::Internal,
                &[],
                &[],
            )
            .decision
    }

    #[test]
    fn the_full_tier_samples_every_root_span() {
        let sampler = ChannelSampler::new(TelemetryTier::Full, 0.1);
        for name in [
            "agent.vision.read",
            "agent.run.confirm",
            "agent.heartbeat",
            "agent.new",
        ] {
            assert_eq!(
                decision(&sampler, name, DROPPED),
                SamplingDecision::RecordAndSample,
                "{name}"
            );
        }
    }

    #[test]
    fn production_samples_vision_at_one_percent_and_the_room_path_at_its_ratio() {
        let sampler = ChannelSampler::new(TelemetryTier::Production, 0.5);
        // KEPT has the lowest trace bits: sampled at any ratio above zero. DROPPED is above 1 % and above 50 %.
        assert_eq!(
            decision(&sampler, "agent.vision.read", KEPT),
            SamplingDecision::RecordAndSample
        );
        assert_eq!(
            decision(&sampler, "agent.vision.read", DROPPED),
            SamplingDecision::Drop
        );
        assert_eq!(
            decision(&sampler, "agent.run.confirm", KEPT),
            SamplingDecision::RecordAndSample
        );
        assert_eq!(
            decision(&sampler, "agent.run.confirm", DROPPED),
            SamplingDecision::Drop
        );
        // A trace id at 30 %: kept by the room path at 0.5, dropped by vision at 0.01.
        let thirty = "00000000000000004cccccccccccccc0";
        assert_eq!(
            decision(&sampler, "agent.run.confirm", thirty),
            SamplingDecision::RecordAndSample
        );
        assert_eq!(
            decision(&sampler, "agent.vision.read", thirty),
            SamplingDecision::Drop
        );
    }

    /// The instant of the failing-look tests: a base and a number of seconds the test moves.
    static SECONDS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

    fn clock() -> Instant {
        static BASE: std::sync::OnceLock<Instant> = std::sync::OnceLock::new();
        *BASE.get_or_init(Instant::now)
            + Duration::from_secs(SECONDS.load(std::sync::atomic::Ordering::SeqCst))
    }

    fn failing() -> bool {
        true
    }

    fn fine() -> bool {
        false
    }

    #[test]
    fn production_keeps_six_failing_looks_a_minute_and_samples_the_rest_at_one_percent() {
        let sampler = ChannelSampler::with_signals(TelemetryTier::Production, 0.1, failing, clock);
        let kept = (0..10)
            .filter(|_| {
                decision(&sampler, "agent.vision.read", DROPPED)
                    == SamplingDecision::RecordAndSample
            })
            .count();
        assert_eq!(kept, 6, "the budget of the minute, then the 1 % rule drops");
        SECONDS.store(10, std::sync::atomic::Ordering::SeqCst);
        assert_eq!(
            decision(&sampler, "agent.vision.read", DROPPED),
            SamplingDecision::RecordAndSample,
            "a token came back after ten seconds"
        );
        assert_eq!(
            decision(&sampler, "agent.vision.read", DROPPED),
            SamplingDecision::Drop
        );
    }

    #[test]
    fn a_look_that_did_not_fail_is_sampled_at_one_percent_only() {
        let sampler = ChannelSampler::with_signals(TelemetryTier::Production, 0.1, fine, clock);
        for _ in 0..10 {
            assert_eq!(
                decision(&sampler, "agent.vision.read", DROPPED),
                SamplingDecision::Drop
            );
        }
        assert_eq!(
            decision(&sampler, "agent.vision.read", KEPT),
            SamplingDecision::RecordAndSample
        );
    }

    #[test]
    fn a_failure_keeps_no_span_outside_the_vision_class_and_no_child() {
        use opentelemetry::Context;
        use opentelemetry::trace::{SpanContext, SpanId, TraceContextExt, TraceFlags, TraceState};
        let sampler = ChannelSampler::with_signals(TelemetryTier::Production, 0.0, failing, clock);
        for name in ["agent.heartbeat", "agent.config.fetch", "agent.run.confirm"] {
            assert_eq!(
                decision(&sampler, name, DROPPED),
                SamplingDecision::Drop,
                "{name}"
            );
        }
        let unsampled_parent = Context::new().with_remote_span_context(SpanContext::new(
            TraceId::from_hex(KEPT).expect("a trace id"),
            SpanId::from_bytes([0, 0, 0, 0, 0, 0, 0, 9]),
            TraceFlags::default(),
            false,
            TraceState::default(),
        ));
        let child = sampler
            .should_sample(
                Some(&unsampled_parent),
                TraceId::from_hex(DROPPED).expect("a trace id"),
                "agent.vision.ocr",
                &SpanKind::Internal,
                &[],
                &[],
            )
            .decision;
        assert_eq!(child, SamplingDecision::Drop, "a child follows its parent");
    }

    #[test]
    fn the_full_tier_needs_no_failure_budget() {
        let sampler = ChannelSampler::with_signals(TelemetryTier::Full, 0.1, failing, clock);
        for _ in 0..20 {
            assert_eq!(
                decision(&sampler, "agent.vision.read", DROPPED),
                SamplingDecision::RecordAndSample
            );
        }
    }

    #[test]
    fn production_exports_no_other_span_whatever_the_trace_id() {
        let sampler = ChannelSampler::new(TelemetryTier::Production, 1.0);
        for name in [
            "agent.heartbeat",
            "agent.http.heartbeat",
            "agent.config.fetch",
            "agent.unknown",
            "",
        ] {
            for id in [KEPT, DROPPED] {
                assert_eq!(
                    decision(&sampler, name, id),
                    SamplingDecision::Drop,
                    "{name:?} {id}"
                );
            }
        }
    }

    #[test]
    fn a_span_with_a_local_parent_follows_its_parent() {
        use opentelemetry::Context;
        use opentelemetry::trace::{SpanContext, SpanId, TraceContextExt, TraceFlags, TraceState};
        let parent = |flags| {
            Context::new().with_remote_span_context(SpanContext::new(
                TraceId::from_hex(KEPT).expect("a trace id"),
                SpanId::from_bytes([0, 0, 0, 0, 0, 0, 0, 9]),
                flags,
                false,
                TraceState::default(),
            ))
        };
        let sampler = ChannelSampler::new(TelemetryTier::Production, 1.0);
        let child = |context: &Context, name: &str| {
            sampler
                .should_sample(
                    Some(context),
                    TraceId::from_hex(KEPT).expect("a trace id"),
                    name,
                    &SpanKind::Internal,
                    &[],
                    &[],
                )
                .decision
        };
        // A sampled local parent keeps a child the name's class would drop; an unsampled one drops a vision child.
        assert_eq!(
            child(&parent(TraceFlags::SAMPLED), "agent.heartbeat"),
            SamplingDecision::RecordAndSample
        );
        assert_eq!(
            child(&parent(TraceFlags::default()), "agent.vision.read"),
            SamplingDecision::Drop
        );
        assert_eq!(
            child(&parent(TraceFlags::default()), "agent.run.confirm"),
            SamplingDecision::Drop
        );
    }
}
