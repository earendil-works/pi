# pi-env http

`pi-env http` makes HTTP requests from the machine it runs on, for a client on another machine. A client (Pi Roam)
reaches a machine through a pi-env connection, but some servers are reachable only from that machine: a server on its
`localhost`, or one inside a VPN the machine is on. Through `pi-env http`, the client's requests leave from the machine
and reach those servers as a program running there would.

Example: Pi Roam runs on a laptop; the machine `gpu` is inside a company VPN; an MCP server is at
`https://mcp.corp.internal/mcp`. The laptop can't resolve that name. Pi Roam starts `pi-env http` on `gpu` through its
existing pi-env connection and sends `POST https://mcp.corp.internal/mcp` to it; the request leaves from `gpu`, inside
the VPN, and the response comes back over the same connection.

It is a generic carrier: it knows HTTP, not MCP or any other protocol on top of it. Pi Roam's first user is MCP servers
named by URL in `mcp.json` files, with their OAuth sign-in; others (model providers only the machine reaches, fetching
internal documents) can use the same.

## Why a mode, not an operation

`pi-env http` is a second mode of the same binary, like `pi-env hold`, not an operation of `pi-env serve`:

- The protocol of `serve` and the agent's sessions stays as it is; a client that never uses HTTP pays nothing.
- The client starts it through the existing `process` operation ([protocol.md](protocol.md)), so it works over every
  connection that has `process`: SSH, a Radius machine's agent, a sandbox.
- Its threads, sockets and memory are a process of their own, which `process` kills with the connection.
- It adds no authority: anyone who may run `process` on the machine can already run `curl` there.

## Starting it

```text
pi-env http --token <hex>
```

It speaks the wire protocol of [protocol.md](protocol.md) on stdin and stdout: the sync line `PI-ENV <token>\n`, the
same frames, cancellation and liveness (pings every 5 s; it exits 30 s after receiving nothing, or when stdin ends).
`serve`, the agent's sessions and this mode share that code (`daemon/src/link.rs`). Only `hello`, `http` and
`httpCredit` exist; any other operation fails with `EINVAL`. Its `hello` lists `features: ["http"]`. stderr is diagnostic text.

The client finds the binary through `hello`, which reports `exe`, the full path of the running binary, in every mode.
Over SSH the client knows the path it deployed to; on a Radius machine the agent's binary was installed by its owner
(`install` copies it to `<data>/bin/pi-env`), so the client asks.

## Operations

`http { method, url, headers, timeoutMs? }` with the request body as the payload (none: empty) sends one request.

- `url` is an absolute `http` or `https` URL with an ASCII host and a percent-encoded path, as the `URL` class writes
  it; credentials in it (`user@`) are refused (they belong in headers) and the fragment is dropped. Error messages
  never repeat the URL, nor a proxy variable's value: either may carry credentials. Plain `http` goes
  to any host: the caller chose it. (The agent's own gateway connections allow `http` only to loopback; that rule is
  the gateway's, not this mode's.)
- `method` and header names are token characters, header values carry no CR, LF or NUL; anything else is `EINVAL`.
- `headers` is a list of `[name, value]` pairs, sent as given, in order. The mode adds `Host` and `Content-Length`
  when absent (`Content-Length` for a body, or for `POST`, `PUT` and `PATCH` without one, as Node does). A given
  `Content-Length` that is not the payload's length, and any `Transfer-Encoding`, are `EINVAL`: the body comes whole.
  It adds no `Accept-Encoding`, so a server sends what the caller asked for, and the mode never decompresses.
- `timeoutMs` is one deadline for everything up to the final response head: the wait for the name, the connect, the
  proxy's tunnel, the TLS handshake, sending the request, and the head with any interim responses before it (default
  30 000). A head that drips in, or interim responses without end, end at the deadline too, with `ETIMEDOUT`. A value
  that is not a positive number, or too large for the system's clock, is `EINVAL`. The body has no limit of its own.
  Cancelling the request (type 5) aborts it at any point with `aborted`, closing its socket, also while the body
  arrives.
- Redirects are not followed: a `3xx` is a response like any other.

While it runs, the request gets events:

1. `{ kind: "head", status, headers }` once, `headers` a list of `[name, value]` pairs as received (names in their case,
   repeated names kept apart, `Set-Cookie` included). Interim `1xx` responses other than `101` are skipped.
2. `{ kind: "body" }` events whose payload is the next bytes of the body (at most 256 KiB each), as received after
   removing the transfer framing (chunked, by length, or until the server closes; a chunk size line or one trailer of
   at most 8 KiB, trailers of at most 64 KiB); nothing else is changed.

Body events flow within a **window**: a request may send 1 MiB of body bytes, and more only as the client grants
them with `httpCredit { target, bytes }` (`target` the `http` request's id), answered `{}` at once and in arrival
order, as `processWrite` is (`EBADF` once the request has finished, which a client ignores). The client grants bytes
as its reader takes them, so a body nobody reads stops at the window, on the machine, instead of filling the client's
memory; the server then waits as for a full pipe. Body events also wait while more than 4 MiB of output is unsent
over the link.

The result `{}` says the body is complete. Errors use Node's codes: `ENOTFOUND` (the name does not resolve),
`ECONNREFUSED`, `ECONNRESET` (also a server that closed before its response was whole), `ETIMEDOUT` (the deadline), `EPROTO` (an
invalid response, or a proxy that refused the tunnel), `aborted` (cancelled), and others of the socket by their kind
(`EHOSTUNREACH`, `ENETUNREACH`, `EPIPE`, ...). A TLS failure is `ERR_TLS_CERT_ALTNAME_INVALID` (the certificate names
another host), `UNABLE_TO_VERIFY_LEAF_SIGNATURE` (no trusted issuer) or `EPROTO`, with the reason in `message`.

A request body comes whole in the payload, so it is at most a frame's size less its JSON (about 16 MiB). Streamed
request bodies are a later addition (`httpWrite`, `httpEnd`, as `processWrite` and `processCloseStdin`) when a caller
needs one.

## Connections

- **HTTP/1.1** only (offered as ALPN `http/1.1`), over TCP, with TLS for `https`. At most 64 requests run at once;
  later ones wait for a free place (the wait does not count against `timeoutMs`). A request's threads end with it,
  except the one resolving the name and connecting, which cannot be interrupted: a stopped request stops waiting for
  it, and it ends once the system's resolver or the current connect attempt returns, trying no further address.
- **Reuse:** after a response that is HTTP/1.1, framed by length or chunks, and has `Connection: close` on neither side,
  the connection is kept per origin (and proxy) for 30 s, or for the server's `Keep-Alive: timeout` less a second when
  that is shorter, at most 64 connections in all. A sequence of requests to one server (an MCP session) pays for one
  TLS handshake. Before reuse, the mode checks that the server has not closed the connection (nothing to read, not
  even its end); a request whose kept connection fails anyway is not retried. Idle connections past their time are
  closed every 5 s, also when no request comes.
- **Certificates:** the operating system's trust store, read through `rustls-native-certs` (macOS' keychains with
  their trust settings, Windows' certificate store, the Linux distribution's CA bundle; `SSL_CERT_FILE` and
  `SSL_CERT_DIR` replace it), so a company's own CA that the machine trusts is trusted. Mozilla's roots are used only
  when the store holds no certificate at all (a minimal container). The key exchange prefers X25519MLKEM768, as the
  agent's gateway connections do. There is no revocation check.
- **Proxies:** loopback hosts (`localhost`, 127.0.0.0/8, `::1`) always go direct, whatever the variables say: a proxy
  elsewhere cannot reach this machine's `localhost`, and must not see the requests (and their tokens) sent there.
  Other hosts take the proxies of the mode's environment, as `curl` reads them: `https_proxy` for `https` URLs, `http_proxy` for
  `http` URLs (the lower-case name first, then the upper-case one; an empty value is unset), no `ALL_PROXY`.
  `https` goes through `CONNECT`, `http` in absolute form. A proxy is `[http://][user:password@]host[:port]`, port
  1080 when none is given (as curl); credentials are sent as `Proxy-Authorization: Basic`. Only `http://` proxies are
  supported: another scheme (`https://`, `socks5://`) fails the requests that would use it with `EINVAL`, naming the
  variable but not its value. `no_proxy`
  (either case) lists hosts that go direct, separated by commas or spaces: `*` for all, a name for itself and the names
  below it (a leading `.` is ignored), an IP address, or a range (`10.0.0.0/8`, `fd00::/8`). The client passes the
  environment the machine's own programs get (`process` with `inheritEnv`).
- **Limits:** a response head of at most 64 KiB and 256 headers (the readers of `daemon/src/http1.rs`, shared with the
  agent).

## Code

- Rust: `daemon/src/http/`: `mod.rs` (the mode: frames, the 64 places, `httpCredit`), `request.rs` (one request),
  `connections.rs` (connecting, TLS, the idle connections), `credit.rs` (the body window), `cancel.rs` (cancel and
  the deadline), `proxy.rs`, `url.rs`. It shares the HTTP/1.1 head and body
  readers (`daemon/src/http1.rs`) and TCP and TLS connect (`daemon/src/net.rs`) with the agent.
- TypeScript: `src/http.ts`, exported from the package.
  - `connectionFetch(connection, options)` is what a client normally uses: a `ConnectionFetch` with a standard
    `fetch(input, init)` whose requests leave from the connection's machine, and `close()`. It starts `pi-env http` at
    the first request, and starts it again for the next request after the program ended or a request failed as lost
    (the connection starts its daemon again as for every request). A request that failed is never sent again: its
    outcome is the caller's to judge. `close()` ends the program; later requests fail.
  - `openHttp(connection, options)` is the level below: it starts the mode once, through `openProcess` (the binary
    `hello` names as `exe`, `inheritEnv`, `options.env` added), and opens a second `Connection` over the program's
    stdin and stdout (the `transport` option), so requests, events, cancellation and the lost-connection rules are the
    ones `serve` has. Its `MachineHttp` has `fetch`, `close()`, and `ended`, which settles once the program has ended;
    after that its requests fail as on a lost connection (`{ code: "unknown", lost: true }`).
  - `fetch` behaves as the standard one: the request body is read whole (an abort while it is read rejects at once);
    the response's body is a stream of the body events, which grants the window back as it is read, and cancelling
    it cancels the request, as does collecting a response whose body nobody took a reader of (as Node's `fetch`
    does; else it would hold one of the 64 places); `init.signal` aborts at any point, rejecting the fetch or failing the body's reader at once
    with the signal's reason. It follows redirects as `init.redirect` says (`follow`: at most 20, `301`/`302` after
    `POST` and `303` turn into `GET` without the body, a redirect to another origin drops `Authorization`,
    `Proxy-Authorization`, `Cookie` and `Host`; `manual`: the `3xx` response; `error`: a `TypeError`). The response
    has `url` and `redirected`; its `statusText` is empty. Failures before the head reject with the program's
    `RemoteError`.
  - A daemon without `exe` (released before it) or without the `process` feature fails with `not_supported`.

## Tests

- Rust (`daemon/src/http/tests.rs`, against local servers): responses by length, chunked and until close; the request
  as sent and headers kept in order and repeated; body events waiting for the reader and staying within the window;
  cancel before and after the head, also of a body framed by the connection's end; each error code (a name that does
  not resolve, a refused port, a timeout, an invalid response, a hang-up, a bad certificate and a wrong name); one
  deadline for a dripping head and endless interim responses, and out-of-range `timeoutMs`; proxies (`CONNECT` with
  credentials, absolute form, `no_proxy`, loopback always direct); reuse of an idle connection and not reusing a closed
  one; the mode's `hello` and its refusal of other operations. Unit tests for URLs, proxy settings (errors that do not
  echo credentials) and the bounds of chunked framing sit in their files; the test certificates are in
  `daemon/src/http/testdata/`.
- TypeScript (`test/http.test.ts`, against the debug daemon and local servers): `hello` reporting `exe`, a `POST` and a
  streamed SSE response, redirects, aborts before and during the body (also one framed by the connection's end, and
  while the request body is read), an unread response staying within its window, a response dropped unread being
  collected and its request cancelled (Node 22 and 24 catch a leak there that Node 26 hides: their V8 keeps a settled
  promise's value alive through resolvers the running request still holds), an error code, the program dying (requests
  fail as lost, the next `openHttp` works), a daemon without `exe`, and `connectionFetch` opening the program at the
  first request and again after it died, without resending.
