//! TCP and TLS connections, shared by the agent's gateway and forward connections and by `pi-env http`: origins, a
//! stream that is plain TCP or TLS over it, name resolution and connecting with a timeout, the TLS handshake, and the
//! key exchange groups every TLS connection offers.

use rustls::crypto::{CryptoProvider, aws_lc_rs};
use rustls::pki_types::ServerName;
use rustls::{ClientConfig, ClientConnection, StreamOwned};
use std::io::{self, Read, Write};
use std::net::{IpAddr, SocketAddr, TcpStream, ToSocketAddrs};
use std::sync::{Arc, mpsc};
use std::time::Duration;
#[cfg(windows)]
use std::time::Instant;

/// An origin: `http(s)://host[:port]`.
#[derive(Clone, Debug, PartialEq)]
pub struct Origin {
    pub secure: bool,
    /// The host name, lowercase, or an IP address (IPv6 without brackets).
    pub host: String,
    pub port: u16,
}

impl Origin {
    /// `host[:port]` as the `Host` header names it; the scheme's default port is left out.
    pub fn authority(&self) -> String {
        if self.port == if self.secure { 443 } else { 80 } {
            bracketed(&self.host)
        } else {
            host_port(&self.host, self.port)
        }
    }

    /// The origin as text, `https://host[:port]`.
    pub fn text(&self) -> String {
        format!(
            "{}://{}",
            if self.secure { "https" } else { "http" },
            self.authority()
        )
    }
}

/// Whether `host` (lowercase, IPv6 without brackets) names this machine itself: `localhost`, 127.0.0.0/8 or `::1`.
pub fn is_loopback(host: &str) -> bool {
    host == "localhost"
        || host
            .parse::<IpAddr>()
            .is_ok_and(|address| address.is_loopback())
}

/// `host:port`, an IPv6 address in brackets, as `CONNECT` names a server.
pub fn host_port(host: &str, port: u16) -> String {
    format!("{}:{port}", bracketed(host))
}

fn bracketed(host: &str) -> String {
    match host.contains(':') {
        true => format!("[{host}]"),
        false => host.to_string(),
    }
}

/// A connection: plain TCP, or TLS over it.
pub enum Stream {
    Plain(TcpStream),
    Tls(Box<StreamOwned<ClientConnection, TcpStream>>),
}

impl Stream {
    /// The TCP socket below, for timeouts, nonblocking mode and shutdown.
    pub fn tcp(&self) -> &TcpStream {
        match self {
            Stream::Plain(tcp) => tcp,
            Stream::Tls(tls) => &tls.sock,
        }
    }
}

impl Read for Stream {
    fn read(&mut self, buffer: &mut [u8]) -> io::Result<usize> {
        match self {
            Stream::Plain(tcp) => tcp.read(buffer),
            Stream::Tls(tls) => tls.read(buffer),
        }
    }
}

impl Write for Stream {
    fn write(&mut self, buffer: &[u8]) -> io::Result<usize> {
        match self {
            Stream::Plain(tcp) => tcp.write(buffer),
            Stream::Tls(tls) => tls.write(buffer),
        }
    }

    fn flush(&mut self) -> io::Result<()> {
        match self {
            Stream::Plain(tcp) => tcp.flush(),
            Stream::Tls(tls) => tls.flush(),
        }
    }
}

/// The addresses of `host` (IPv6 without brackets), within `timeout`: the system resolver has none of its own, so it
/// runs on a thread that is left behind when it takes longer.
pub fn resolve(host: &str, port: u16, timeout: Duration) -> io::Result<Vec<SocketAddr>> {
    let host = host.to_string();
    let (sender, receiver) = mpsc::channel();
    std::thread::spawn(move || {
        let _ = sender.send(
            (host.as_str(), port)
                .to_socket_addrs()
                .map(Iterator::collect),
        );
    });
    receiver.recv_timeout(timeout).unwrap_or_else(|_| {
        Err(io::Error::new(
            io::ErrorKind::TimedOut,
            "resolving the host name timed out",
        ))
    })
}

/// The first of `addresses` that accepts a connection, with `timeout` for each and as read and write timeout.
pub fn connect_any(addresses: &[SocketAddr], timeout: Duration) -> io::Result<TcpStream> {
    let mut last = io::Error::new(io::ErrorKind::NotFound, "no address");
    for address in addresses {
        match TcpStream::connect_timeout(address, timeout) {
            Ok(tcp) => {
                #[cfg(windows)]
                settle(&tcp);
                tcp.set_read_timeout(Some(timeout))?;
                tcp.set_write_timeout(Some(timeout))?;
                tcp.set_nodelay(true)?;
                return Ok(tcp);
            }
            Err(error) => last = error,
        }
    }
    Err(last)
}

/// Wait until duplicates of `tcp` (`try_clone`), which has just connected, are connected too. Windows finishes a connect
/// with a timeout a moment after it reports it; a duplicate made before that counts as not connected for good, so its
/// `shutdown` fails and a cancel leaves the connection open. It took up to 21 ms on CI. A second at most, for a
/// connection that ended meanwhile: the caller's next read or write reports that.
#[cfg(windows)]
fn settle(tcp: &TcpStream) {
    let deadline = Instant::now() + Duration::from_secs(1);
    let stale = || {
        tcp.try_clone()
            .and_then(|duplicate| duplicate.peer_addr())
            .is_err_and(|error| error.kind() == io::ErrorKind::NotConnected)
    };
    while stale() && Instant::now() < deadline {
        std::thread::sleep(Duration::from_millis(1));
    }
}

/// TLS for `host` over `tcp`, through the handshake; the socket's timeouts bound it.
pub fn handshake(tcp: TcpStream, host: &str, config: Arc<ClientConfig>) -> io::Result<Stream> {
    let name = ServerName::try_from(host.to_string())
        .map_err(|_| io::Error::new(io::ErrorKind::InvalidInput, "invalid host name"))?;
    let connection = ClientConnection::new(config, name).map_err(io::Error::other)?;
    let mut tls = StreamOwned::new(connection, tcp);
    while tls.conn.is_handshaking() {
        tls.conn.complete_io(&mut tls.sock)?;
    }
    Ok(Stream::Tls(Box::new(tls)))
}

/// aws-lc-rs with X25519MLKEM768 (hybrid post-quantum) first, since a session recorded over a classical key exchange
/// can be decrypted once that curve falls. rustls sends its X25519 half as a second key share, so a TLS 1.3 server
/// without ML-KEM takes X25519 in the same round trip; P-384 leads the classical groups only for a server that asks for
/// another group (HelloRetryRequest) or speaks TLS 1.2, since the NSA's December 2026 advisory accepts P-384 but not the
/// 256-bit curves.
pub fn provider() -> Arc<CryptoProvider> {
    Arc::new(CryptoProvider {
        kx_groups: vec![
            aws_lc_rs::kx_group::X25519MLKEM768,
            aws_lc_rs::kx_group::SECP384R1,
            aws_lc_rs::kx_group::X25519,
            aws_lc_rs::kx_group::SECP256R1,
        ],
        ..aws_lc_rs::default_provider()
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::{Shutdown, TcpListener};
    use std::thread;

    // Cancels and ends of connections shut a duplicate down. On Windows one made right after the connect could count as
    // not connected (3 to 5 of 100 on CI), hence the many connects; no more, as each holds a port for minutes there.
    #[test]
    fn a_duplicate_of_a_new_connection_shuts_it_down() {
        let connects = || {
            let listener = TcpListener::bind("127.0.0.1:0").unwrap();
            let address = listener.local_addr().unwrap();
            for _ in 0..50 {
                let tcp = connect_any(&[address], Duration::from_secs(5)).unwrap();
                tcp.try_clone().unwrap().shutdown(Shutdown::Both).unwrap();
                let (mut accepted, _) = listener.accept().unwrap();
                accepted
                    .set_read_timeout(Some(Duration::from_secs(5)))
                    .unwrap();
                assert_eq!(accepted.read(&mut [0u8]).unwrap(), 0);
            }
        };
        thread::scope(|scope| {
            for _ in 0..4 {
                scope.spawn(connects);
            }
        });
    }
}
