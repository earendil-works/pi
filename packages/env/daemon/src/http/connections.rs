//! The connections of `pi-env http`: TCP, through a proxy when the environment names one, with TLS for `https` that
//! trusts the operating system's certificate store; and idle connections kept per origin for 30 seconds, so a sequence
//! of requests to one server pays for one TLS handshake.

use super::cancel::{Cancel, aborted};
use super::proxy::{Proxies, Proxy};
use crate::errors::Failure;
use crate::http1;
use crate::net::{self, Origin, Stream};
use rustls::{CertificateError, ClientConfig, RootCertStore};
use std::io::{self, BufReader, Write};
use std::net::{Shutdown, SocketAddr, TcpStream, ToSocketAddrs};
use std::sync::mpsc;
use std::sync::{Arc, Mutex, OnceLock};
use std::thread;
use std::time::{Duration, Instant};

/// How long an idle connection is kept at most.
pub const IDLE_LIMIT: Duration = Duration::from_secs(30);
/// Idle connections kept at most, over all origins; the oldest goes first.
const MAX_IDLE: usize = 64;
/// The buffer of a connection's reader.
const READ_BUFFER: usize = 64 * 1024;

/// A connection, read through its buffer and written through `get_mut`.
pub type Connection = BufReader<Stream>;

/// Where requests go: the environment's proxies, the TLS configuration (loaded at the first `https` request), and the
/// idle connections.
pub struct Client {
    proxies: Proxies,
    tls: OnceLock<Arc<ClientConfig>>,
    idle: Mutex<Vec<Idle>>,
}

/// An idle connection to the route `key` names, until `until`.
struct Idle {
    key: String,
    connection: Connection,
    until: Instant,
}

/// How a request reaches its origin.
pub enum Route<'a> {
    Direct,
    /// `https` through a proxy's `CONNECT` tunnel.
    Tunnel(&'a Proxy),
    /// `http` sent to the proxy in absolute form.
    Forward(&'a Proxy),
}

impl Client {
    pub fn new(proxies: Proxies) -> Client {
        Client {
            proxies,
            tls: OnceLock::new(),
            idle: Mutex::new(Vec::new()),
        }
    }

    /// A client whose `https` connections trust `tls` instead of the system's store.
    #[cfg(test)]
    pub fn with_tls(proxies: Proxies, tls: ClientConfig) -> Client {
        let client = Client::new(proxies);
        let _ = client.tls.set(Arc::new(tls));
        client
    }

    /// The route to `origin`, and the key of its connections (one per origin and proxy).
    pub fn route(&self, origin: &Origin) -> Result<(Route<'_>, String), Failure> {
        Ok(match self.proxies.for_origin(origin)? {
            None => (Route::Direct, origin.text()),
            Some(proxy) if origin.secure => (
                Route::Tunnel(proxy),
                format!("{} via {}", origin.text(), proxy.authority()),
            ),
            // Requests to every `http` origin share the connections to the proxy.
            Some(proxy) => (
                Route::Forward(proxy),
                format!("http via {}", proxy.authority()),
            ),
        })
    }

    /// A connection to `origin` along `route` (`key` names both): an idle one, else a new one made before `deadline`.
    /// Until the caller replaces it, a cancel closes its socket.
    pub fn open(
        &self,
        origin: &Origin,
        route: &Route,
        key: &str,
        deadline: Instant,
        cancel: &Arc<Cancel>,
    ) -> Result<Connection, Failure> {
        let Some(connection) = self.take_idle(key) else {
            return self.connect(origin, route, deadline, cancel);
        };
        let closer = connection
            .get_ref()
            .tcp()
            .try_clone()
            .map_err(|error| failure(&error, cancel))?;
        cancel.on_cancel(move || {
            let _ = closer.shutdown(Shutdown::Both);
        })?;
        Ok(connection)
    }

    /// An idle connection to `key` that the server has not closed, if one is kept.
    fn take_idle(&self, key: &str) -> Option<Connection> {
        let now = Instant::now();
        let mut idle = self.idle.lock().unwrap();
        idle.retain(|entry| entry.until > now);
        while let Some(index) = idle.iter().rposition(|entry| entry.key == key) {
            let entry = idle.remove(index);
            if open(entry.connection.get_ref()) {
                return Some(entry.connection);
            }
        }
        None
    }

    /// Keep `connection` to `key` for reuse for `time`.
    pub fn keep(&self, key: String, connection: Connection, time: Duration) {
        let mut idle = self.idle.lock().unwrap();
        if idle.len() >= MAX_IDLE {
            idle.remove(0);
        }
        idle.push(Idle {
            key,
            connection,
            until: Instant::now() + time,
        });
    }

    /// Close the idle connections past their time.
    pub fn sweep(&self) {
        let now = Instant::now();
        self.idle.lock().unwrap().retain(|entry| entry.until > now);
    }

    /// A new connection to `origin` along `route`, through the TLS handshake, before `deadline`.
    fn connect(
        &self,
        origin: &Origin,
        route: &Route,
        deadline: Instant,
        cancel: &Arc<Cancel>,
    ) -> Result<Connection, Failure> {
        let (host, port) = match route {
            Route::Direct => (origin.host.clone(), origin.port),
            Route::Tunnel(proxy) | Route::Forward(proxy) => (proxy.host.clone(), proxy.port),
        };
        let tcp = dial(host, port, deadline, cancel)?;
        let closer = tcp.try_clone().map_err(|error| failure(&error, cancel))?;
        cancel.on_cancel(move || {
            let _ = closer.shutdown(Shutdown::Both);
        })?;
        if let Route::Tunnel(proxy) = route {
            tunnel(&tcp, origin, proxy, deadline).map_err(|error| failure(&error, cancel))?;
        }
        let stream = match origin.secure {
            false => Stream::Plain(tcp),
            true => {
                limit(&tcp, deadline).map_err(|error| failure(&error, cancel))?;
                net::handshake(tcp, &origin.host, self.tls())
                    .map_err(|error| failure(&error, cancel))?
            }
        };
        Ok(BufReader::with_capacity(READ_BUFFER, stream))
    }

    fn tls(&self) -> Arc<ClientConfig> {
        self.tls.get_or_init(|| Arc::new(system_tls())).clone()
    }
}

/// Whether an idle connection is still open: nothing to read yet, not even its end. A server that closed it, or sent
/// anything unasked, loses it.
fn open(stream: &Stream) -> bool {
    let tcp = stream.tcp();
    if tcp.set_nonblocking(true).is_err() {
        return false;
    }
    let mut byte = [0u8];
    let quiet =
        matches!(tcp.peek(&mut byte), Err(error) if error.kind() == io::ErrorKind::WouldBlock);
    tcp.set_nonblocking(false).is_ok() && quiet
}

/// A TCP connection to `host:port` before `deadline`. Resolving and connecting cannot be interrupted, so they run on a
/// thread of their own, which the request stops waiting for when it is cancelled or out of time. That thread then ends
/// once the system's resolver answers, or the connect it is in fails, tries no further address and drops what it
/// connected.
fn dial(
    host: String,
    port: u16,
    deadline: Instant,
    cancel: &Arc<Cancel>,
) -> Result<TcpStream, Failure> {
    let address = net::host_port(&host, port);
    let (sender, receiver) = mpsc::channel();
    let woken = sender.clone();
    // Woken by a cancel or the deadline: which one, `cancel` tells below.
    cancel.on_cancel(move || {
        let _ = woken.send(Err(aborted()));
    })?;
    let stopped = cancel.clone();
    thread::Builder::new()
        .spawn(move || {
            let addresses = match (host.as_str(), port).to_socket_addrs() {
                Ok(addresses) => addresses.collect::<Vec<_>>(),
                Err(error) => {
                    let _ = sender.send(Err(not_found(&host, &error.to_string())));
                    return;
                }
            };
            if addresses.is_empty() {
                let _ = sender.send(Err(not_found(&host, "no address")));
                return;
            }
            let connected = connect_until(&addresses, deadline, &stopped).map_err(|failure| {
                let code = failure.code;
                Failure::new(
                    &code,
                    format!("connect {code} {}", net::host_port(&host, port)),
                )
            });
            let _ = sender.send(connected);
        })
        .map_err(|error| Failure::new("EAGAIN", error.to_string()))?;
    let connected = receiver.recv_timeout(remaining(deadline));
    if let Some(failure) = cancel.stopped() {
        return Err(failure);
    }
    match connected {
        Ok(connected) => connected,
        Err(_) => Err(Failure::new(
            "ETIMEDOUT",
            format!("connect ETIMEDOUT {address}"),
        )),
    }
}

/// The first of `addresses` that accepts a connection, each tried only while `cancel` has not stopped the request and
/// `deadline` has not passed, and for at most the time left.
pub fn connect_until(
    addresses: &[SocketAddr],
    deadline: Instant,
    cancel: &Cancel,
) -> Result<TcpStream, Failure> {
    let mut last = Failure::new("ENOTFOUND", "no address");
    for address in addresses {
        if let Some(failure) = cancel.stopped() {
            return Err(failure);
        }
        if Instant::now() >= deadline {
            return Err(Failure::new("ETIMEDOUT", "connect ETIMEDOUT"));
        }
        match net::connect_any(&[*address], remaining(deadline)) {
            Ok(tcp) => return Ok(tcp),
            Err(error) => last = Failure::new(network_code(&error), error.to_string()),
        }
    }
    Err(last)
}

fn not_found(host: &str, why: &str) -> Failure {
    Failure::new("ENOTFOUND", format!("getaddrinfo ENOTFOUND {host} ({why})"))
}

/// The time left until `deadline`, at least a millisecond (a zero timeout means none to sockets).
pub fn remaining(deadline: Instant) -> Duration {
    deadline
        .saturating_duration_since(Instant::now())
        .max(Duration::from_millis(1))
}

/// Bound the socket's reads and writes by `deadline`.
pub fn limit(tcp: &TcpStream, deadline: Instant) -> io::Result<()> {
    tcp.set_read_timeout(Some(remaining(deadline)))?;
    tcp.set_write_timeout(Some(remaining(deadline)))
}

/// Open a `CONNECT` tunnel to `origin` through the proxy at the other end of `tcp`.
fn tunnel(tcp: &TcpStream, origin: &Origin, proxy: &Proxy, deadline: Instant) -> io::Result<()> {
    limit(tcp, deadline)?;
    let target = net::host_port(&origin.host, origin.port);
    let mut head = format!("CONNECT {target} HTTP/1.1\r\nHost: {target}\r\n");
    if let Some(authorization) = &proxy.authorization {
        head.push_str(&format!("Proxy-Authorization: {authorization}\r\n"));
    }
    head.push_str("\r\n");
    (&*tcp).write_all(head.as_bytes())?;
    // One byte at a time: what follows the proxy's answer is the server's, read by TLS.
    let answer = http1::read_head(&mut BufReader::with_capacity(1, tcp))?;
    if !(200..300).contains(&answer.status) {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            format!(
                "the proxy {} refused the tunnel: {}",
                proxy.authority(),
                answer.status
            ),
        ));
    }
    Ok(())
}

/// What a failed step of a request reports: `aborted` or `ETIMEDOUT` once stopped (stopping closes the socket, which
/// fails the step), else Node's code for the error.
pub fn failure(error: &io::Error, cancel: &Cancel) -> Failure {
    if let Some(failure) = cancel.stopped() {
        return failure;
    }
    if let Some(tls) = error
        .get_ref()
        .and_then(|inner| inner.downcast_ref::<rustls::Error>())
    {
        let code = match tls {
            rustls::Error::InvalidCertificate(
                CertificateError::NotValidForName | CertificateError::NotValidForNameContext { .. },
            ) => "ERR_TLS_CERT_ALTNAME_INVALID",
            rustls::Error::InvalidCertificate(CertificateError::UnknownIssuer) => {
                "UNABLE_TO_VERIFY_LEAF_SIGNATURE"
            }
            _ => "EPROTO",
        };
        return Failure::new(code, tls.to_string());
    }
    let code = network_code(error);
    Failure::new(code, format!("{code}: {error}"))
}

/// Node's code for a socket error, by its kind: the same on every system, though the numbers differ.
fn network_code(error: &io::Error) -> &'static str {
    match error.kind() {
        io::ErrorKind::TimedOut | io::ErrorKind::WouldBlock => "ETIMEDOUT",
        io::ErrorKind::InvalidData => "EPROTO",
        // The server closed the connection before its response was whole: Node's "socket hang up".
        io::ErrorKind::UnexpectedEof | io::ErrorKind::ConnectionReset => "ECONNRESET",
        io::ErrorKind::ConnectionRefused => "ECONNREFUSED",
        io::ErrorKind::ConnectionAborted => "ECONNABORTED",
        io::ErrorKind::BrokenPipe => "EPIPE",
        io::ErrorKind::HostUnreachable => "EHOSTUNREACH",
        io::ErrorKind::NetworkUnreachable => "ENETUNREACH",
        io::ErrorKind::NetworkDown => "ENETDOWN",
        io::ErrorKind::AddrNotAvailable => "EADDRNOTAVAIL",
        _ => crate::sys::error_name(error),
    }
}

/// The operating system's trust store (macOS' keychains, Windows' certificate store, the Linux distribution's bundle or
/// `SSL_CERT_FILE` and `SSL_CERT_DIR`), so a company's own CA that the machine trusts is trusted; Mozilla's roots only
/// when the store holds no certificate at all (a minimal container). The key exchange groups are `net::provider`'s.
fn system_tls() -> ClientConfig {
    let mut roots = RootCertStore::empty();
    roots.add_parsable_certificates(rustls_native_certs::load_native_certs().certs);
    if roots.is_empty() {
        roots.extend(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
    }
    let mut config = ClientConfig::builder_with_provider(net::provider())
        .with_safe_default_protocol_versions()
        .expect("aws-lc-rs supports the default TLS versions")
        .with_root_certificates(roots)
        .with_no_client_auth();
    config.alpn_protocols = vec![b"http/1.1".to_vec()];
    config
}
