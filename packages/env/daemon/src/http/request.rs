//! One `http` request: its fields, sending it on a kept or new connection before its deadline, and passing the
//! response on as one `head` event and `body` events. Body events go out within the client's window (`credit.rs`) and
//! wait while more than 4 MiB of output is unsent (`output::Gate`), as a full pipe would. Redirects are not followed
//! and nothing is decompressed: the client gets the response as the server sent it, less the transfer framing.

use super::cancel::{Cancel, Watchdog};
use super::connections::{self, Client, IDLE_LIMIT, Route};
use super::credit::Credit;
use crate::errors::Failure;
use crate::frame::{EVENT, Frame};
use crate::http1::{self, Body, Framing, Head};
use crate::net::Origin;
use crate::output::{Gate, Output};
use serde_json::{Value, json};
use std::io::{Read, Write};
use std::sync::Arc;
use std::time::{Duration, Instant};

/// The bound of the connect and the wait for the response head when the request names none.
const DEFAULT_TIMEOUT: Duration = Duration::from_secs(30);
/// The most body bytes one event carries.
const BODY_CHUNK: usize = 256 * 1024;

/// An `http` request as the client sent it, checked.
pub struct Request {
    method: String,
    origin: Origin,
    /// Path and query.
    target: String,
    headers: Vec<(String, String)>,
    timeout: Duration,
}

impl Request {
    /// `{ method, url, headers, timeoutMs? }`, checked so that the head can be written as is: a method and header names
    /// of token characters, values without CR, LF or NUL.
    pub fn from_json(json: &Value) -> Result<Request, Failure> {
        let invalid = |why: &str| Failure::new("EINVAL", why.to_string());
        let method = json["method"]
            .as_str()
            .filter(|method| !method.is_empty() && method.bytes().all(token))
            .ok_or_else(|| invalid("http needs a valid method"))?;
        let (origin, target) = super::url::parse(
            json["url"]
                .as_str()
                .ok_or_else(|| invalid("http needs url"))?,
        )?;
        let mut headers = Vec::new();
        for pair in json["headers"]
            .as_array()
            .map(Vec::as_slice)
            .unwrap_or_default()
        {
            let (Some(name), Some(value)) = (pair[0].as_str(), pair[1].as_str()) else {
                return Err(invalid("headers are [name, value] pairs of strings"));
            };
            if name.is_empty() || !name.bytes().all(token) {
                return Err(invalid(&format!("invalid header name {name:?}")));
            }
            if value.bytes().any(|byte| matches!(byte, b'\r' | b'\n' | 0)) {
                return Err(invalid(&format!("invalid value of header {name}")));
            }
            if name.eq_ignore_ascii_case("transfer-encoding") {
                return Err(invalid("the body comes whole: no Transfer-Encoding"));
            }
            headers.push((name.to_string(), value.to_string()));
        }
        let timeout = match &json["timeoutMs"] {
            Value::Null => DEFAULT_TIMEOUT,
            value => value
                .as_f64()
                .filter(|ms| ms.is_finite() && *ms > 0.0)
                .and_then(|ms| Duration::try_from_secs_f64(ms / 1000.0).ok())
                .ok_or_else(|| invalid("timeoutMs must be a positive number in range"))?,
        };
        Ok(Request {
            method: method.to_string(),
            origin,
            target,
            headers,
            timeout,
        })
    }

    /// The request head for `route` and a body of `length` bytes: the headers as given, `Host` and `Content-Length`
    /// added when absent, the proxy's credentials for a request in absolute form.
    fn head(&self, route: &Route, length: usize) -> Result<String, Failure> {
        let target = match route {
            Route::Forward(_) => format!("{}{}", self.origin.text(), self.target),
            _ => self.target.clone(),
        };
        let mut head = format!("{} {target} HTTP/1.1\r\n", self.method);
        if http1::header(&self.headers, "host").is_none() {
            head.push_str(&format!("Host: {}\r\n", self.origin.authority()));
        }
        for (name, value) in &self.headers {
            head.push_str(&format!("{name}: {value}\r\n"));
        }
        match http1::header(&self.headers, "content-length") {
            Some(given) if given.trim().parse() != Ok(length) => {
                return Err(Failure::new(
                    "EINVAL",
                    format!("Content-Length {given} for a body of {length} bytes"),
                ));
            }
            Some(_) => {}
            // As Node: a body, or a method that expects one, gets its length.
            None if length > 0 || matches!(self.method.as_str(), "POST" | "PUT" | "PATCH") => {
                head.push_str(&format!("Content-Length: {length}\r\n"));
            }
            None => {}
        }
        if let Route::Forward(proxy) = route
            && let Some(authorization) = &proxy.authorization
            && http1::header(&self.headers, "proxy-authorization").is_none()
        {
            head.push_str(&format!("Proxy-Authorization: {authorization}\r\n"));
        }
        head.push_str("\r\n");
        Ok(head)
    }
}

/// Header names and methods: RFC 9110's token characters.
fn token(byte: u8) -> bool {
    byte.is_ascii_alphanumeric() || b"!#$%&'*+-.^_`|~".contains(&byte)
}

/// Send `request` with `body` and pass the response on as events of request `id`, within `credit`; `{}` once the body
/// is complete.
pub fn run(
    id: u32,
    request: &Request,
    body: Vec<u8>,
    client: &Client,
    output: &Arc<Output>,
    cancel: &Arc<Cancel>,
    credit: &Credit,
) -> Result<Value, Failure> {
    let (route, key) = client.route(&request.origin)?;
    let head = request.head(&route, body.len())?;
    let deadline = Instant::now()
        .checked_add(request.timeout)
        .ok_or_else(|| Failure::new("EINVAL", "timeoutMs is out of range"))?;
    // One deadline for everything up to the head; the socket timeouts below only back it up.
    let watchdog = Watchdog::start(cancel, deadline)?;
    let mut connection = client.open(&request.origin, &route, &key, deadline, cancel)?;
    let fail = |error: std::io::Error| connections::failure(&error, cancel);
    connections::limit(connection.get_ref().tcp(), deadline).map_err(fail)?;
    let stream = connection.get_mut();
    stream.write_all(head.as_bytes()).map_err(fail)?;
    stream.write_all(&body).map_err(fail)?;
    stream.flush().map_err(fail)?;
    let response = http1::read_head(&mut connection).map_err(fail)?;
    drop(watchdog);
    if let Some(failure) = cancel.stopped() {
        return Err(failure);
    }
    // The body has no time limit of its own; a cancel closes the socket.
    let tcp = connection.get_ref().tcp();
    tcp.set_read_timeout(None).map_err(fail)?;
    tcp.set_write_timeout(None).map_err(fail)?;
    let headers: Vec<[&str; 2]> = response
        .headers
        .iter()
        .map(|(name, value)| [name.as_str(), value.as_str()])
        .collect();
    output.bulk(
        Frame::new(
            EVENT,
            id,
            json!({ "kind": "head", "status": response.status, "headers": headers }),
        ),
        None,
    );
    let framing = http1::framing(&request.method, &response);
    let gate = Gate::new(output);
    let mut buffer = vec![0u8; BODY_CHUNK];
    let mut body = Body::new(&mut connection, framing);
    // A body that ends exactly with the window needs no more of it.
    while !body.finished() {
        let room = credit.wait(&cancel.flag).min(BODY_CHUNK as u64) as usize;
        let read = match room {
            0 => 0,
            room => body.read(&mut buffer[..room]).map_err(fail)?,
        };
        // A cancel's shutdown ends a body framed by the connection's end as if it were complete.
        if let Some(failure) = cancel.stopped() {
            return Err(failure);
        }
        if read == 0 {
            break;
        }
        credit.spend(read as u64);
        let event = Frame::with_payload(
            EVENT,
            id,
            json!({ "kind": "body" }),
            buffer[..read].to_vec(),
        );
        gate.pass(&cancel.flag, || {
            output.bulk(event, None);
            true
        });
    }
    if let Some(time) = reuse(request, &response, framing)
        && connection.buffer().is_empty()
        && cancel.release()
    {
        client.keep(key, connection, time);
    }
    Ok(json!({}))
}

/// How long the connection may be kept after this exchange, if at all: HTTP/1.1 with a body of its own framing and
/// no `Connection: close` either way, at most for the server's `Keep-Alive: timeout` less a second.
fn reuse(request: &Request, response: &Head, framing: Framing) -> Option<Duration> {
    let close = |headers: &[(String, String)]| {
        headers.iter().any(|(name, value)| {
            name.eq_ignore_ascii_case("connection")
                && value
                    .split(',')
                    .any(|token| token.trim().eq_ignore_ascii_case("close"))
        })
    };
    if response.version != 1
        || response.status == 101
        || framing == Framing::UntilClose
        || close(&request.headers)
        || close(&response.headers)
    {
        return None;
    }
    let server = response.header("keep-alive").and_then(|value| {
        value.split(',').find_map(|part| {
            let (name, seconds) = part.split_once('=')?;
            name.trim()
                .eq_ignore_ascii_case("timeout")
                .then(|| seconds.trim().parse::<u64>().ok())?
        })
    });
    match server {
        Some(seconds) if seconds <= 1 => None,
        Some(seconds) => Some(IDLE_LIMIT.min(Duration::from_secs(seconds - 1))),
        None => Some(IDLE_LIMIT),
    }
}
