//! Tests of `pi-env http` against local servers: responses and their framing, the request as sent, backpressure,
//! cancellation, error codes, TLS, proxies and the reuse of idle connections.

use super::cancel::Cancel;
use super::connections::Client;
use super::credit::{Credit, WINDOW};
use super::proxy::Proxies;
use super::request::{self, Request};
use crate::errors::Failure;
use crate::frame::{self, EVENT, Frame, REQUEST, RESULT};
use crate::net;
use crate::output::Output;
use rustls::pki_types::{CertificateDer, PrivateKeyDer};
use rustls::{ClientConfig, RootCertStore, ServerConfig, ServerConnection, StreamOwned};
use serde_json::{Value, json};
use std::io::{self, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

const CA: &[u8] = include_bytes!("testdata/ca.der");
const LEAF: &[u8] = include_bytes!("testdata/leaf.der");
const LEAF_KEY: &[u8] = include_bytes!("testdata/leaf.key.der");

/// What a test server answers to one request (its head and body): the bytes to send, and whether to keep the
/// connection open for another request. An empty answer that keeps the connection never answers.
type Respond = dyn Fn(&str, &[u8]) -> (Vec<u8>, bool) + Send + Sync;

/// The requests a test server received: each head with its body.
type Received = Mutex<Vec<(String, Vec<u8>)>>;

/// A local server: its port, the connections it accepted, the requests it received and the bytes it wrote.
struct Server {
    port: u16,
    accepted: Arc<AtomicUsize>,
    requests: Arc<Received>,
    written: Arc<AtomicUsize>,
}

fn server(respond: impl Fn(&str, &[u8]) -> (Vec<u8>, bool) + Send + Sync + 'static) -> Server {
    serve(Arc::new(respond), None)
}

fn tls_server(respond: impl Fn(&str, &[u8]) -> (Vec<u8>, bool) + Send + Sync + 'static) -> Server {
    let config = ServerConfig::builder_with_provider(net::provider())
        .with_safe_default_protocol_versions()
        .unwrap()
        .with_no_client_auth()
        .with_single_cert(
            vec![CertificateDer::from(LEAF.to_vec())],
            PrivateKeyDer::try_from(LEAF_KEY.to_vec()).unwrap(),
        )
        .unwrap();
    serve(Arc::new(respond), Some(Arc::new(config)))
}

fn serve(respond: Arc<Respond>, tls: Option<Arc<ServerConfig>>) -> Server {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let server = Server {
        port: listener.local_addr().unwrap().port(),
        accepted: Arc::default(),
        requests: Arc::default(),
        written: Arc::default(),
    };
    let (accepted, requests, written) = (
        server.accepted.clone(),
        server.requests.clone(),
        server.written.clone(),
    );
    thread::spawn(move || {
        for tcp in listener.incoming() {
            let Ok(tcp) = tcp else { return };
            accepted.fetch_add(1, Ordering::SeqCst);
            let (respond, requests, written) = (respond.clone(), requests.clone(), written.clone());
            let tls = tls.clone();
            thread::spawn(move || {
                let _ = match tls {
                    None => answer(tcp, &*respond, &requests, &written),
                    Some(config) => {
                        let connection = ServerConnection::new(config).unwrap();
                        answer(
                            StreamOwned::new(connection, tcp),
                            &*respond,
                            &requests,
                            &written,
                        )
                    }
                };
            });
        }
    });
    server
}

/// Answer the requests of one connection until `respond` closes it.
fn answer(
    mut stream: impl Read + Write,
    respond: &Respond,
    requests: &Received,
    written: &AtomicUsize,
) -> io::Result<()> {
    loop {
        let mut head = Vec::new();
        while !head.ends_with(b"\r\n\r\n") {
            let mut byte = [0u8];
            if stream.read(&mut byte)? == 0 {
                return Ok(());
            }
            head.push(byte[0]);
        }
        let head = String::from_utf8(head).unwrap();
        let length = head
            .lines()
            .find_map(|line| {
                let (name, value) = line.split_once(':')?;
                name.eq_ignore_ascii_case("content-length")
                    .then(|| value.trim().parse::<usize>().unwrap())
            })
            .unwrap_or(0);
        let mut body = vec![0u8; length];
        stream.read_exact(&mut body)?;
        let (response, keep) = respond(&head, &body);
        requests.lock().unwrap().push((head, body));
        for piece in response.chunks(64 * 1024) {
            stream.write_all(piece)?;
            stream.flush()?;
            written.fetch_add(piece.len(), Ordering::SeqCst);
        }
        if !keep {
            return Ok(());
        }
    }
}

/// A response with `body` and `Content-Length`, keeping the connection.
fn ok(body: &str) -> (Vec<u8>, bool) {
    let response = format!(
        "HTTP/1.1 200 OK\r\nContent-Length: {}\r\n\r\n{body}",
        body.len()
    );
    (response.into_bytes(), true)
}

/// Frames written to a shared buffer.
#[derive(Clone, Default)]
struct Sink(Arc<Mutex<Vec<u8>>>);

impl Write for Sink {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        self.0.lock().unwrap().extend_from_slice(bytes);
        Ok(bytes.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

impl Sink {
    /// The whole frames written so far.
    fn frames(&self) -> Vec<Frame> {
        let bytes = self.0.lock().unwrap().clone();
        let mut input = bytes.as_slice();
        let mut frames = Vec::new();
        while let Ok(Some(frame)) = frame::read_frame(&mut input) {
            frames.push(frame);
        }
        frames
    }
}

/// One request running on a thread of its own, its events going to a sink once `write` started the writer.
struct Running {
    cancel: Arc<Cancel>,
    credit: Arc<Credit>,
    output: Arc<Output>,
    sink: Sink,
    request: JoinHandle<Result<Value, Failure>>,
    writer: Option<JoinHandle<()>>,
}

/// A request whose client reads at once: its body window never closes.
fn start(client: &Arc<Client>, json: Value, payload: &[u8]) -> Running {
    let running = start_windowed(client, json, payload);
    running.credit.grant(u64::MAX);
    running
}

/// A request with the window a client starts with (1 MiB), granted more only by the test.
fn start_windowed(client: &Arc<Client>, json: Value, payload: &[u8]) -> Running {
    let cancel = Arc::new(Cancel::default());
    let credit = Arc::new(Credit::default());
    let output = Arc::new(Output::default());
    let request = {
        let (client, cancel, credit, output, payload) = (
            client.clone(),
            cancel.clone(),
            credit.clone(),
            output.clone(),
            payload.to_vec(),
        );
        thread::spawn(move || {
            let request = Request::from_json(&json)?;
            request::run(1, &request, payload, &client, &output, &cancel, &credit)
        })
    };
    Running {
        cancel,
        credit,
        output,
        sink: Sink::default(),
        request,
        writer: None,
    }
}

impl Running {
    fn write(&mut self) {
        let (output, mut sink) = (self.output.clone(), self.sink.clone());
        self.writer = Some(thread::spawn(move || output.run(&mut sink)));
    }

    /// The result and every event.
    fn finish(mut self) -> (Result<Value, Failure>, Vec<Frame>) {
        if self.writer.is_none() {
            self.write();
        }
        let result = self.request.join().unwrap();
        self.output.close();
        self.writer.take().unwrap().join().unwrap();
        (result, self.sink.frames())
    }
}

fn exchange(client: &Arc<Client>, json: Value) -> (Result<Value, Failure>, Vec<Frame>) {
    start(client, json, b"").finish()
}

fn plain() -> Arc<Client> {
    Arc::new(Client::new(Proxies::default()))
}

/// A client that trusts the test CA.
fn trusting(proxies: Proxies) -> Arc<Client> {
    let mut roots = RootCertStore::empty();
    roots.add(CertificateDer::from(CA.to_vec())).unwrap();
    let config = ClientConfig::builder_with_provider(net::provider())
        .with_safe_default_protocol_versions()
        .unwrap()
        .with_root_certificates(roots)
        .with_no_client_auth();
    Arc::new(Client::with_tls(proxies, config))
}

fn get(url: String) -> Value {
    json!({ "method": "GET", "url": url, "headers": [] })
}

/// The head event's status and headers, and the body events' bytes.
fn response(frames: &[Frame]) -> (u64, Vec<(String, String)>, Vec<u8>) {
    let head = frames
        .iter()
        .find(|frame| frame.kind == EVENT && frame.json["kind"] == "head")
        .expect("a head event");
    let headers = head.json["headers"]
        .as_array()
        .unwrap()
        .iter()
        .map(|pair| {
            (
                pair[0].as_str().unwrap().into(),
                pair[1].as_str().unwrap().into(),
            )
        })
        .collect();
    let body = frames
        .iter()
        .filter(|frame| frame.kind == EVENT && frame.json["kind"] == "body")
        .flat_map(|frame| frame.payload.clone())
        .collect();
    (head.json["status"].as_u64().unwrap(), headers, body)
}

fn code(result: Result<Value, Failure>) -> String {
    result.expect_err("a failure").code
}

#[test]
fn answers_by_length_chunked_and_until_close() {
    let server = server(|head, _| {
        match head.split(' ').nth(1).unwrap() {
        "/length" => ok("by length"),
        "/chunked" => (
            b"HTTP/1.1 201 Created\r\nTransfer-Encoding: chunked\r\n\r\n3\r\nabc\r\n4;x=y\r\ndefg\r\n0\r\n\r\n".to_vec(),
            true,
        ),
        _ => (b"HTTP/1.1 200 OK\r\n\r\nuntil close".to_vec(), false),
    }
    });
    let client = plain();
    for (path, status, body) in [
        ("length", 200, "by length"),
        ("chunked", 201, "abcdefg"),
        ("close", 200, "until close"),
    ] {
        let (result, frames) = exchange(
            &client,
            get(format!("http://127.0.0.1:{}/{path}", server.port)),
        );
        assert_eq!(result.unwrap(), json!({}));
        let (got_status, _, got_body) = response(&frames);
        assert_eq!(
            (got_status, got_body.as_slice()),
            (status, body.as_bytes()),
            "{path}"
        );
    }
}

#[test]
fn sends_the_request_as_given_and_keeps_response_headers_apart() {
    let server = server(|_, _| {
        let response = "HTTP/1.1 200 OK\r\nSet-Cookie: a=1\r\nX-Case: One\r\nset-cookie: b=2\r\nContent-Length: 0\r\n\r\n";
        (response.as_bytes().to_vec(), true)
    });
    let request = json!({
        "method": "POST",
        "url": format!("http://127.0.0.1:{}/mcp?session=1#fragment", server.port),
        "headers": [["Content-Type", "application/json"], ["X-Twice", "1"], ["x-twice", "2"]],
    });
    let (result, frames) = start(&plain(), request, b"{\"jsonrpc\":\"2.0\"}").finish();
    assert_eq!(result.unwrap(), json!({}));
    let (head, body) = server.requests.lock().unwrap()[0].clone();
    assert_eq!(
        head,
        format!(
            "POST /mcp?session=1 HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nContent-Type: application/json\r\nX-Twice: 1\r\nx-twice: 2\r\nContent-Length: 17\r\n\r\n",
            server.port
        )
    );
    assert_eq!(body, b"{\"jsonrpc\":\"2.0\"}");
    let (_, headers, _) = response(&frames);
    let pairs: Vec<(&str, &str)> = headers
        .iter()
        .map(|(name, value)| (name.as_str(), value.as_str()))
        .collect();
    assert_eq!(
        pairs,
        [
            ("Set-Cookie", "a=1"),
            ("X-Case", "One"),
            ("set-cookie", "b=2"),
            ("Content-Length", "0")
        ]
    );
    // A GET without a body gets no Content-Length; a wrong one is refused before anything is sent.
    let (result, _) = exchange(&plain(), get(format!("http://127.0.0.1:{}/", server.port)));
    assert!(result.is_ok());
    assert!(
        !server.requests.lock().unwrap()[1]
            .0
            .contains("Content-Length")
    );
    let wrong = json!({
        "method": "POST",
        "url": format!("http://127.0.0.1:{}/", server.port),
        "headers": [["Content-Length", "3"]],
    });
    assert_eq!(code(start(&plain(), wrong, b"ab").finish().0), "EINVAL");
    for invalid in [
        json!({ "method": "GET", "url": "http://x/", "headers": [["Bad Name", "v"]] }),
        json!({ "method": "GET", "url": "http://x/", "headers": [["X", "a\r\nb"]] }),
        json!({ "method": "GET", "url": "http://x/", "headers": [["Transfer-Encoding", "chunked"]] }),
        json!({ "method": "G T", "url": "http://x/" }),
        json!({ "method": "GET", "url": "http://x/", "timeoutMs": -1 }),
    ] {
        assert_eq!(
            Request::from_json(&invalid).err().unwrap().code,
            "EINVAL",
            "{invalid}"
        );
    }
}

#[test]
fn body_events_wait_for_the_reader() {
    const SIZE: usize = 32 * 1024 * 1024;
    let server = server(|_, _| {
        let mut response =
            format!("HTTP/1.1 200 OK\r\nContent-Length: {SIZE}\r\n\r\n").into_bytes();
        response.resize(response.len() + SIZE, b'x');
        (response, true)
    });
    let mut running = start(
        &plain(),
        get(format!("http://127.0.0.1:{}/", server.port)),
        b"",
    );
    thread::sleep(Duration::from_millis(500));
    // 4 MiB unsent, a chunk in hand and the sockets' buffers: far from all of it.
    let written = server.written.load(Ordering::SeqCst);
    assert!(written < SIZE / 2, "the server wrote {written} bytes");
    running.write();
    let (result, frames) = running.finish();
    assert!(result.is_ok());
    assert_eq!(response(&frames).2.len(), SIZE);
}

#[test]
fn body_events_stay_within_the_granted_window() {
    const SIZE: usize = 4 * 1024 * 1024;
    let server = server(|_, _| {
        let mut response =
            format!("HTTP/1.1 200 OK\r\nContent-Length: {SIZE}\r\n\r\n").into_bytes();
        response.resize(response.len() + SIZE, b'x');
        (response, true)
    });
    let mut running = start_windowed(
        &plain(),
        get(format!("http://127.0.0.1:{}/", server.port)),
        b"",
    );
    running.write();
    let delivered = |running: &Running| -> usize {
        running
            .sink
            .frames()
            .iter()
            .filter(|frame| frame.json["kind"] == "body")
            .map(|frame| frame.payload.len())
            .sum()
    };
    let settle = |running: &Running, expected: usize| {
        let deadline = Instant::now() + Duration::from_secs(5);
        while delivered(running) < expected && Instant::now() < deadline {
            thread::sleep(Duration::from_millis(10));
        }
        // Nothing beyond the window follows.
        thread::sleep(Duration::from_millis(200));
        assert_eq!(delivered(running), expected);
    };
    settle(&running, WINDOW as usize);
    running.credit.grant(WINDOW * 2);
    settle(&running, 3 * WINDOW as usize);
    running.credit.grant(WINDOW);
    let (result, frames) = running.finish();
    assert!(result.is_ok());
    assert_eq!(response(&frames).2.len(), SIZE);
}

#[test]
fn cancel_aborts_before_and_after_the_head() {
    let server = server(|head, _| match head.split(' ').nth(1).unwrap() {
        "/silent" => (Vec::new(), true),
        // Framed by the end of the connection, which a cancel's shutdown looks like.
        "/close" => (b"HTTP/1.1 200 OK\r\n\r\nabc".to_vec(), true),
        _ => (
            b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n3\r\nabc\r\n".to_vec(),
            true,
        ),
    });
    let client = plain();
    for path in ["silent", "streaming", "close"] {
        let mut running = start(
            &client,
            get(format!("http://127.0.0.1:{}/{path}", server.port)),
            b"",
        );
        running.write();
        thread::sleep(Duration::from_millis(300));
        let cancelled = Instant::now();
        running.cancel.cancel();
        let (result, frames) = running.finish();
        assert!(cancelled.elapsed() < Duration::from_secs(1), "{path}");
        assert_eq!(code(result), "aborted", "{path}");
        let heads = frames
            .iter()
            .filter(|frame| frame.json["kind"] == "head")
            .count();
        assert_eq!(heads, usize::from(path != "silent"), "{path}");
    }
    // A cancel that arrives before the request runs.
    let running = start(
        &client,
        get(format!("http://127.0.0.1:{}/silent", server.port)),
        b"",
    );
    running.cancel.cancel();
    assert_eq!(code(running.finish().0), "aborted");
    // A connection a cancel closed is not kept: the next request connects anew.
    let accepted = server.accepted.load(Ordering::SeqCst);
    let mut running = start(
        &client,
        get(format!("http://127.0.0.1:{}/streaming", server.port)),
        b"",
    );
    running.write();
    let deadline = Instant::now() + Duration::from_secs(5);
    while server.accepted.load(Ordering::SeqCst) == accepted && Instant::now() < deadline {
        thread::sleep(Duration::from_millis(10));
    }
    assert!(server.accepted.load(Ordering::SeqCst) > accepted);
    running.cancel.cancel();
    assert_eq!(code(running.finish().0), "aborted");
}

#[test]
fn reports_node_error_codes() {
    let client = plain();
    assert_eq!(
        code(exchange(&client, get("http://pi-env-test.invalid/".into())).0),
        "ENOTFOUND"
    );
    let refused = TcpListener::bind("127.0.0.1:0")
        .unwrap()
        .local_addr()
        .unwrap()
        .port();
    assert_eq!(
        code(exchange(&client, get(format!("http://127.0.0.1:{refused}/"))).0),
        "ECONNREFUSED"
    );
    let silent = server(|_, _| (Vec::new(), true));
    let request = json!({
        "method": "GET",
        "url": format!("http://127.0.0.1:{}/", silent.port),
        "headers": [],
        "timeoutMs": 300,
    });
    let started = Instant::now();
    assert_eq!(code(exchange(&client, request).0), "ETIMEDOUT");
    assert!(started.elapsed() < Duration::from_secs(2));
    let garbage = server(|_, _| (b"SSH-2.0-OpenSSH\r\n\r\n".to_vec(), false));
    assert_eq!(
        code(exchange(&client, get(format!("http://127.0.0.1:{}/", garbage.port))).0),
        "EPROTO"
    );
    let hangup = server(|_, _| (Vec::new(), false));
    assert_eq!(
        code(exchange(&client, get(format!("http://127.0.0.1:{}/", hangup.port))).0),
        "ECONNRESET"
    );
}

#[test]
fn tls_trusts_the_store_and_checks_names() {
    let server = tls_server(|_, _| ok("secret"));
    let (result, frames) = exchange(
        &trusting(Proxies::default()),
        get(format!("https://localhost:{}/", server.port)),
    );
    assert!(result.is_ok());
    assert_eq!(response(&frames).2, b"secret");
    // The system's store does not know the test CA.
    let unknown = exchange(&plain(), get(format!("https://localhost:{}/", server.port)));
    assert_eq!(code(unknown.0), "UNABLE_TO_VERIFY_LEAF_SIGNATURE");
    // The certificate names `localhost` only.
    let name = exchange(
        &trusting(Proxies::default()),
        get(format!("https://127.0.0.1:{}/", server.port)),
    );
    assert_eq!(code(name.0), "ERR_TLS_CERT_ALTNAME_INVALID");
}

/// A proxy that records each request head; `CONNECT` opens a tunnel to the port it names on 127.0.0.1, whatever the
/// host, and anything else gets `answer`.
fn proxy(answer: &'static str) -> (u16, Arc<Mutex<Vec<String>>>) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    let heads = Arc::new(Mutex::new(Vec::new()));
    let recorded = heads.clone();
    thread::spawn(move || {
        for client in listener.incoming() {
            let mut client = client.unwrap();
            let mut head = Vec::new();
            while !head.ends_with(b"\r\n\r\n") {
                let mut byte = [0u8];
                if client.read(&mut byte).unwrap() == 0 {
                    break;
                }
                head.push(byte[0]);
            }
            let head = String::from_utf8(head).unwrap();
            recorded.lock().unwrap().push(head.clone());
            let Some(target) = head
                .strip_prefix("CONNECT ")
                .and_then(|rest| rest.split(' ').next())
            else {
                client.write_all(answer.as_bytes()).unwrap();
                continue;
            };
            let port = target.rsplit_once(':').unwrap().1;
            let server = TcpStream::connect(format!("127.0.0.1:{port}")).unwrap();
            client
                .write_all(b"HTTP/1.1 200 Connection established\r\n\r\n")
                .unwrap();
            let (mut up, mut down) = (client.try_clone().unwrap(), server.try_clone().unwrap());
            thread::spawn(move || io::copy(&mut up, &mut down));
            let (mut from, mut to) = (server, client);
            thread::spawn(move || io::copy(&mut from, &mut to));
        }
    });
    (port, heads)
}

fn proxies(pairs: Vec<(&'static str, String)>) -> Proxies {
    Proxies::from_env(move |name| {
        pairs
            .iter()
            .find(|(key, _)| *key == name)
            .map(|(_, value)| value.clone())
    })
}

#[test]
fn proxies_tunnel_https_and_forward_http() {
    let server = tls_server(|_, _| ok("through the tunnel"));
    let (port, heads) = proxy("HTTP/1.1 200 OK\r\nContent-Length: 9\r\n\r\nforwarded");
    let client = trusting(proxies(vec![
        ("HTTPS_PROXY", format!("http://user:pw@127.0.0.1:{port}")),
        ("http_proxy", format!("127.0.0.1:{port}")),
    ]));
    let (result, frames) = exchange(&client, get(format!("https://mcp.test:{}/x", server.port)));
    assert!(result.is_ok(), "{result:?}");
    assert_eq!(response(&frames).2, b"through the tunnel");
    let (result, frames) = exchange(
        &client,
        get("http://unresolvable.invalid:8080/path?q".into()),
    );
    assert!(result.is_ok(), "{result:?}");
    assert_eq!(response(&frames).2, b"forwarded");
    let heads = heads.lock().unwrap().clone();
    assert_eq!(
        heads[0],
        format!(
            "CONNECT mcp.test:{0} HTTP/1.1\r\nHost: mcp.test:{0}\r\nProxy-Authorization: Basic dXNlcjpwdw==\r\n\r\n",
            server.port
        )
    );
    assert_eq!(
        heads[1],
        "GET http://unresolvable.invalid:8080/path?q HTTP/1.1\r\nHost: unresolvable.invalid:8080\r\n\r\n"
    );
}

#[test]
fn loopback_and_no_proxy_go_direct() {
    let server = server(|head, _| ok(head.split("\r\n").next().unwrap()));
    let (port, heads) = proxy("HTTP/1.1 200 OK\r\nContent-Length: 7\r\n\r\nproxied");
    let client = Arc::new(Client::new(proxies(vec![
        ("HTTP_PROXY", format!("127.0.0.1:{port}")),
        ("no_proxy", "direct.invalid".into()),
    ])));
    // Loopback never goes through the proxy, whatever the variables say: not even its bearer tokens.
    let request = json!({
        "method": "GET",
        "url": format!("http://127.0.0.1:{}/local", server.port),
        "headers": [["Authorization", "Bearer secret"]],
    });
    let (result, frames) = exchange(&client, request);
    assert!(result.is_ok(), "{result:?}");
    assert_eq!(response(&frames).2, b"GET /local HTTP/1.1");
    let (_, frames) = exchange(&client, get("http://elsewhere.invalid/".into()));
    assert_eq!(response(&frames).2, b"proxied");
    // `no_proxy` sends it direct, where the name does not resolve.
    let (result, _) = exchange(&client, get("http://direct.invalid/".into()));
    assert_eq!(code(result), "ENOTFOUND");
    assert_eq!(heads.lock().unwrap().len(), 1);
}

#[test]
fn reuses_idle_connections() {
    let kept = server(|_, _| ok("again"));
    let closing = server(|_, _| {
        (
            b"HTTP/1.1 200 OK\r\nConnection: close\r\nContent-Length: 2\r\n\r\nno".to_vec(),
            false,
        )
    });
    let client = trusting(Proxies::default());
    for _ in 0..3 {
        assert!(
            exchange(&client, get(format!("http://127.0.0.1:{}/", kept.port)))
                .0
                .is_ok()
        );
        assert!(
            exchange(&client, get(format!("http://127.0.0.1:{}/", closing.port)))
                .0
                .is_ok()
        );
    }
    assert_eq!(kept.accepted.load(Ordering::SeqCst), 1);
    assert_eq!(closing.accepted.load(Ordering::SeqCst), 3);
    // A kept connection the server closed meanwhile is not used.
    let short = server(|_, _| {
        (
            b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nok".to_vec(),
            false,
        )
    });
    for _ in 0..2 {
        assert!(
            exchange(&client, get(format!("http://127.0.0.1:{}/", short.port)))
                .0
                .is_ok()
        );
        thread::sleep(Duration::from_millis(50));
    }
    assert_eq!(short.accepted.load(Ordering::SeqCst), 2);
}

#[test]
fn the_mode_answers_hello_and_refuses_other_operations() {
    let mut input = Vec::new();
    for (id, op) in [(1, "hello"), (2, "exec")] {
        frame::write_frame(
            &mut input,
            &Frame::new(REQUEST, id, json!({ "op": op, "protocol": 1 })),
        )
        .unwrap();
    }
    let sink = Sink::default();
    let writer = sink.clone();
    crate::link::run(
        input.as_slice(),
        move || writer,
        || {},
        |output, input| super::serve_frames(output, input, &plain()),
    )
    .unwrap();
    let frames = sink.frames();
    let hello = frames.iter().find(|frame| frame.id == 1).unwrap();
    assert_eq!(hello.kind, RESULT);
    assert_eq!(hello.json["features"], json!(["http"]));
    assert!(std::path::Path::new(hello.json["exe"].as_str().unwrap()).is_absolute());
    let refused = frames.iter().find(|frame| frame.id == 2).unwrap();
    assert_eq!(refused.json["code"], "EINVAL");
}

#[test]
fn the_timeout_bounds_the_whole_head() {
    // A head that drips in a byte at a time, and interim responses without end: each read is quick, the head never
    // completes.
    let dripping = TcpListener::bind("127.0.0.1:0").unwrap();
    let endless = TcpListener::bind("127.0.0.1:0").unwrap();
    let ports = [
        dripping.local_addr().unwrap().port(),
        endless.local_addr().unwrap().port(),
    ];
    for (listener, piece) in [
        (dripping, &b"H"[..]),
        (endless, &b"HTTP/1.1 100 Continue\r\n\r\n"[..]),
    ] {
        thread::spawn(move || {
            for tcp in listener.incoming() {
                let mut tcp = tcp.unwrap();
                thread::spawn(move || {
                    while tcp.write_all(piece).is_ok() {
                        thread::sleep(Duration::from_millis(50));
                    }
                });
            }
        });
    }
    for port in ports {
        let request = json!({
            "method": "GET",
            "url": format!("http://127.0.0.1:{port}/"),
            "headers": [],
            "timeoutMs": 400,
        });
        let started = Instant::now();
        assert_eq!(code(exchange(&plain(), request).0), "ETIMEDOUT");
        assert!(started.elapsed() < Duration::from_secs(2), "{port}");
    }
    for huge in [1e300, 1e22] {
        // 1e22 ms fits a Duration, and on Windows, whose Instant reaches further, a deadline too: refused only where the
        // deadline is out of range.
        let deadline = Duration::try_from_secs_f64(huge / 1000.0)
            .ok()
            .and_then(|timeout| Instant::now().checked_add(timeout));
        if deadline.is_some() {
            continue;
        }
        let request = json!({ "method": "GET", "url": "http://127.0.0.1:1/", "timeoutMs": huge });
        assert_eq!(code(exchange(&plain(), request).0), "EINVAL", "{huge}");
    }
}

#[test]
fn a_stopped_connect_tries_no_further_address() {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    listener.set_nonblocking(true).unwrap();
    let address = listener.local_addr().unwrap();
    let cancel = Cancel::default();
    cancel.cancel();
    let deadline = Instant::now() + Duration::from_secs(5);
    let result = super::connections::connect_until(&[address, address], deadline, &cancel);
    assert_eq!(result.unwrap_err().code, "aborted");
    assert_eq!(
        listener.accept().unwrap_err().kind(),
        io::ErrorKind::WouldBlock
    );
    // Past the deadline, no address is tried either.
    let past = Instant::now();
    let result = super::connections::connect_until(&[address], past, &Cancel::default());
    assert_eq!(result.unwrap_err().code, "ETIMEDOUT");
    assert_eq!(
        listener.accept().unwrap_err().kind(),
        io::ErrorKind::WouldBlock
    );
}

#[test]
fn a_watchdog_ends_with_its_request() {
    use super::cancel::Watchdog;
    // Dropped before the deadline: its thread is gone when the drop returns, and nothing expires later.
    let cancel = Arc::new(Cancel::default());
    let watchdog = Watchdog::start(&cancel, Instant::now() + Duration::from_millis(50)).unwrap();
    drop(watchdog);
    assert_eq!(Arc::strong_count(&cancel), 1);
    thread::sleep(Duration::from_millis(100));
    assert!(cancel.stopped().is_none());
    // Past the deadline: the expiry is visible once the drop returned.
    let cancel = Arc::new(Cancel::default());
    let watchdog = Watchdog::start(&cancel, Instant::now()).unwrap();
    thread::sleep(Duration::from_millis(20));
    drop(watchdog);
    assert_eq!(Arc::strong_count(&cancel), 1);
    assert_eq!(cancel.stopped().unwrap().code, "ETIMEDOUT");
}

#[test]
fn idle_connections_close_after_their_time_without_new_requests() {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    let server = thread::spawn(move || {
        let (mut tcp, _) = listener.accept().unwrap();
        let mut head = Vec::new();
        while !head.ends_with(b"\r\n\r\n") {
            let mut byte = [0u8];
            tcp.read_exact(&mut byte).unwrap();
            head.push(byte[0]);
        }
        tcp.write_all(b"HTTP/1.1 200 OK\r\nKeep-Alive: timeout=2\r\nContent-Length: 2\r\n\r\nok")
            .unwrap();
        // Kept for a second (the server's timeout less one); the sweep closes it, no request needed.
        tcp.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
        let mut byte = [0u8];
        let started = Instant::now();
        (tcp.read(&mut byte).unwrap(), started.elapsed())
    });
    let client = plain();
    assert!(
        exchange(&client, get(format!("http://127.0.0.1:{port}/")))
            .0
            .is_ok()
    );
    client.sweep();
    thread::sleep(Duration::from_millis(1200));
    client.sweep();
    let (read, waited) = server.join().unwrap();
    assert_eq!(read, 0);
    assert!(waited < Duration::from_secs(3), "{waited:?}");
}
