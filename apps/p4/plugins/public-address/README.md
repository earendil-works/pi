# Public address

The host names this Pi answers on besides localhost. Pi's HTTP server refuses a request whose `Host` is neither a
loopback name nor a name a plugin allows (a guard against DNS rebinding), so a Pi behind a reverse proxy or a tunnel
(Caddy, nginx, a Cloudflare tunnel) needs the name the proxy forwards with (`p4.example.com`).

The plugin seeds one **Public address** at Pi. Its Settings list the host names: everyone at Viewer reads them, an
Admin of Pi adds, changes and removes them (a person in Settings, an agent with `pi__public_address__address__configure`;
a session's own agents only read them, `__config`). A change applies from the next request on. Changing or removing
the name the page is open on asks first: the page stops working. It says nothing about TLS, DNS or the forwarding:
those are the proxy's.
