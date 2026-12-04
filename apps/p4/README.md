# p4

One Pi per person: a server on your machine with a worker per session, and the command `p4` that runs it, built on Chord
and Durable. p4 is the target API (`docs/target-api.md`) built clean beside p3; this is its base (the server, the
session workers, the command, the API plugins import) with the runner and control plugins, the things layer
(`plugins/things`: kinds, the things store and its access index, the workspace family, people and groups, and on the
page its components, the page host and the view order), the notes kind (`plugins/notes`), the coding tools
(`plugins/tools`: the agent's read, write, edit and bash as a kind with agents-only ticks), the machines
(`plugins/environments`: the machine interface, This device, the machine rule and picker), the sign-in plugin
(`plugins/sign-in`: sign-ins by token, never a cookie, and the owner link), the harness, the transcript
(`plugins/transcript`: a conversation on the session's worker, the transcript and the composer on the page), the pane
grid (`plugins/layout`), the page's chrome (`plugins/chrome`), the home app (`plugins/home`: a fresh Pi's home, the app
tiles and the first-start cards) and the host bridge (`plugins/host-bridge`: the page's side of the channel to the macOS
and Windows apps and the Radius shell that show it, [ERNDL-1474 Host bridge protocol v1: the spec every host
implements](https://linear.app/earendil/issue/ERNDL-1474)). The other built-in kinds and the apps come with their own
items. Node 26.3.1 or newer; the page needs a browser with the Navigation API (Chrome 102, Safari 26.2, Firefox 147 or
newer), and says so in one without it.

## The command

```text
p4                 start the Pi's server in the background unless it runs; print its port (and, with a sign-in plugin,
                   an owner link)
p4 server          run the server in the foreground
p4 status          whether it runs: its port, pid, data directory, version, start time and session workers
p4 stop            stop it; returns once it is gone (after --wait seconds, at least 1, it kills it and the workers it names)
p4 restart         stop, then start in the background
p4 apply           build the plugins changed since the start or the last apply, roll them out, and name the
                   base files changed since the start ("restart needed": `p4 restart` applies them)
p4 list            the Pis on this machine and their state
```

A Pi is its data directory: `~/.pi/p4/<name>` for `--pi <name>`. Without an option it is the default Pi, named
`default` (`~/.pi/p4/default`), on port 8799 (p3's default Pi uses 8789: both run side by side). `--dir <path>` is a
Pi in any directory whose path is short enough for its sockets (a socket path holds at most 108 bytes on Linux and
Android, 103 on macOS; the longest is `<data directory>/supervisor.sock`, so a data directory's path has at most 92
bytes, 87 on macOS), and whose parent is the owner's or root's and not writable by every user without the sticky bit;
another is refused at the start (only that parent is checked, no ancestor above it: ERNDL-1059). Every Pi but the
default takes a free port at its first start and keeps it (`pi.json`). `--port <n>` names the port for one start.

A session that names no folder works in `~/p4-work/<Pi's id>/<session id>`, outside the data directory; each Pi on the
machine has its own folder there.

The command talks to its Pi's server over a socket in the data directory (`server.sock`; the directory is private),
not over HTTP, and sends no token: the trust boundary is the OS user. Every process of the owner's user may stop or
apply (the owner's programs, plugins, an agent's tools); no other user can. This holds on POSIX systems (Linux, macOS,
Android) only: p4 does not run on Windows yet, where the socket would be a named pipe every local user can reach
(ERNDL-1059).

A stop that has to kill a server that does not stop kills the session workers its status names. A server that does not
answer at all names none: its workers end once it is gone, unless they are stuck too.

The background server runs under a supervisor that starts it again after a crash (a server whose store failed exits
with an error for that); what it prints is in `<data directory>/logs/server.log`.

## Session workers

A session's worker starts when someone holds an object on it and the route admits them: the server's own code always,
anyone else only while the session's agent thing lets them in (`SessionAccess`, declared by the base, served by the
harness plugin; target-api.md §9). A worker never reaches another session's worker. The runner plugin forks one
process per session, stops it after its idle time, and fails a session whose worker crashed (or lost its link) until a
retry or an apply; a stopped session stays stopped until a retry, an apply included.

## Plugins

A plugin imports p4 only through its API: `@earendil-works/p4/v1` (every host kind), `/v1/server`, `/v1/worker`,
`/v1/web`; a web facet also the page's host packages, at p4's versions (`docs/target-api.md` §2, "Host packages"); its
own tests also `/v1/testing` (`testPlugin`: one facet built as production builds it, on a host of its own; `testServer`:
the real server with the built-in plugins and the plugins under test, workers as processes, clients signed in as any
principal the test names; `workerScripts`: a root's worker scripts as a Pi builds them, for a runner's or a wrap's
tests; `openPage`: a page test's server and headless browser, signed in as a person). The package ships the API's types
and source, and the host packages' types, so a plugin outside this repository type-checks against an installed p4 and
runs its tests against it. `p4 apply` loads a changed plugin. An edit of the base (`src/`, the API's modules
included) is never loaded live: the apply names its files as restart needed (a checkout's bases are recorded at the
first apply; a release records none, its code changes by an upgrade).

## In the repository

- `docs/`: start at `docs/README.md`.
- `src/`: base code (a restart changes it), only what must exist before plugins load: the process entries (`bin.ts`,
  `server.ts`, `worker.ts`, `supervisor.ts`), the Pis and their data directories (`files.ts`), the sockets that are the
  locks and the command's channel (`local-socket.ts`), what p4 is (`app.ts`: its API, kinds and principals), and the
  API (`src/api/v1/`).
- `plugins/`: everything else, one directory per plugin (`runner`; `control`: the command's `apply` and the owner's
  `control.plugins`; `things`, `notes`, `tools`: the coding tools, `environments`: the machines, `sign-in`,
  `transcript`: a conversation and its page parts, `layout`: the pane grid; `chrome`: the page's frame; `home`: the home
  app; `host-bridge`: the page's side of the host bridge, with the shared fixture every host's tests load
  (`test/fixture/`); `harness`: the agent's runtime on a session's worker, Durable with the kinds' parts,
  `target-api.md` §6).
- `test/`: tests of the base and of the whole (the topology of hosts in one process, end to end against real
  processes, the command, the release, an apply after an edit of a copy's base), their harness (`topology.ts`,
  `support.ts`, `until.ts`, `copied.ts`, `mutate.ts`: the mutation check's runner) and the tests' plugins (`test/plugins/`); a plugin's own tests sit in its
  `test/` folder.
- `bench/`: the benches (`skeleton.ts`, `runner.ts`, `apply.ts`, `things.ts`, `environments.ts`, `harness.ts`), their result format and readings (`bench/support/`),
  their plugins (`bench/plugins/`) and `npm run bench:compare`, the A/B of a base ref against this checkout
  (`bench/compare/`); their tests in `bench/test/` (`npm run test:bench`).

From this directory, with Node 26.3.1 or newer: `npm run check`, `npm test`, `npm run bench:compare`
(`docs/performance.md`, "How to measure"); `node --conditions=source --disable-warning=ExperimentalWarning src/bin.ts
server --dir <path>` runs the server from source. A local release
(p4 built, packed and installed outside the repository as it would ship, then tested): from the repository root,
`npm run release:p4:local -- --out /tmp/p4-release --force [--bench]`; the command is then `/tmp/p4-release/p4`.
