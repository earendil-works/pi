//! Proxies from the environment, as `curl` reads them: `https_proxy` for `https` URLs, `http_proxy` for `http` URLs
//! (lower case first, then upper case), and `no_proxy` naming the hosts that go direct. A proxy is `[http://]host[:port]`
//! (port 1080 by default, as in curl), with optional `user:password@` for `Proxy-Authorization: Basic`. `https` goes
//! through the proxy with `CONNECT`, `http` in absolute form. Loopback hosts always go direct: a proxy elsewhere
//! cannot reach this machine's `localhost`, and must not see what is sent there. Errors name the variable, never its
//! value, which may hold the proxy's password.

use crate::errors::Failure;
use crate::net::{self, Origin};
use std::net::IpAddr;

/// The proxies of one environment.
#[derive(Debug, Default)]
pub struct Proxies {
    http: Option<Result<Proxy, String>>,
    https: Option<Result<Proxy, String>>,
    no_proxy: Vec<String>,
}

/// One proxy: where it listens, and the `Proxy-Authorization` value of its credentials.
#[derive(Debug, PartialEq)]
pub struct Proxy {
    pub host: String,
    pub port: u16,
    pub authorization: Option<String>,
}

impl Proxies {
    /// The proxies `lookup` (an environment) names; an empty variable counts as unset.
    pub fn from_env(lookup: impl Fn(&str) -> Option<String>) -> Proxies {
        let read = |name: &str| {
            [name.to_string(), name.to_ascii_uppercase()]
                .into_iter()
                .find_map(|name| {
                    let value = lookup(&name).filter(|value| !value.trim().is_empty())?;
                    Some((name, value))
                })
        };
        let proxy = |name: &str| read(name).map(|(name, value)| Proxy::parse(&name, &value));
        Proxies {
            http: proxy("http_proxy"),
            https: proxy("https_proxy"),
            no_proxy: read("no_proxy")
                .map(|(_, value)| {
                    value
                        .split([',', ' '])
                        .map(|entry| entry.trim().trim_matches('.').to_ascii_lowercase())
                        .filter(|entry| !entry.is_empty())
                        .collect()
                })
                .unwrap_or_default(),
        }
    }

    /// The proxy a request to `origin` goes through, if any (never for a loopback host); a proxy variable that cannot
    /// be used fails the request.
    pub fn for_origin(&self, origin: &Origin) -> Result<Option<&Proxy>, Failure> {
        if net::is_loopback(&origin.host) {
            return Ok(None);
        }
        let proxy = match if origin.secure {
            &self.https
        } else {
            &self.http
        } {
            Some(proxy) if !self.bypass(&origin.host) => proxy,
            _ => return Ok(None),
        };
        proxy
            .as_ref()
            .map(Some)
            .map_err(|why| Failure::new("EINVAL", why.clone()))
    }

    /// Whether `no_proxy` names `host`: `*`, the host itself, a domain it is in, its IP address, or a range
    /// (`10.0.0.0/8`) holding it.
    fn bypass(&self, host: &str) -> bool {
        let address = host.parse::<IpAddr>().ok();
        self.no_proxy.iter().any(|entry| {
            let entry = entry.trim_start_matches('[').trim_end_matches(']');
            if entry == "*" || entry == host {
                return true;
            }
            if let (Some(address), Some((network, bits))) = (address, entry.split_once('/')) {
                return in_range(address, network, bits);
            }
            address.is_none()
                && host.ends_with(entry)
                && host[..host.len() - entry.len()].ends_with('.')
        })
    }
}

/// Whether `address` is in `network/bits`.
fn in_range(address: IpAddr, network: &str, bits: &str) -> bool {
    let (Ok(network), Ok(bits)) = (network.parse::<IpAddr>(), bits.parse::<u32>()) else {
        return false;
    };
    let (address, network, width) = match (address, network) {
        (IpAddr::V4(address), IpAddr::V4(network)) => (
            u128::from(u32::from(address)),
            u128::from(u32::from(network)),
            32,
        ),
        (IpAddr::V6(address), IpAddr::V6(network)) => {
            (u128::from(address), u128::from(network), 128)
        }
        _ => return false,
    };
    if bits > width {
        return false;
    }
    let shift = width - bits;
    shift == width || address >> shift == network >> shift
}

impl Proxy {
    /// `[http://][user:password@]host[:port][/]` from the variable `name`; other schemes (`https`, `socks5`) are not
    /// supported.
    fn parse(name: &str, text: &str) -> Result<Proxy, String> {
        let invalid = |why: &str| format!("the proxy in {name} is invalid: {why}");
        let text = text.trim();
        let rest = match text.split_once("://") {
            Some((scheme, rest)) if scheme.eq_ignore_ascii_case("http") => rest,
            Some(_) => return Err(invalid("only http:// proxies are supported")),
            None => text,
        };
        let authority = rest.split('/').next().unwrap_or_default();
        let (credentials, address) = match authority.rsplit_once('@') {
            Some((credentials, address)) => (Some(credentials), address),
            None => (None, authority),
        };
        let (host, port) = match address.strip_prefix('[') {
            Some(bracketed) => {
                let (host, after) = bracketed
                    .split_once(']')
                    .ok_or_else(|| invalid("unclosed ["))?;
                (host, after.strip_prefix(':'))
            }
            None => match address.rsplit_once(':') {
                Some((host, port)) => (host, Some(port)),
                None => (address, None),
            },
        };
        if host.is_empty() {
            return Err(invalid("no host"));
        }
        let port = match port {
            Some(port) => port.parse().map_err(|_| invalid("invalid port"))?,
            None => 1080,
        };
        let authorization = credentials.map(|credentials| {
            let (user, password) = credentials.split_once(':').unwrap_or((credentials, ""));
            let plain = format!("{}:{}", percent_decode(user), percent_decode(password));
            format!("Basic {}", base64(plain.as_bytes()))
        });
        Ok(Proxy {
            host: host.to_ascii_lowercase(),
            port,
            authorization,
        })
    }

    /// `host:port` as `CONNECT` and the key of its connections name it.
    pub fn authority(&self) -> String {
        net::host_port(&self.host, self.port)
    }
}

/// `text` with `%XX` escapes decoded (invalid ones kept), as URLs carry credentials.
fn percent_decode(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut decoded = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        let escape = bytes
            .get(index + 1..index + 3)
            .and_then(|hex| std::str::from_utf8(hex).ok())
            .and_then(|hex| u8::from_str_radix(hex, 16).ok());
        match (bytes[index], escape) {
            (b'%', Some(byte)) => {
                decoded.push(byte);
                index += 3;
            }
            (byte, _) => {
                decoded.push(byte);
                index += 1;
            }
        }
    }
    String::from_utf8_lossy(&decoded).into_owned()
}

/// Standard base64 with padding.
fn base64(bytes: &[u8]) -> String {
    const ALPHABET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut text = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let value = chunk.iter().enumerate().fold(0u32, |value, (index, byte)| {
            value | u32::from(*byte) << (16 - 8 * index)
        });
        for index in 0..4 {
            text.push(match index <= chunk.len() {
                true => ALPHABET[(value >> (18 - 6 * index) & 63) as usize] as char,
                false => '=',
            });
        }
    }
    text
}

#[cfg(test)]
mod tests {
    use super::*;

    fn proxies(pairs: &[(&str, &str)]) -> Proxies {
        Proxies::from_env(|name| {
            pairs
                .iter()
                .find(|(key, _)| *key == name)
                .map(|(_, value)| value.to_string())
        })
    }

    fn origin(url: &str) -> Origin {
        super::super::url::parse(url).unwrap().0
    }

    fn via(proxies: &Proxies, url: &str) -> Option<String> {
        proxies
            .for_origin(&origin(url))
            .unwrap()
            .map(Proxy::authority)
    }

    #[test]
    fn reads_both_spellings_lower_case_first() {
        let set = proxies(&[
            ("HTTPS_PROXY", "http://upper:1"),
            ("https_proxy", "lower:2"),
            ("HTTP_PROXY", "plain.proxy"),
        ]);
        assert_eq!(via(&set, "https://a.example/").as_deref(), Some("lower:2"));
        assert_eq!(
            via(&set, "http://a.example/").as_deref(),
            Some("plain.proxy:1080")
        );
        assert_eq!(via(&proxies(&[]), "https://a.example/"), None);
        assert_eq!(via(&proxies(&[("https_proxy", " ")]), "https://a/"), None);
    }

    #[test]
    fn no_proxy_names_hosts_domains_and_ranges() {
        let set = proxies(&[
            ("https_proxy", "proxy:3128"),
            (
                "no_proxy",
                "localhost, .corp.internal,10.0.0.0/8,[::1],fd00::/8",
            ),
        ]);
        for direct in [
            "https://localhost/",
            "https://corp.internal/",
            "https://mcp.corp.internal/",
            "https://10.1.2.3/",
            "https://[::1]/",
            "https://[fd12::1]/",
        ] {
            assert_eq!(via(&set, direct), None, "{direct}");
        }
        for proxied in [
            "https://notcorp.internal/",
            "https://11.0.0.1/",
            "https://[fe80::1]/",
        ] {
            assert_eq!(
                via(&set, proxied).as_deref(),
                Some("proxy:3128"),
                "{proxied}"
            );
        }
        let all = proxies(&[("https_proxy", "proxy:3128"), ("NO_PROXY", "*")]);
        assert_eq!(via(&all, "https://a.example/"), None);
    }

    #[test]
    fn errors_name_the_variable_not_its_value() {
        for value in [
            "socks5://user:secret@proxy:1080",
            "http://user:secret@proxy:port",
        ] {
            let set = proxies(&[("HTTPS_PROXY", value)]);
            let message = set.for_origin(&origin("https://a/")).unwrap_err().message;
            assert!(
                !message.contains("secret") && !message.contains("user"),
                "{message}"
            );
            assert!(message.contains("HTTPS_PROXY"), "{message}");
        }
    }

    #[test]
    fn loopback_goes_direct() {
        let set = proxies(&[("http_proxy", "proxy:3128"), ("https_proxy", "proxy:3128")]);
        for direct in [
            "http://127.0.0.1/",
            "http://127.1.2.3:8080/",
            "http://localhost/",
            "http://[::1]/",
            "https://localhost:8443/",
        ] {
            assert_eq!(via(&set, direct), None, "{direct}");
        }
        assert_eq!(
            via(&set, "http://128.0.0.1/").as_deref(),
            Some("proxy:3128")
        );
    }

    #[test]
    fn parses_credentials_and_refuses_other_schemes() {
        let set = proxies(&[
            ("https_proxy", "http://us%40er:p%3Ass@proxy.corp:8080/"),
            ("http_proxy", "socks5://proxy:1080"),
        ]);
        let proxy = set.for_origin(&origin("https://a/")).unwrap().unwrap();
        // "us@er:p:ss"
        assert_eq!(
            proxy.authorization.as_deref(),
            Some("Basic dXNAZXI6cDpzcw==")
        );
        assert_eq!(proxy.authority(), "proxy.corp:8080");
        assert_eq!(
            set.for_origin(&origin("http://a/")).unwrap_err().code,
            "EINVAL"
        );
        assert_eq!(base64(b"ab"), "YWI=");
        assert_eq!(base64(b"a"), "YQ==");
    }
}
