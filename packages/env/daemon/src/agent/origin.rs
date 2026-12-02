//! Which pages may use the owner's access to a forward, judged by the request's `Origin`.
//!
//! Problem: Radius serves every machine's forwards below one domain (`fwd--<label>--<id>.<domain>`,
//! `pub--<label>--<id>.<domain>`), which is no public suffix, so all of them are one site. The owner's view cookie of
//! a forward is `SameSite=Lax`, which a browser sends with same-site requests: a page on anybody's public forward that
//! the owner opens can open a WebSocket to the owner's private forward, or post to it, and the browser adds the
//! cookie. Behind the proxy the local app sees `Host: localhost`, and dev servers rarely check `Origin`.
//!
//! So the owner's channels are refused when their `Origin` is a page the owner's access must not serve:
//!
//! - WebSockets: anything but the forward's own origin and the machine's other `fwd--` forwards (a front end on one
//!   port talking to a back end on another). Browsers send `Origin` with every WebSocket handshake.
//! - HTTP requests other than GET and HEAD: only other Radius pages (other machines, public forwards). Other sites
//!   stay allowed, because their cross-site requests carry no Lax cookie anyway and OAuth `form_post` callbacks and
//!   payment redirects legitimately post from them. GET and HEAD, which a top-level navigation makes, pass.
//!
//! Anonymous channels carry no credentials, so their `Origin` grants nothing and is not checked.

/// Where a request's `Origin` is, seen from the forward at `public_origin`.
#[derive(Debug, PartialEq)]
enum Source {
    /// The forward's own origin.
    Forward,
    /// Another `fwd--` forward of the same machine: a page only the owner reaches.
    Machine,
    /// Any other origin below Radius' forward domain.
    Radius,
    Elsewhere,
}

/// Whether the owner's channel of `kind` (`http` or `ws`) with `method` and the `Origin` headers `origins` may reach
/// the forward at `public_origin`.
pub fn admits<'a>(
    kind: &str,
    method: &str,
    mut origins: impl Iterator<Item = &'a str>,
    public_origin: &str,
) -> bool {
    origins.all(|origin| match (kind, source(origin, public_origin)) {
        (_, Source::Forward | Source::Machine) => true,
        ("ws", _) => false,
        (_, Source::Radius) => matches!(method, "GET" | "HEAD"),
        (_, Source::Elsewhere) => true,
    })
}

fn source(origin: &str, public_origin: &str) -> Source {
    if origin == public_origin {
        return Source::Forward;
    }
    // The forward's origin is `<scheme>://<fwd|pub>--<label>--<id>.<domain>`.
    let Some((scheme, host)) = public_origin.split_once("://") else {
        return Source::Elsewhere;
    };
    let Some((first, domain)) = host.split_once('.') else {
        return Source::Elsewhere;
    };
    let Some((other_scheme, other_host)) = origin.split_once("://") else {
        // `null`: a sandboxed page, a local file, a redirect across origins.
        return Source::Elsewhere;
    };
    let label = first.split("--").nth(1);
    let sibling = other_host
        .split_once('.')
        .filter(|(_, other_domain)| *other_domain == domain && other_scheme == scheme)
        .and_then(|(other_first, _)| other_first.strip_prefix("fwd--"))
        .and_then(|rest| rest.split_once("--"));
    match (label, sibling) {
        (Some(label), Some((other_label, id)))
            if other_label == label
                && !id.is_empty()
                && id.bytes().all(|byte| byte.is_ascii_alphanumeric()) =>
        {
            Source::Machine
        }
        _ if other_host == domain || other_host.ends_with(&format!(".{domain}")) => Source::Radius,
        _ => Source::Elsewhere,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const FORWARD: &str = "https://fwd--abc--x1.rdtun.example";

    #[test]
    fn tells_origins_apart() {
        assert_eq!(source(FORWARD, FORWARD), Source::Forward);
        assert_eq!(
            source("https://fwd--abc--y2.rdtun.example", FORWARD),
            Source::Machine
        );
        assert_eq!(
            source(
                "https://fwd--abc--y2.rdtun.example",
                "https://pub--abc--x1.rdtun.example"
            ),
            Source::Machine
        );
        for radius in [
            "https://pub--abc--y2.rdtun.example",
            "https://fwd--other--y2.rdtun.example",
            "https://abc.rdtun.example",
            "https://rdtun.example",
            "http://fwd--abc--y2.rdtun.example",
            "https://fwd--abc--.rdtun.example",
        ] {
            assert_eq!(source(radius, FORWARD), Source::Radius, "{radius}");
        }
        for elsewhere in [
            "https://example.com",
            "null",
            "https://rdtun.example.evil.com",
            "https://evilrdtun.example",
        ] {
            assert_eq!(source(elsewhere, FORWARD), Source::Elsewhere, "{elsewhere}");
        }
    }

    #[test]
    fn refuses_websockets_from_foreign_pages_and_posts_from_other_radius_pages() {
        let admits = |kind, method, origin: Option<&'static str>| {
            admits(kind, method, origin.into_iter(), FORWARD)
        };
        assert!(admits("ws", "GET", None));
        assert!(admits("ws", "GET", Some(FORWARD)));
        assert!(admits(
            "ws",
            "GET",
            Some("https://fwd--abc--y2.rdtun.example")
        ));
        assert!(!admits("ws", "GET", Some("https://example.com")));
        assert!(!admits(
            "ws",
            "GET",
            Some("https://pub--evil--z.rdtun.example")
        ));
        assert!(!admits("ws", "GET", Some("null")));
        assert!(admits("http", "POST", Some("https://accounts.example.com")));
        assert!(admits(
            "http",
            "GET",
            Some("https://pub--evil--z.rdtun.example")
        ));
        assert!(!admits(
            "http",
            "POST",
            Some("https://pub--evil--z.rdtun.example")
        ));
        assert!(!admits(
            "http",
            "OPTIONS",
            Some("https://pub--evil--z.rdtun.example")
        ));
        assert!(admits(
            "http",
            "POST",
            Some("https://fwd--abc--y2.rdtun.example")
        ));
    }
}
