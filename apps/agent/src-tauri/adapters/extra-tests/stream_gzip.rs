//! stream-budget SBG-04: the agent asks for a gzip stream and reads it event by event. The API compresses each write on its own
//! connection with a sync flush, so the client has an event as soon as its bytes arrive: this test holds the second event back
//! until the stream has yielded the first, which fails if the client waited for the end of the body. The tests live in this
//! extra target for the reason `stream_limits.rs` gives.

use std::io::Write;

use d2rmm_agent_adapters::config::{AllowLoopbackHttp, ApiBase};
use d2rmm_agent_adapters::http::api_client::ApiClient;
use d2rmm_agent_adapters::http::gateway::HttpGateway;
use d2rmm_agent_core::ports::{ApiGateway, StreamItem};
use d2rmm_agent_core::secret::Secret;
use flate2::Compression;
use flate2::write::GzEncoder;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::sync::oneshot;

const TOKEN: &str = "d2rmm_a_0123456789abcdefghijklmnopqrstuvwxyzABCDE";
const VERSION: &str = "0.0.1";
const ROOM: &str = "7d9f2c1e-0000-4000-8000-000000000001";

fn frame(id: u32, name: &str) -> String {
    format!(
        "id: {id}\nevent: room.assigned\ndata: {{\"roomId\":\"{ROOM}\",\"run\":1,\"expectedGameName\":\"{name}\",\"members\":[]}}\n\n"
    )
}

/// One HTTP chunk holding `bytes`.
fn chunk(bytes: &[u8]) -> Vec<u8> {
    let mut out = format!("{:x}\r\n", bytes.len()).into_bytes();
    out.extend_from_slice(bytes);
    out.extend_from_slice(b"\r\n");
    out
}

#[tokio::test]
async fn a_gzip_stream_with_a_sync_flush_is_read_event_by_event() {
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("a port");
    let address = listener.local_addr().expect("an address");
    let (first_read, release_second) = oneshot::channel::<()>();
    let (asked_gzip, was_gzip) = oneshot::channel::<bool>();

    tokio::spawn(async move {
        let (mut socket, _) = listener.accept().await.expect("accept");
        let mut request = [0_u8; 4096];
        let length = socket.read(&mut request).await.expect("the request");
        let head = String::from_utf8_lossy(&request[..length]).to_lowercase();
        asked_gzip
            .send(head.contains("accept-encoding") && head.contains("gzip"))
            .expect("report the header");
        socket
            .write_all(
                b"HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nContent-Encoding: gzip\r\nTransfer-Encoding: chunked\r\n\r\n",
            )
            .await
            .expect("the head");

        let mut encoder = GzEncoder::new(Vec::new(), Compression::new(6));
        encoder
            .write_all(frame(1, "mmbaalh-11").as_bytes())
            .expect("compress");
        encoder.flush().expect("a sync flush");
        let first = std::mem::take(encoder.get_mut());
        socket.write_all(&chunk(&first)).await.expect("event one");

        // The second event is not written until the client has read the first: nothing else is on the wire.
        release_second
            .await
            .expect("the client read the first event");
        encoder
            .write_all(frame(2, "mmbaalh-12").as_bytes())
            .expect("compress");
        encoder.flush().expect("a sync flush");
        let second = std::mem::take(encoder.get_mut());
        socket.write_all(&chunk(&second)).await.expect("event two");
        let rest = encoder.finish().expect("finish");
        socket.write_all(&chunk(&rest)).await.expect("the trailer");
        socket.write_all(b"0\r\n\r\n").await.expect("the end");
    });

    let base = ApiBase::parse(&format!("http://{address}"), AllowLoopbackHttp::Yes)
        .expect("a loopback base");
    let gateway = HttpGateway::new(ApiClient::new(VERSION, &base, reqwest::Client::new()));
    let mut stream = gateway
        .open_stream(&Secret::new(TOKEN), None)
        .await
        .expect("the stream opens");

    let name = |item: StreamItem| match item {
        StreamItem::RoomAssigned(assignment) => assignment.expected_game_name.as_str().to_owned(),
        _ => panic!("a room assignment was expected"),
    };
    assert_eq!(name(stream.next().await), "mmbaalh-11");
    first_read.send(()).expect("let the second event go");
    assert_eq!(name(stream.next().await), "mmbaalh-12");
    assert!(
        was_gzip.await.expect("the request"),
        "the agent asks for gzip"
    );
}
