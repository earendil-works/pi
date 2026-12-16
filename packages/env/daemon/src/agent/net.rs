//! Gateway addresses and connections to them: TCP, with TLS (rustls with aws-lc-rs and Mozilla's root certificates) for
//! `https` gateways. `http` gateways are for local development and tests, so only loopback hosts may use them: over
//! any other network the bearer tokens and every session would travel in plain text.

use crate::net::{self, Stream};
use rustls::{ClientConfig, RootCertStore};
use std::io;
use std::sync::{Arc, OnceLock};
use std::time::Duration;

pub use crate::net::Origin;

/// Gateway origins: what `--gateway` accepts, and the relay's WebSocket URLs.
impl Origin {
    /// Parse `http(s)://host[:port]`, ignoring a trailing `/`; anything else is refused, and so is `http` for a host
    /// that is not loopback (`localhost`, 127.0.0.0/8, `::1`).
    pub fn parse(text: &str) -> Result<Origin, String> {
        let invalid = || format!("invalid gateway URL {text:?}: use https://host[:port]");
        let (secure, rest) = if let Some(rest) = text.strip_prefix("https://") {
            (true, rest)
        } else if let Some(rest) = text.strip_prefix("http://") {
            (false, rest)
        } else {
            return Err(invalid());
        };
        let authority = rest.trim_end_matches('/');
        if authority.is_empty() || authority.contains(['/', '?', '#', '@', ' ']) {
            return Err(invalid());
        }
        let (host, port) = if let Some(bracketed) = authority.strip_prefix('[') {
            let (host, after) = bracketed.split_once(']').ok_or_else(invalid)?;
            (host, after.strip_prefix(':'))
        } else {
            match authority.rsplit_once(':') {
                Some((host, port)) => (host, Some(port)),
                None => (authority, None),
            }
        };
        let port = match port {
            Some(port) => port.parse::<u16>().map_err(|_| invalid())?,
            None if secure => 443,
            None => 80,
        };
        if host.is_empty() {
            return Err(invalid());
        }
        let host = host.to_ascii_lowercase();
        if !secure && !net::is_loopback(&host) {
            return Err(format!(
                "refusing the gateway {text:?}: http:// is only for localhost, 127.0.0.0/8 and [::1]; use https://"
            ));
        }
        Ok(Origin { secure, host, port })
    }

    /// The WebSocket URL of `path` (with query) on this origin.
    pub fn ws_url(&self, path: &str) -> String {
        format!(
            "{}://{}{path}",
            if self.secure { "wss" } else { "ws" },
            self.authority()
        )
    }
}

/// Connect to `origin` within `timeout` per address, and complete the TLS handshake for `https`. Reads and writes
/// keep `timeout` as their timeout until the caller changes it.
pub fn connect(origin: &Origin, timeout: Duration) -> io::Result<Stream> {
    let tcp = net::connect_any(&net::resolve(&origin.host, origin.port, timeout)?, timeout)?;
    if !origin.secure {
        return Ok(Stream::Plain(tcp));
    }
    net::handshake(tcp, &origin.host, tls_config())
}

/// The shared client config: Mozilla's root certificates, and the key exchange groups of `net::provider`, which matter
/// here because the connection carries the machine's refresh token and every session's commands and files.
fn tls_config() -> Arc<ClientConfig> {
    static CONFIG: OnceLock<Arc<ClientConfig>> = OnceLock::new();
    CONFIG
        .get_or_init(|| {
            let roots = RootCertStore {
                roots: webpki_roots::TLS_SERVER_ROOTS.to_vec(),
            };
            let config = ClientConfig::builder_with_provider(net::provider())
                .with_safe_default_protocol_versions()
                .expect("aws-lc-rs supports the default TLS versions")
                .with_root_certificates(roots)
                .with_no_client_auth();
            Arc::new(config)
        })
        .clone()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_gateway_origins() {
        let origin = Origin::parse("https://Radius.pi.dev/").unwrap();
        assert_eq!(
            origin,
            Origin {
                secure: true,
                host: "radius.pi.dev".into(),
                port: 443
            }
        );
        assert_eq!(origin.text(), "https://radius.pi.dev");
        assert_eq!(origin.ws_url("/v1/x?a=1"), "wss://radius.pi.dev/v1/x?a=1");
        let local = Origin::parse("http://127.0.0.1:8787").unwrap();
        assert_eq!(local.authority(), "127.0.0.1:8787");
        assert_eq!(local.ws_url("/"), "ws://127.0.0.1:8787/");
        assert_eq!(
            Origin::parse("http://[::1]:9").unwrap().authority(),
            "[::1]:9"
        );
        assert_eq!(
            Origin::parse("http://localhost:8787").unwrap().text(),
            "http://localhost:8787"
        );
        assert!(Origin::parse("http://127.1.2.3").is_ok());
        for remote in [
            "http://radius.pi.dev",
            "http://10.0.0.1:8787",
            "http://[::2]",
            "http://localhost.example",
        ] {
            assert!(
                Origin::parse(remote)
                    .unwrap_err()
                    .contains("only for localhost"),
                "{remote}"
            );
        }
        assert!(Origin::parse("https://10.0.0.1").is_ok());
        assert!(Origin::parse("ftp://x").is_err());
        assert!(Origin::parse("https://x/path").is_err());
        assert!(Origin::parse("https://x:99999").is_err());
    }

    #[test]
    fn prefers_x25519mlkem768_then_p384() {
        use rustls::ClientConnection;
        use rustls::NamedGroup;
        use rustls::pki_types::ServerName;
        use rustls::server::Acceptor;
        let mut client =
            ClientConnection::new(tls_config(), ServerName::try_from("radius.pi.dev").unwrap())
                .unwrap();
        let mut hello = Vec::new();
        client.write_tls(&mut hello).unwrap();
        let mut acceptor = Acceptor::default();
        acceptor.read_tls(&mut hello.as_slice()).unwrap();
        let accepted = acceptor.accept().unwrap().expect("a whole ClientHello");
        assert_eq!(
            accepted.client_hello().named_groups(),
            Some(
                &[
                    NamedGroup::X25519MLKEM768,
                    NamedGroup::secp384r1,
                    NamedGroup::X25519,
                    NamedGroup::secp256r1,
                ][..]
            )
        );
    }
}
