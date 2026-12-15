//! Whole requests to the gateway (OAuth), one connection each, read with `crate::http1`.

use super::net::{self, Origin};
use crate::http1::{Body, framing, read_head};
use std::io::{self, BufReader, Read, Write};
use std::time::Duration;

/// Largest response body a gateway request reads.
const MAX_BODY: u64 = 4 * 1024 * 1024;

/// A complete response to a gateway request.
#[derive(Debug)]
pub struct Response {
    pub status: u16,
    pub body: Vec<u8>,
}

/// One request to `origin` with a complete body, read to its end; one connection per request.
pub fn request(
    origin: &Origin,
    method: &str,
    path: &str,
    headers: &[(&str, &str)],
    body: &[u8],
    timeout: Duration,
) -> io::Result<Response> {
    let mut stream = net::connect(origin, timeout)?;
    let mut head = format!(
        "{method} {path} HTTP/1.1\r\nHost: {}\r\nConnection: close\r\nContent-Length: {}\r\n",
        origin.authority(),
        body.len()
    );
    for (name, value) in headers {
        head.push_str(&format!("{name}: {value}\r\n"));
    }
    head.push_str("\r\n");
    stream.write_all(head.as_bytes())?;
    stream.write_all(body)?;
    stream.flush()?;
    let mut reader = BufReader::new(stream);
    let head = read_head(&mut reader)?;
    let mut body = Vec::new();
    Body::new(reader, framing(method, &head))
        .take(MAX_BODY)
        .read_to_end(&mut body)?;
    Ok(Response {
        status: head.status,
        body,
    })
}
