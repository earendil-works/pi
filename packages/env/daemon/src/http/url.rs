//! The `url` of an `http` request: an absolute `http` or `https` URL, as the client's `URL` class writes it (host
//! names in ASCII, the rest percent-encoded). It is split into the origin to connect to and the request target. Errors
//! never repeat the URL: it may carry credentials.

use crate::errors::Failure;
use crate::net::Origin;

/// The origin of `text` and its request target (path and query; the fragment is dropped).
pub fn parse(text: &str) -> Result<(Origin, String), Failure> {
    let invalid = |why: &str| Failure::new("EINVAL", format!("invalid URL: {why}"));
    let (scheme, rest) = text
        .split_once("://")
        .ok_or_else(|| invalid("not absolute"))?;
    let secure = match scheme.to_ascii_lowercase().as_str() {
        "https" => true,
        "http" => false,
        _ => return Err(invalid("only http and https")),
    };
    let end = rest.find(['/', '?', '#']).unwrap_or(rest.len());
    let (authority, rest) = rest.split_at(end);
    if authority.contains('@') {
        return Err(invalid("credentials belong in headers"));
    }
    let (host, port) = match authority.strip_prefix('[') {
        Some(bracketed) => {
            let (host, after) = bracketed
                .split_once(']')
                .ok_or_else(|| invalid("unclosed ["))?;
            if !host
                .bytes()
                .all(|byte| byte.is_ascii_hexdigit() || byte == b':' || byte == b'.')
                || host.parse::<std::net::Ipv6Addr>().is_err()
            {
                return Err(invalid("invalid IPv6 address"));
            }
            (host, after.strip_prefix(':'))
        }
        None => match authority.rsplit_once(':') {
            Some((host, port)) => (host, Some(port)),
            None => (authority, None),
        },
    };
    let valid_name = |byte: u8| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'.' | b'_');
    if host.is_empty() || (!authority.starts_with('[') && !host.bytes().all(valid_name)) {
        return Err(invalid("invalid host"));
    }
    let port = match port {
        Some(port) => port.parse::<u16>().map_err(|_| invalid("invalid port"))?,
        None if secure => 443,
        None => 80,
    };
    let target = rest.split('#').next().unwrap_or_default();
    if !target.bytes().all(|byte| byte.is_ascii_graphic()) {
        return Err(invalid("the path must be percent-encoded"));
    }
    let target = match target.starts_with('/') {
        true => target.to_string(),
        false => format!("/{target}"),
    };
    let origin = Origin {
        secure,
        host: host.to_ascii_lowercase(),
        port,
    };
    Ok((origin, target))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn splits_origin_and_target() {
        let (origin, target) = parse("https://MCP.corp.internal/mcp?x=1#top").unwrap();
        assert_eq!(origin.text(), "https://mcp.corp.internal");
        assert_eq!(target, "/mcp?x=1");
        let (origin, target) = parse("http://127.0.0.1:8080").unwrap();
        assert_eq!(
            (origin.text().as_str(), target.as_str()),
            ("http://127.0.0.1:8080", "/")
        );
        let (origin, target) = parse("http://[::1]:9?q").unwrap();
        assert_eq!(
            (origin.authority().as_str(), target.as_str()),
            ("[::1]:9", "/?q")
        );
        for invalid in [
            "ftp://x/",
            "/relative",
            "http://user:pw@x/",
            "http://x:99999/",
            "http://[::1/",
            "http://ex ample/",
            "http:///path",
            "http://x/ä",
            "http://x/a b",
        ] {
            assert_eq!(parse(invalid).unwrap_err().code, "EINVAL", "{invalid}");
        }
    }

    #[test]
    fn errors_do_not_echo_the_url() {
        for url in [
            "http://user:secret@x/",
            "ftp://user:secret@x/",
            "http://user:secret@x:bad/",
        ] {
            let message = parse(url).unwrap_err().message;
            assert!(!message.contains("secret"), "{message}");
        }
    }
}
