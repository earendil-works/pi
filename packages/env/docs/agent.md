# pi-env agent

`pi-env agent` keeps a machine permanently reachable for its owner through Radius, without SSH: the same binary as
`pi-env serve`, run as a user service, connected outbound to the owner's Radius relay. Through it the owner's Pi (p2)
runs pi-env sessions on the machine, exactly as over SSH ([protocol.md](protocol.md)), and the machine's local HTTP
services are reachable as port forwards. In Radius such a machine is a server row of kind `env`.

## Commands

```text
pi-env install [--gateway URL] [--code CODE | --code-stdin] [--name NAME] [--state DIR] [--no-service]
               [--service-name NAME] [--managed-by NAME] [--take-over] [--force]
pi-env enroll [--gateway URL] [--code CODE | --code-stdin] [--name NAME] [--state DIR]
pi-env agent [--state DIR] [--managed-by NAME]
pi-env status [--state DIR]
pi-env uninstall [--state DIR] [--keep-state] [--keep-registration] [--force]
pi-env paths [--state DIR] [--json]
```

`pi-env` without a command, and a command with an unknown option, print these lines (stderr, exit code 2): an
installer learns from them whether this pi-env has an option (`--managed-by`, `--keep-registration`), whatever its
version.

`--state DIR` keeps every file of the agent in that one directory; without it they go to the platform's directories,
or stay in `~/.pi/env` on a machine enrolled there ("Files" below).

- `install` enrolls (below), copies the running binary to `<data>/bin/pi-env` (through a new file, so a running
  agent's binary is never written over), installs and starts the user service, and prints as its last stdout line
  `{"server_id", "organization_id", "public_origin", "service", "notes", "linger", "changed", "binary"}`: `service` is
  one of `systemd-user`, `launchd`, `schtasks`, `termux`, `app`, `none`; `notes` are what the owner should know (how to
  start the agent without a service, lingering that failed, an agent that was stopped and not started again), also printed
  to stderr; `linger` is whether systemd lingering is on (`null` without systemd, and when nothing changed);
  `changed` is `false` only when `install` changed nothing (below); `binary` is `replaced` or `kept`. `--no-service`
  skips the service (`service: "none"`); `--service-name` names the service (default `dev.pi.env` for launchd,
  `pi-env` elsewhere), for several agents on one machine and for tests. `install` first stops the service and any
  agent running with this state (and waits for it to exit), so the agent cannot write its old grant over a new one;
  then it enrolls, replaces the binary and starts the service again. With `--no-service` a stopped agent stays stopped
  (a note says so). If the enrollment fails, the previous service is started again.
  - The binary: the installed one is replaced only when there is none, when `agent.json` records no `version`, or
    when the running binary's version is newer: the release's dotted numbers compared, then, of one release, a build
    of CI's (`1.10.0-build.202612181130`: `PI_ENV_BUILD` at build time, the commit's time in UTC to the minute; what
    the Mac app and dl's pieces ship) after the release itself and the later build after the earlier one; any other
    suffix is ignored.
    An installed binary of the same or a newer version is kept, so two pi-envs on one machine (an app and a
    checkout) never replace each other's binary back and forth. `--force` always replaces it; a development
    checkout, which carries the release version, installs its build that way.
  - Nothing changes when the enrollment is kept (no code, the same gateway, credentials present), the binary is
    kept, `--name` is absent or the same, there is no `--force`, and the service `install` would set up (the same
    kind, `none` with `--no-service`, and the same name) is installed and `running`: then `install` neither stops nor
    restarts the agent, and prints `changed: false`, `binary: "kept"`, no `notes`. Running an installer again
    leaves the agent's sessions alone.
  - `--managed-by NAME` records who manages the agent's service (`managedBy`, "Managers" below). An install without
    it keeps the recorded value; a new value alone is recorded without a restart unless it changes the service kind.
    On an enrolled machine whose recorded manager (or none) isn't `NAME`, `install --managed-by NAME` refuses (exit 1,
    nothing changed, the message names the recorded manager) unless `--take-over` is given or it enrolls anew (a code,
    or the device flow with another gateway).
    `install`, `enroll` and `uninstall` each hold `agent.lock` in the data directory for their whole run, so no other
    one changes the enrollment between that check and the install.
- `enroll` only enrolls, and prints the same JSON without `service`, `notes` and `linger`. It refuses to enroll anew
  while an agent runs with this state; `install` restarts the agent instead.
- `agent` runs the relay host in the foreground: what the service runs. With `--managed-by NAME` it logs why and exits
  0 when the enrollment's manager isn't `NAME` (rule 4 in "Managers"). A stop (SIGTERM, SIGINT, SIGHUP) exits 0, also
  while it starts; exiting to be started again with a new enrollment exits 1.
- `status` prints `{enrolled, dataDir, stateDir, serverId, organizationId, principalId, gateway, name, publicOrigin,
  service: {kind, name, state}, relay, managedBy, version}` (each `null` when unknown), where `managedBy` and
  `version` are what `agent.json` records, and `service.state` is `running`, `stopped`, `not_installed` or `unknown` and `relay` is what the
  agent of the current enrollment (its `serverId`; a new grant clears it) last wrote to `status.json` (`{relay: "connecting"|"connected"|"retrying"|"revoked"|"stopped", error?, pid,
  serverId, updatedAt}`). An agent writes `stopped`, with the reason (`signal 15`, ...), when it exits.
- `uninstall` unregisters the machine, then stops and removes the service (an app's only stops) and, unless `--keep-state`, the data and
  state directories, and prints `{"uninstalled": true, "stateRemoved", "unregistered"}`. To unregister, it stops the
  agent (so it cannot refresh its token meanwhile) and revokes its own grant (RFC 7009):
  `POST <gateway>/v1/oauth/revoke` with `token=<refresh token>`, `client_id=pi-env`,
  `token_type_hint=refresh_token`; a 200 is done, and Radius signs the machine out, which removes it from the
  Machines view. `unregistered` is `false` without an enrollment with credentials and with `--keep-registration`,
  which skips this. A gateway that cannot be reached or answers anything but 200 fails the uninstall: nothing is
  removed, the service is started again (an agent started without one stays stopped), and the error names `--force`. With `--force` the uninstall goes on, and
  stderr says the machine stays listed at Radius (the owner removes it in Radius's Machines view).
- `paths` prints the data and state directories and the Tools folder (where a deployment over SSH puts pi-env on this
  machine), one `name  path` line each, or with `--json` `{data, state, tools}`. It changes nothing.

The gateway defaults to `https://radius.pi.dev`; `http://` gateways (then `ws://`) are for local development and tests
and only accepted for loopback hosts (`localhost`, 127.0.0.0/8, `[::1]`): `install`, `enroll` and `agent` refuse any
other, since bearer tokens and sessions would cross the network in plain text.

`https` gateways are reached over TLS (rustls with aws-lc-rs) with the hybrid post-quantum key exchange
X25519MLKEM768 when the gateway supports it, as Radius does: a session recorded over a classical key exchange could be
decrypted once that curve falls, and the connection carries the refresh token and every session's commands and files.
A TLS 1.3 gateway without it gets X25519 in the same round trip (rustls sends that share too); P-384 is preferred over
X25519 and P-256 only when a gateway asks for another group or speaks TLS 1.2.

## Managers

`managedBy` in `agent.json` names who manages the agent's service: none (installed by hand or by the pi.dev
installer), `pi-roam` (a Pi Roam server run from the command line) or `app:<id>` (an app; on macOS its bundle id).

1. A manager runs the service only while `managedBy` names it.
2. Nobody touches another manager's service.
3. Taking over is explicit: `install --managed-by <new> --take-over` keeps the enrollment and records the new
   manager; without `--take-over` the install refuses.
4. `agent --managed-by <manager>` exits 0 when another manager or nothing is enrolled.

An app's service (kind `app`, macOS only) is a LaunchAgent in the app's bundle. The app keeps it registered; it runs
the app's executable, which execs `<data>/bin/pi-env agent --managed-by app:<id>`, so macOS's privacy system counts
the agent as the app, and by rule 4 it runs only while the enrollment names the app. pi-env only starts and stops it:

- `install` with an app's manager records `service: {kind: "app", name: <label>}` and writes no plist. The label comes
  from `--service-name`, or the recorded one when the manager stays the same app. `--no-service` refuses an app's
  manager and drops a recorded one, as `uninstall --keep-state` does: the always registered job would start an agent.
  Elsewhere than on macOS an app's manager is refused.
- Start: `launchctl kickstart -k gui/<uid>/<label>` when the job is loaded; when it isn't, the agent starts once the
  app registers it. `kickstart` waits until the job's `ThrottleInterval` (10 s by default) since its last start has
  passed. When the start fails, `agent.json` names the previous manager and service again, and that service runs.
- Stop: `launchctl kill SIGTERM`, and the agent's pid when `status.json` reports it running and the process is
  `pi-env`. The agent exits 0, which `KeepAlive` (`SuccessfulExit: false`) doesn't restart.
- `status` reads `launchctl print gui/<uid>/<label>` (`unknown` when that fails otherwise than for a job that isn't
  loaded); `uninstall` only stops it.
- Changing the manager to an app's removes pi-env's own service (`bootout`, plist deleted) and fails when its job
  stays loaded; changing it back installs pi-env's own again and leaves the app's job to the app.

## Enrollment

- With a code (`--code`, or `--code-stdin`, which reads it from stdin so it stays out of process lists): the agent
  generates a lowercase UUIDv4 server ID and redeems the code at `POST <gateway>/v1/oauth/token` with
  `grant_type=urn:radius:params:oauth:grant-type:enrollment_code`, `client_id=pi-env`, `code`, `server_id` and the
  optional `name`.
- Without a code: the device flow. `POST <gateway>/v1/oauth/device` with `client_id=pi-env`,
  `scope=host offline_access` and `server_id`; the verification URL and the user code go to stderr; the agent polls the
  token endpoint with the device-code grant at the given interval (`slow_down` adds 5 s) until the owner approves or
  the code expires.
- The token response must carry `organization_id`, `principal_id` (the owner) and a refresh token; `server_id` and
  `public_origin` are taken when present.
- An enrolled state is kept: without `--code`, `install` and `enroll` reuse its server ID and credentials (a `--name`
  updates the name). A different `--gateway` without a code runs the device flow, which always uses a new server ID.
- A code always enrolls anew, first with the state's server ID (when enrolled with this gateway), else a new one.
  Radius has two kinds of codes, and the agent follows its answers (the code stays usable after either refusal):
  - An ordinary code enrolls new machines only and refuses a known ID with 400 `server_id_claimed`: the agent redeems
    it again with a new server ID, so the machine becomes a new one (stderr says that the server ID changed).
  - A re-enroll code is bound to one machine and refuses another ID with 400 `server_id_mismatch` and the bound
    `server_id`: the agent redeems it again with that ID. Its success revokes the machine's earlier grants.

## Files

Where they go is the platform's convention, as for every Pi tool ([paths.md](paths.md)); `pi-env paths` prints it.

| directory | macOS | Linux, Android | Windows |
|---|---|---|---|
| data | `~/Library/Application Support/Pi/env` | `~/.local/share/pi/env` | `%LOCALAPPDATA%\Pi\env` |
| state | `~/Library/Logs/Pi/env` | `~/.local/state/pi/env` | `%LOCALAPPDATA%\Pi\logs\env` |

`--state DIR` puts both in `DIR`, and the service then runs the agent with `--state DIR`. Both directories have mode
0700. Every file is written atomically (a temporary file renamed over it).

| file | directory | content |
|---|---|---|
| `agent.json` | data | `{gateway, serverId, organizationId, principalId, publicOrigin, name, service: {kind, name}, managedBy?, version?}`: `managedBy` who manages the agent's service (`install --managed-by`, "Managers"), `version` the version of `bin/pi-env` |
| `credentials.json` | data | `{access_token, refresh_token, expires_at}` (milliseconds since the epoch), mode 0600 |
| `forwards.json` | data | `{forwards: [{id, port, name?, public?, tag?}]}` |
| `bin/pi-env` | data | the installed binary the service runs |
| `task.xml` | data | Windows only: the scheduled task's definition |
| `agent.lock` | data | held by `install`, `enroll` and `uninstall` while they run |
| `status.json` | state | the relay state the running agent reports (see `status`) |
| `agent.log` | state | the agent's log, moved to `agent.log.1` at 1 MiB (one generation kept) |

On Linux and Android pi-env reads no `XDG_*` variable: every command must find the enrollment, whether it runs from
a login shell, a plain `ssh host command` (how p2 runs `status` and `install`), cron or a service manager, and each of
those sets the variables differently, if at all. Following them would let one shell enroll the machine a second time
and another's `uninstall` remove nothing. An `XDG_DATA_HOME` or `XDG_STATE_HOME` that would put the directories
elsewhere is named in a warning (stderr; the agent's log for the agent). macOS reads no variable, and Windows'
`%LOCALAPPDATA%` is the user's own, the same in every process.

A machine enrolled before these directories, with `~/.pi/env/agent.json` (Windows `%USERPROFILE%\.pi\env`), keeps
that place: without `--state` pi-env uses `~/.pi/env` as if `--state ~/.pi/env` were given (every file in it, and
the service keeps passing `--state`), and `pi-env paths` prints it for both directories. Only machines enrolled anew
use the platform's directories. An enrollment in the platform's data directory comes first: a machine enrolled there
keeps it when an older pi-env later writes `~/.pi/env/agent.json`, so its service never switches to another
enrollment at a restart. pi-env binaries deployed over SSH to `~/.pi/mobile/tools` stay there; a deployment
puts the next one in the Tools folder.

## Relay host

The agent ports the host side of p2's brain (`apps/p2/plugins/radius/brain.ts`) to Rust, with the relay protocol of
Radius (`packages/gateway/src/servers/protocol.ts`).

- It connects `wss://<gateway>/v1/servers/<serverId>/connect?replace=1&name=<name>` with `Authorization: Bearer
  <access token>`, offering only `pi-server.host.v5`. The name is the configured one, else the host name.
- Heartbeat: a `ping` after 20 s without any message from the relay, the connection counts as lost after 60 s
  (wall-clock time, so a sleep is noticed at once). Reconnects back off from 1 s, doubling, to 30 s.
- Replacement: a host closed with 1012 "Server host replaced" was replaced by another agent with the same server ID;
  it reconnects without `replace`, so the relay answers 409 until the other one is gone, and replaces again once it
  is connected.
- Tokens: the access token is refreshed (`grant_type=refresh_token`) when it expires within 5 minutes, and after the
  gateway answered 401 for it; a returned refresh token replaces the stored one. A refresh refused with 400 or 401
  means the machine was removed (after Remove, the host connect answers 401 `invalid_token` and the refresh
  `invalid_grant`): the agent logs it, reports `revoked`, and tries again every 5 minutes. A failed
  refresh of a token that is still valid keeps using it, and so does a caller while another one refreshes. Before it
  refreshes, the agent checks that `credentials.json` still holds the refresh token it loaded: if not, the machine was
  enrolled again, and the agent exits (the service starts it again with the new state) instead of writing its old
  grant over the new one.
- The owner is `{kind: "user", id: principalId, organization_id: organizationId}`.
- When the host socket is lost, every channel ends with it, as the relay fails them.

`connection_open` is handled as follows:

| channel | handling |
|---|---|
| `ws`, no `forward`, no `request`, no `public_origin`, the owner (a Pi client's channel) | env channel (below) |
| `http` or `ws` with `forward`, the owner or anonymous | forward proxy (below), with its origin checks and visitor limits |
| `http`, no `forward`, the owner | 404 `text/plain` "This machine runs pi-env without Pi." |
| anything else (a browser's WebSocket to the machine's own origin, members, service accounts, anonymous without forward, `stream`) | `connection_close` 1008 |

A browser's WebSocket to the machine's own origin carries `request` and `public_origin`; it is never an env channel,
so a page on that site with the owner's cookie cannot reach the machine's sessions.

### Env channels

The agent opens the channel's socket, `/v1/servers/<serverId>/channels/<connection_id>` with subprotocol
`pi-server.channel.v1` and the bearer token (retried once with a refreshed token after a 401; a failure is answered
with `connection_close` 1011, so the relay fails the client's upgrade at once). The client's first message must be the
text head `{"type":"pi-env","token":"<1 to 64 lowercase hex digits>"}` within 30 s; the agent answers with the binary
message `PI-ENV <token>\n` and then runs one session exactly as `serve` does over stdio: client binary messages are
its input, each output frame goes out as one binary message. A missing or invalid head, or a text message after it,
closes the channel with 1008. When the channel ends (or sends nothing for 30 s), everything the session started is
killed, as on the end of stdin. Stopping the agent (SIGTERM, SIGINT, SIGHUP) kills the commands of every session.
Sessions are independent; each runs on threads of its own, as `serve` does (no async runtime).

Env channel sessions have the operations `forwards`, `forwardSet` and `forwardRemove` ([protocol.md](protocol.md),
"Forwards"), and `hello.features` lists `forwards`. Their `hello.exe` names the agent's binary (the service runs
`<data>/bin/pi-env`), which a client runs with `process` to start `pi-env http` ([http.md](http.md)).

### Forward proxy

A channel naming a forward goes to `localhost:<port>` of that forward (127.0.0.1 first, then ::1), as p2's
`#openForward` does:

- An unknown forward answers 404 "This port forward does not exist (any more)." (HTTP) or is refused with 1008
  (WebSocket). An anonymous channel (no principal, from the public `pub--` origin) reaches only forwards marked public;
  others look unknown.
- Anonymous visitors get at most 8 WebSocket channels and 32 HTTP requests at a time (`src/agent/visitors.rs`): Radius
  serves a machine 32 WebSocket clients and 128 HTTP requests, the owner's included, so visitors cannot take them all.
  Beyond that, a WebSocket is refused with 1008, which frees the relay's slot, and a request answers 503. The owner's
  channels are not counted. When a forward is removed, moves to another port or stops being public, its visitors'
  channels end at once (`connection_close` 1008), WebSockets and requests in flight alike; the owner's stay.
- The owner's channels are refused when their `Origin` is a page that must not use the owner's access
  (`src/agent/origin.rs`). All forward origins of all machines share one domain, which is no public suffix, so a page on
  anybody's forward is same-site with the owner's and the browser sends the owner's `SameSite=Lax` view cookie with
  its requests. A WebSocket whose `Origin` is neither the forward's own origin nor another `fwd--` forward of this
  machine is refused with 1008 (the client's upgrade gets 403). A request other than GET and HEAD whose `Origin` is
  another Radius page (another machine's forward, any `pub--` forward) answers 403 "This page may not send requests to
  this port forward."; other sites may still post (OAuth `form_post` callbacks, payment redirects), since their
  cross-site requests carry no Lax cookie anyway. Anonymous channels carry no credentials and are not checked.
- `Host` is `localhost:<port>`; an `Origin` equal to the forward's public origin becomes `http://localhost:<port>`;
  `X-Forwarded-Host` and `X-Forwarded-Proto` name the public origin. Hop-by-hop headers and the client address
  headers `Forwarded`, `X-Forwarded-For` and `X-Real-IP` are dropped.
- A request head that cannot be written as is (a method that is not capital letters, a path or header name with
  anything but visible ASCII, a header value with CR, LF or NUL, a malformed or conflicting `Content-Length`) answers
  400 (HTTP) or is refused with 1008 (WebSocket).
- HTTP: one HTTP/1.1 request with `Connection: close`. A request with `Content-Length` keeps it and gets at most that
  many body bytes; one without is chunked, except GET and HEAD, which have no body then. A body that breaks its framing
  (more than `Content-Length`, an end before it, any body of a GET or HEAD without one) ends the channel: nothing of it
  reaches the local server as a request of its own. Request body bytes are credited to the relay once written to the local server; response body bytes
  are sent in frames of at most 256 KiB, never more than the relay's window unacknowledged. A `Location` starting with
  `http://localhost:<port>` or `http://127.0.0.1:<port>` (followed by nothing, `/` or `?`) points at the public origin.
  Nothing listening, or a failure before the response head, answers 502 "Nothing is listening on port N of this
  machine."; a failure after it ends the channel with `connection_close`. A response head Radius would refuse answers
  502 "The server on port N of this machine answered with a response that cannot be passed on.": a status outside
  200–599 (101, 999), or a `response` control message over 15 KiB (Radius closes the host socket, and with it every
  channel and every session's commands, for one over its 16 KiB `maxControlMessageBytes`). So nothing a local app
  answers, nor anything a visitor makes it answer, can cost the machine its connection.
- WebSocket: the local socket is opened first, offered the client's first subprotocol only, with a 10 s timeout through
  the handshake (the connection belongs to the channel from the start, so an ended channel cuts it); then the channel
  socket. Either failing is refused with 1011. Messages pass unchanged both ways, and a close passes on with its code.
  The local server's handshake answer stays with the agent; none of it reaches the host socket.

Backpressure: each socket's writers block while its TCP connection does not take more, so a slow relay or client slows
the local source instead of growing the agent's memory. See `src/agent/ws.rs` for how a reader waits without holding
the socket's lock.

## Services

| system | service | validated |
|---|---|---|
| Linux | systemd user unit `~/.config/systemd/user/<name>.service` running `<data>/bin/pi-env agent` (`Restart=always`, `RestartSec=2`), `daemon-reload`, `enable`, `restart`; then `loginctl enable-linger $USER`, with a warning when that fails. Without a user systemd (`systemctl --user show-environment` fails): `none`, with `nohup` and crontab `@reboot` instructions | compiles (clippy for aarch64 and x86_64 musl); not run |
| macOS | LaunchAgent `~/Library/LaunchAgents/<label>.plist` (`RunAtLoad`, `KeepAlive`, `ThrottleInterval` 5), `launchctl bootout` then `bootstrap` in `gui/$UID`, else `user/$UID` (no GUI session, as over SSH) | yes: `test/agent-launchd.test.ts` |
| macOS, managed by an app | the app's LaunchAgent (kind `app`, "Managers") | yes: `test/agent-launchd.test.ts`, with a stand-in for the app's job |
| Windows | scheduled task `<name>` at logon of the current user (`InteractiveToken`, no time limit, restart on failure every minute), created from UTF-16 task XML with `schtasks /Create /XML`, started with `schtasks /Run` | **unvalidated**: compiles (clippy for x86_64-pc-windows-msvc); a console window may show while the agent runs |
| Android (Termux) | `~/.termux/boot/<name>` (needs the Termux:Boot app) and a start now, detached; no restart after a crash | **unvalidated**: compiles (clippy for aarch64-linux-android) |

Login environment (POSIX): a service starts with a bare environment (launchd's PATH is `/usr/bin:/bin:/usr/sbin:/sbin`).
At startup, before any other thread, the agent runs `$SHELL -l -c 'env -0'` (the shell from `SHELL`, else the password
database, else `/bin/sh`; stdin from `/dev/null`) and takes that environment as its own, so commands see the PATH an
SSH login gives. It reads until the output ends, or 200 ms after the shell exited (a background job the login files
started may hold the output open), or 10 s at most. Without a result it keeps its own environment and logs why. It does
this on every start, whether or not a service started it, so changes to the login files apply at the next start.

## Deviations from the v1 spec

- Enrollment with a code follows Radius' re-enrollment answers (`server_id_claimed`, `server_id_mismatch`; see
  "Enrollment") instead of always using a new server ID.
- `install --service-name NAME` is an addition: tests need a label of their own, and it allows several agents per user.
  `agent.json` records the service (`service: {kind, name}`) so `status` and `uninstall` find it.
- Forward URLs have no trailing slash (p2's own forward views add one).
- `forwards` items always carry `public` (a boolean); `url` and `publicUrl` are absent while the machine's origin is
  unknown.
- The login environment is captured on every POSIX start of `agent`, not only under a service.

## Development

`npm run build:daemon` builds `daemon/target/debug/pi-env`. The agent tests use a fake Radius
(`test/fixtures/agent-relay.ts`: the OAuth endpoints, the host protocol v5 with channel sockets and HTTP credit) and run
pi-env sessions through it with `Connection` and a small bridge (`test/fixtures/agent-bridge.ts`):

```sh
npx vitest --run test/agent.test.ts
PI_ENV_TEST_LAUNCHD=1 npx vitest --run test/agent-launchd.test.ts   # macOS: loads and removes real LaunchAgents
```

The LaunchAgent test is opt-in because it registers jobs in the user's launchd domain (macOS announces it as a new
background item). The agent tests are skipped on Windows. Cross-checking other targets from macOS needs a C compiler
for AWS-LC (aws-lc-rs, rustls' cryptography), for example `zig cc -target <triple>` as `CC_<target>`.
