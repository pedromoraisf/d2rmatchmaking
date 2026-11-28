//! ATF-03: the agent keeps all 32 hex digits of a trace id, leading zeros included, in the `traceparent` it sends and in
//! the OTLP request it exports. Tempo's search prints some ids shorter (it drops leading zeros); the agent does not.

use std::sync::{Arc, Mutex};

use axum::{Router, body::Bytes, routing::post};
use d2rmm_agent_adapters::telemetry::export::{DropOldestProcessor, SpanQueue};
use d2rmm_agent_adapters::telemetry::queue::{BoundedQueue, SPAN_QUEUE_CAPACITY};
use d2rmm_agent_adapters::telemetry::sanitize::SanitizingExporter;
use d2rmm_agent_adapters::telemetry::{TelemetryTier, agent_resource, traceparent_for};
use opentelemetry::KeyValue;
use opentelemetry::trace::{SpanId, TraceId, TracerProvider as _};
use opentelemetry_otlp::WithExportConfig;
use opentelemetry_sdk::Resource;
use opentelemetry_sdk::propagation::TraceContextPropagator;
use opentelemetry_sdk::trace::{IdGenerator, SdkTracerProvider, SpanExporter};
use tracing_subscriber::layer::SubscriberExt;

/// Trace ids that start with one zero digit, with several, and with fifteen bytes of zeros.
const IDS: [&str; 3] = [
    "00a1b2c3d4e5f60718293a4b5c6d7e8f",
    "00000a1b2c3d4e5f60718293a4b5c6d7",
    "00000000000000000000000000000001",
];

/// Hands out one fixed trace id.
#[derive(Debug)]
struct FixedIds(TraceId);

impl IdGenerator for FixedIds {
    fn new_trace_id(&self) -> TraceId {
        self.0
    }

    fn new_span_id(&self) -> SpanId {
        SpanId::from_bytes([0, 0, 0, 0, 0, 0, 0, 7])
    }
}

fn hex_bytes(hex: &str) -> Vec<u8> {
    (0..hex.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&hex[i..i + 2], 16).expect("hex"))
        .collect()
}

fn provider_with(id: &str, queue: &SpanQueue) -> SdkTracerProvider {
    SdkTracerProvider::builder()
        .with_id_generator(FixedIds(TraceId::from_hex(id).expect("a trace id")))
        .with_span_processor(DropOldestProcessor::new(
            Arc::clone(queue),
            Default::default(),
        ))
        .build()
}

#[test]
fn the_traceparent_keeps_every_digit_of_the_trace_id() {
    opentelemetry::global::set_text_map_propagator(TraceContextPropagator::new());
    for id in IDS {
        let queue: SpanQueue = Arc::new(Mutex::new(BoundedQueue::new(SPAN_QUEUE_CAPACITY)));
        let provider = provider_with(id, &queue);
        let subscriber = tracing_subscriber::registry()
            .with(tracing_opentelemetry::layer().with_tracer(provider.tracer("test")));
        tracing::subscriber::with_default(subscriber, || {
            let span = tracing::info_span!("agent.heartbeat");
            let traceparent = traceparent_for(&span).expect("a traceparent");
            let parts: Vec<&str> = traceparent.split('-').collect();
            assert_eq!(parts[1], id, "{traceparent}");
            assert_eq!(parts[1].len(), 32);
        });
    }
}

/// Exports `batch` through the sanitizing exporter and the real OTLP exporter to a local server, with `resource` given to the
/// exporter, and returns the bytes of the request the server received.
async fn exported_body(
    batch: Vec<opentelemetry_sdk::trace::SpanData>,
    resource: &Resource,
) -> Vec<u8> {
    let received: Arc<Mutex<Vec<u8>>> = Arc::default();
    let sink = Arc::clone(&received);
    let app = Router::new().route(
        "/v1/traces",
        post(move |body: Bytes| async move {
            *sink.lock().expect("the sink") = body.to_vec();
        }),
    );
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .expect("a port");
    let address = listener.local_addr().expect("an address");
    tokio::spawn(async move { axum::serve(listener, app).await });

    let otlp = opentelemetry_otlp::SpanExporter::builder()
        .with_http()
        .with_endpoint(format!("http://{address}/v1/traces"))
        .build()
        .expect("an exporter");
    let mut exporter = SanitizingExporter::new(otlp, TelemetryTier::Full);
    exporter.set_resource(resource);
    exporter
        .export(batch)
        .await
        .expect("the export reaches the server");
    let body = received.lock().expect("the sink").clone();
    body
}

fn one_span(id: &str) -> Vec<opentelemetry_sdk::trace::SpanData> {
    let queue: SpanQueue = Arc::new(Mutex::new(BoundedQueue::new(SPAN_QUEUE_CAPACITY)));
    let provider = provider_with(id, &queue);
    let tracer = provider.tracer("test");
    opentelemetry::trace::Tracer::start(&tracer, "agent.heartbeat");
    let batch = queue.lock().expect("the queue").drain(8);
    assert_eq!(batch.len(), 1, "one ended span");
    batch
}

fn contains(body: &[u8], needle: &[u8]) -> bool {
    body.windows(needle.len()).any(|window| window == needle)
}

#[tokio::test]
async fn the_exported_request_carries_sixteen_bytes_of_the_trace_id() {
    for id in IDS {
        let batch = one_span(id);
        assert_eq!(batch[0].span_context.trace_id().to_string(), id);
        let resource = agent_resource("1.2.3", "staging", TelemetryTier::Full);
        let body = exported_body(batch, &resource).await;
        assert!(
            contains(&body, &hex_bytes(id)),
            "the request holds the 16 bytes of {id}"
        );
        // Service name on the wire (ATF-01).
        assert!(
            contains(&body, b"d2rmm-agent"),
            "the request names its service"
        );
    }
}

/// ATF-02 on the wire: a resource that also holds a host name, a process id and an executable path sends none of them, neither
/// key nor value, while the five allowed keys and the service name still go.
#[tokio::test]
async fn a_polluted_resource_sends_only_the_five_allowed_keys_on_the_wire() {
    let polluted = Resource::builder_empty()
        .with_attributes([
            KeyValue::new("service.name", "d2rmm-agent"),
            KeyValue::new("service.version", "1.2.3"),
            KeyValue::new("deployment.environment", "staging"),
            KeyValue::new("d2r.agent.version", "1.2.3"),
            KeyValue::new("d2r.telemetry.tier", "full"),
            KeyValue::new("host.name", "DESKTOP-PLAYER"),
            KeyValue::new("process.pid", 424_242_i64),
            KeyValue::new("process.executable.path", "C:\\Users\\player\\agent.exe"),
        ])
        .build();
    let body = exported_body(one_span(IDS[0]), &polluted).await;
    for absent in [
        "host.name",
        "DESKTOP-PLAYER",
        "process.pid",
        "process.executable.path",
        "player",
        "agent.exe",
    ] {
        assert!(
            !contains(&body, absent.as_bytes()),
            "{absent} must not reach the wire"
        );
    }
    for present in [
        "d2rmm-agent",
        "service.name",
        "service.version",
        "deployment.environment",
        "d2r.agent.version",
        "d2r.telemetry.tier",
    ] {
        assert!(
            contains(&body, present.as_bytes()),
            "{present} must reach the wire"
        );
    }
}
