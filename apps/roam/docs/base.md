# The base

The base is `apps/roam/src/`: what must exist before plugins load. How workers run (`runner`) and the owner's `stop`
and `apply` (`control`) are plugins too.

## What runs where

```text
pages, clients    reach everything through the server (WebSocket /chord, a sign-in token)
      │
   server         one per Pi, host Server(): its store, HTTP, every server facet, the route to session workers
      │           one IPC link per worker; relays clients' holds and calls
session workers   one process per session, host Session({ session }): its own lock, store and worker facets
```

Beside them: the **supervisor** (restarts a crashed background server, 1 s doubled per crash in a row, at most 30 s:
`src/supervisor.ts`; one that asked for a restart at once; a start that dies before it serves, once one served, again
after 1, 2, 4, 8 and 16 s, then it gives up), the
**`pi-roam` command**, and **code-mode threads** inside a worker.

| `src/` | What |
| --- | --- |
| `start-check.ts` | whether a restart would start: a checkout's lockfile installed, the built files its bases load not older than their sources, its server's and workers' entries loading (`ServerRuntime.startCheck`) |
| `hand-over.ts` | a restart's helper: the process that stops the old server and starts the new one, started by the supervisor (below, "`pi-roam restart`") |
| `bin.ts`, `supervisor.ts` | the command (`start`, `server`, `status`, `stop`, `restart`, `apply`, `list`, `paths`, `config`, `login`, `logout`, `restore`) |
| `login-command.ts`, `terminal-menu.ts`, `terminal-qr.ts` | `pi-roam login` and `logout` over the plugins' commands; a choice by arrow keys and a QR code on a terminal |
| `stall-watch.ts` | `pi-roam server`'s watch on its own event loop: a check 5 s late or more is logged |
| `renamed-env.ts` | the environment variables people set, by their names before the rename to Pi Roam (`P4_RADIUS_GATEWAY`, ...): no longer read; each one set gives a warning line at `pi-roam server`'s start naming the `PI_ROAM_*` variable that took its place, its value never read |
| `local-socket.ts`, `local-pipe.ts` | `server.sock`, `supervisor.sock`: each a lock and the command's channel; the short link a socket path too long is bound and connected through (`socketAddress`, `shortLink`); on Windows each a named pipe whose holder proves itself (`local-pipe.ts`) |
| `files.ts` | a Pi's directories by kind (`PiDirs`: config, data, state, cache where the platform puts each, `piDirsOn`, or `--dir`'s one), private modes, the config folder's and plugin roots' checks (`checkConfigDir`, `checkPluginRoots`), the port a Pi picked (`<data>/port.json`), `openPrivateStore`, `writePrivate`, the staged data a start takes (`takeStaged`) |
| `config/` | the config reader (target §28): `openConfig` before the server starts, one publisher per declared file (`publisher.ts`: settle, generations, held values), each observation walking and reading every source (`observation.ts`, `walk.ts`, `trust.ts`, `formats.ts`, `os-policy.ts`), the watch plan on Chord's file watcher (`watch-plan.ts`), `pi.json`'s schemas and rules (`pi-config.ts`), what may be shown (`display.ts`), the declarations and `configFile` (`config-file.ts`, `/v1/server`), where a value came from (`config-origin.ts`) |
| `server.ts`, `worker.ts` | the bootstraps: socket or session lock, store, host, plugins, the route, `ServerRuntime`, `WorkerRuntime` |
| `app.ts` | `PiRoamPrincipal`, `callerKey`, `API`, `KINDS` (facet kinds and their host packages), the base's addresses (`SIGN_OUT_PATH`, `INVITE_PATH`, under `BASE_PREFIX`; `OLD_BASE_PREFIX`, where every base route is served too, `src/base-routes.ts`, `install.md`, "Open") |
| `things/` | the things layer: kinds, workspaces, people and groups, ticks, the World, lists, records bound to things, and the page's registries, view host and view order; the core facets `pi.things` on the server and the page ([things.md](things.md)) |
| `api/v1/shared/ids.ts`, `api/v1/testing/test-ids.ts` | the typed ids (`WorkspaceId`, `SessionId`, `ThingId`, keys, `KindName`, `EpochMs` with `epochNow`, `epochPlus`, `epochOf` and `NO_TIME`, `FolderPath`, `WorkspacePath`, `ViewId`, `PI_WORKSPACE`; target §2) and the tests' `ids` (`/v1/testing`) |
| `api/v1/shared/full-paths.ts` | full paths on a machine by its system's rules (POSIX's, Windows'), picked by a path's own spelling: the wire's patterns (`FULL_PATH_PATTERN`, a `TypedPath`'s; `PLACED_PATH_PATTERN`, a `FolderPath`'s: joined as its system joins one), taking a path apart and joining it, its folder, its names below a folder, its words from home, its segments in an address; the page, the server and the worker take paths apart alike |
| `placed-folder.ts` (`placedFolder`, `/v1/server`), `api/v1/shared/ids.ts` (`mintedFolder`) | the one minting point of a placed folder: a typed path as its machine spells it, through its environment (`canonicalPath`, a folder there), joined; `FolderPath`'s only cast is `mintedFolder`'s (also the base's home, and `/v1/testing`'s `ids.folder`, a test's stand-in that asks no machine: a test realpaths its folder first); `scripts/check-machine-paths.ts` holds the code to it |
| `shipped-docs.ts` (`SHIPPED_DOCS`, `statShippedDoc`, `readShippedDoc`, `/v1/server`) | the base's docs agents read, `pi:<topic>` (the docs plugin's tools): the overview `docs/pi-roam.md`, the plugin guides, the guides they link, the changelog (`pi:changelog`, `CHANGELOG.md`, listed with a summary of the list's own) and the references (`target-api`, `things`, `sessions` read by section only); each file in `package.json`'s `files`, read through the plugin-file reader at Pi Roam's own folder (a doc answered whole within a plugin text's bound, `PLUGIN_TEXT_MAX`; a section-only one read as large as it is, `readOwnFile`, its sections each within that bound; `readShippedDocAt` and the reader's `readPluginFileAt` give the text with the path it was read at, from one open); a topic not in the list reads nothing. A shipped doc stands alone: its relative links name shipped files only, the rest are repository addresses (`test/shipped-docs.test.ts`) |
| `applying.ts`, `apply-records.ts`, `base-code.ts`, `observed-plugins.ts`, `plugin-failures.ts` | the apply path, its record, base-change detection, the plugins view |
| `page-plugins.ts`, `page-plugins-server.ts`, `web/page-plugins.ts` | the owner's pages' reports of web facets that failed to load there, into the plugins view's failures |
| `page-errors.ts`, `page-errors-server.ts`, `page-errors-store.ts`, `web/page-errors.ts`, `api/v1/shared/report-sink.ts` | the errors signed-in people's pages hit while they run (render errors, uncaught errors and rejections, `reportError`): collected by the page's entry, mapped on the server to their plugins' files through the published scripts (Chord's `pagePosition`), kept in memory as the plugins view's `pageErrors` (target-api §21) |
| `links.ts`, `route-recovery.ts`, `closing-link.ts`, `current-workers.ts` | open links per sign-in; restarts held against an unsettled start; each session's current worker |
| `install.ts`, `codemode-worker.ts` | checkout or release layout, the worker's entry and V8 flags |
| `daemons.ts` | pi-env's daemons (`piEnvDaemons`, through `/v1/server` and `/v1/worker`): `PI_ROAM_PI_ENV_DAEMONS` (a directory laid out as pi-env's `bin/`), the only place when set (set but naming no directory, or empty, throws); else this machine's own is a checkout's cargo build (`npm run build:daemon` in `packages/env`: release, then debug), then the installed pi-env's `bin/`, which a release carries for every supported system. Another system's daemon (`for(system)`, an SSH host's once its system is detected) comes from the variable's directory when set, else the installed `bin/` (a checkout's build only for this machine's system). A daemon is a regular file, through valid links. Resolved at each call, so a facet's setup can read it |
| `api/v1/`, `web/` | the API (below); the page base ([page.md](page.md)): one slot, `PageRoot`, the chrome fills (a notice with the command line's repair, `no-root.tsx`, while none does), inside the page-level command scope (`PageCommandScope`); its page facet serves `PageRoot`, `Components`, `PageConnection`, `LinkBase` (the host bridge contributes a framing host's link base), and the commands' `Commands`, `KeyRules`, `CommandMenu` and `KeyLog`, and contributes `pi.follow-links`: one `click` listener on the document (`followLinks(base)`, `api/v1/web/links.ts`) moving the page in place at a plain click on a link to its own address (`ownAddress`, with `LinkBase` and `useLinkHref`, in the same file), the link base read at each click; and `pi.command-keys`: the one `keydown` listener on the window (`dispatchKeys`, `api/v1/web/key-dispatch.ts`; target-api §21, "Commands and keys"), the registries read at each press |
| `installable.ts`, `web/public/` | the installable app: the manifest, the Pi mark's icons and the service worker, served to anyone with the page's fonts and tokens (`pageAssets`, read once at the start: an edit applies with a restart, and no apply names it), the head's tags and the CSP they need; the prefix it lives under on Android is `src/api/v1/shared/app-prefix.ts` ([page.md](page.md), "Installable and offline") |

**Principals are identity only:** `{ kind: "person", person, name, signIn? }` (a `PersonId`), `{ kind: "worker",
session }` (a `SessionId`), `{ kind: "server" }`. A session worker's host address is `Session({ session })`. Every host
keys principals by `callerKey` (`person:<id>`, a `CallerKey`), the one writer of that text with the things layer's
`callerKeyOf`: a
person's phone and laptop are one caller. What someone may do, being the owner included, is data admissions read.
A link carries the name its sign-in had when it opened, until `ServerRuntime.nameLinks` gives the person's open links
another (the sign-in plugin does, for a rename): only the name can be changed so, no link closes, and the next call has
it, also in a session's worker (Chord's `host.updatePrincipal`, design §4). An object is shared by a person's devices
and outlives a rename, so its factory's `principal` may have an older name than the call's: write a name from
`ctx.principal`. In such an object's routine, and in a call that comes through another object's `self.get`,
`ctx.principal` is that object's, so its name may be old too.
The route to workers (`admitRoute`) lets the server in, never a worker, and a person by `SessionAccess`
([sessions.md](sessions.md)).

## The command, its sockets, a Pi's directories

- **A Pi's directories** (`files.ts`): config (`pi.json` and the other config files, read by the config reader and
  never written, target §28, the commands plugin's `keybindings.json` among them; the owner's plugin root; a logical
  path, never made real or made), data (stores,
  sign-ins, sockets, the port a Pi picked at its first start without a declared one, `port.json`:
  `ServerRuntime.dataDir`), state (the log: `stateDir`), cache (`cacheDir`), each where the platform puts that kind
  (`piDirsOn`: Apple's folders on macOS, the XDG base directories elsewhere; the config in `pi/server/<name>`, the rest
  in `pi/pis/<name>`), or one directory with `--dir`, and its plugin roots, resolved once (`PiDirs.plugins`): its
  config's, then the family folder's (`pi/plugins`); `--dir` its own alone. The server's roots are its root set
  (`root-set.ts`, `rootSetOf`, made from the device policy compiled before the start, `ServerOptions.policy`): the
  shipped roots (required), the device policy's folders of repositories (required), the plugin sources' root (each
  plugin's source and origin by its link, as the sources' list names it now), a test's own roots (required), then the
  owner's roots in order, in one stack ("owner"), so a plugin of one name loads from the Pi's own and the other is
  shadowed: listed apart, no problem (Chord's roots in a stack, `discovery.shadowed`: a row of its own, shadowed by the
  Pi's own row, or by its broken folder's path; a broken own copy keeps the name, its problem shown).
  Under the device policy's `ownFolder: false` neither owner root is made or discovered. `rootSet.sourceOf` and
  `problemSource` say where a plugin or a discovery problem comes from (shipped, the admin's, an owner's source, an
  owner's folder, a test's), by its listing root and link, never by its path. Since a plugin's root is a real path, a
  root that is the same folder as an earlier root of another sort (an owner's root linked to the device policy's
  folder) refuses the start, or the apply, naming both (`UntrustedFolder`); the owner's two roots at one folder are one
  stack's. A root moved between a listing and its judgement (`RootMoved`) refuses that discovery, what runs staying:
  its plugins would be judged under no root, with no layer or stack; the next apply lists it as it is. The roots a
  judgement resolved replace the installed discovery's only once that discovery is installed (`rootSet.adopt`): after a
  refused one, a projection over what runs (a preview's candidate check) still finds its plugins' roots.
  The layout is shared by every Pi tool and stated once in pi-env's `docs/paths.md`; its fixture
  `docs/platform-paths.json` pins `piDirsOn` (`test/files.test.ts`). On macOS no variable is read: the Mac app,
  started from Finder, would not see them. The supervisor's server opens the real paths the command resolved
  (`PI_ROAM_PI_DIRS`), also after a crash. A Pi in `~/.pi/p4/<name>` is moved into this layout by hand (README).
- **Private directories:** every open makes the data, state and cache directories 0700 (files 0600) and refuses the
  home directory, a root, another user's, a parent others may change, and for the data directory a path too long for
  its sockets even through a short link (`checkSocketPaths`). The config directory, the plugin roots and the folders
  holding them hold what the server reads and runs: they are the person's own (a read-only folder Nix made, a dotfiles
  repository), checked first and never made or changed (`checkConfigDir`, `checkPluginRoots`, also before every
  apply); one owned by another user than the user or root is refused, and one others may write to, or a group other
  than the user's private group (a group of the user's alone, so a umask of 002 passes on a system with user private
  groups), with the fix in the message. A missing plugin root is made 0700 (whatever the umask) only under a folder of
  the user's own that it may write to; else it counts as empty. In a cache directory others
  may write to, the code Pi Roam runs from there (`workers/`, `v8/`) is removed, nothing else (with `--dir` it is `<dir>/cache`, a name the
  owner may use). Data and state are declared hidden from agents by the environments plugin (`MachineHost.hidden`); the
  config is not, so an agent can work on the owner's plugins (with `--dir` the config is in the data directory, so
  hidden too).
- **`server.sock` is taken first:** it is the lock (a second server on the directory fails) and the channel, one JSON
  request and answer. `{ kind: "status" }` answers `ServerStatus` (pid, workers' pids, port, the address it listens on
  `host`, the start's host names `publicHosts`, version, `build` (which build of an install; `null` in a checkout),
  `startedAt`); a running server of an earlier build answers without the fields added since (`applying`, `build`,
  `failedStarts`, `failing`, `host`, `publicHosts`), and every reader
  (`askServer`) takes it as running, waiting on no apply, with no failed start and nothing failing, on `127.0.0.1` with
  no host name of its start's.
  `{ kind: "command", name, args? }` runs that entry of `ServerCommands`, `args` the command line's (JSON, which the
  command checks). The trust boundary is the OS user: no token travels.
- **Taking a socket** renames it into place under Chord's `processLock` guard: two starters after a crash cannot
  both win.
- **On Windows** (`local-pipe.ts`) a channel is a named pipe of a fixed name (`\\.\pipe\pi-roam-<hash of its socket
  path>`), which is its lock as the socket file is on POSIX: the first listen holds it, the kernel frees it when its
  holder exits, so no guard is needed. Pipe names are the whole machine's, so any local user may take that name first:
  the start is refused then, naming the pipe (a denial of service, as the UI's port allows on every system). Such a
  process cannot answer as the Pi: after it listens, the holder writes a new key beside its socket path
  (`server.key`), and a client sends a nonce first, checks the holder's HMAC of it under that key, and only then sends
  its request; a holder that can't prove itself is `unproven`, nothing it says is used and no pid of its is signalled.
  Other users may open the holder's pipe read-only (a pipe's default access list), never write to it, and the holder
  writes nothing before a nonce. The data directory's privacy is the profile's access list: a data directory outside
  `%USERPROFILE%` gets a warning (`warnOutsideProfile` in `files.ts`).
- **A socket path too long** (over 103 bytes on macOS, 108 on Linux) is bound and connected through a short link to
  its directory (`socketAddress`): `pi/<16 hex of the directory's SHA-256>` in the user's temporary folder on macOS
  (`getconf DARWIN_USER_TEMP_DIR`), in `$XDG_RUNTIME_DIR` elsewhere. The socket file stays in the data directory and
  stays the lock; the link holds no state, and each use makes it again when it is missing or leads elsewhere
  (`shortLink`). Its folder is private to the user, as the data directory is. The Mac app connects to the long path
  itself (an oversized `sockaddr_un`). The plugins' sockets in the temporary folder follow the same rule: `<tmpdir>/<name>`
  when the plugin's longest socket path fits there, else on macOS the same name in the user's temporary folder (a Nix
  shell's `TMPDIR` is long), each plugin with a copy of it (`socketFolder`); `packages/env/docs/paths.md`, "Short paths
  for sockets", lists them.
- **`pi-roam list`** lists the Pis of this machine (`pis()`: the folders with a Pi's name in the Pis' data folder) that
  started once (their data folder holds `server/`) or whose sockets something holds, by name: state, port, data directory. Its states
  (`PiState`, `stateOf`) are `running`, `starting`, `stopped`, `notAnswering`, `supervisorNotAnswering`, `unproven` and
  `supervisorUnproven` (a process holding the server's or the supervisor's channel could not prove it is this Pi's),
  and `unknown` for a Pi `pi-roam` could not ask (its data directory not private, an answer it does not understand: the
  error where the directory goes). The text says each by its label (`STATE_LABELS`: "not answering", …), free to change.
  `--json` prints the same Pis in the same order as one object for programs, version 1, its states the codes, stable: `{
  "v": 1, "pis": [{ "name", "state", "port"?, "dataDir" }] }`, `port` left out while a Pi has none (the text's `-`); an
  `unknown` Pi is `{ "name", "state": "unknown", "dataDir", "error" }`, its error made well formed (an answer quoted in
  it is cut at a length, which can split a character: valid JSON has no lone surrogate); no Pi, `"pis": []`. `dataDir`
  is the data directory's real path once `existingDataDir` accepted it (also for a Pi that fails after, its picked port
  malformed), else the path as built from the name: a directory it resolved and then refused (not private), its error
  naming the real path. No Pis' data folder is no Pi; one `pi-roam` cannot read fails the command (exit 1), as text and
  as JSON: an empty list would say every Pi is gone.
- **`pi-roam stop`** asks `stop`; past `--wait` (10 s, `STOP_MS` in `src/bin.ts`) it kills the server, supervisor and
  workers still running. It asks the supervisor, which ends its server by `SIGTERM`; on Windows, where every signal ends
  a process at once, it asks a running server itself, whose clean exit ends the supervisor too.
- **`pi-roam restart`** puts this command's build in place of whatever build runs: the one way a Pi moves to a new
  version, for the installers, the Mac app and a person alike. It checks first ("Apply and restart"), then hands the
  stop and the start to a **helper**, a detached process of this build (`src/hand-over.ts`), waits for it and prints
  what a start prints. Why a helper: an agent told to update Pi runs `pi-roam restart` in its own shell, the stop ends
  that session's worker, and with it everything it started, the restart too: the Pi stopped and stayed down. The
  supervisor starts the helper (`{ kind: "hand-over", helper }`: its command, the caller's environment and folder), so
  nothing the caller runs in ends it. A supervisor of an earlier build answers `invalid`: the command starts the helper
  itself. That is enough on macOS and Linux; on Windows such a helper stays in the job object of an agent's command and
  ends with it, so the first restart onto a build with the hand-over has to come from the person's own terminal. The
  helper prints to the server's log. A restart replaces one server, the one that ran as it was asked (`holdersOf`: its
  supervisor's and its own pid; nobody who says who runs the Pi, no restart): helpers of one Pi take turns (a process
  lock), and one whose target is gone does nothing. So of two restarts at once the second's command takes the first's
  server, or fails if that is another build's or listens elsewhere than it asked, and a Pi stopped meanwhile stays
  stopped. `--replacing <pid>` names the server, for a caller that looked at it first (the Mac app). With no listen flag
  the new server listens as the old one was told to (`--port`, `--host`, `--public-host`, from the supervisor's
  `command`; an earlier build's doesn't say); with one given, only as the flags say. The page's Restart and the agents'
  tool run the same build again: they load what changed in a checkout, never another install's build.
- **`pi-roam plugin new <folder> --name <name> --description <text> [--title <text>] [--release <release>]`** makes a plugin
  repository (`src/plugin-kit/`): the folder as typed checked, the target checked against every Pi's plugin roots, then,
  by the server's status, the running Pi's control plugin asked (`plugin-new`: `ServerRuntime.newPlugin`, then the
  sources' add), or made in the command's process when none runs (`--release`: always, against a local release's tarballs).
  **`pi-roam plugin check [<folder>] [--published] [--json]`** checks a repository's files against the rules a Pi holds it
  to, no Pi asked and nothing in the folder run (`checkPluginRepository`). `--published` compares its contract files with
  its last published version's (`checkPublished`), with npm, git and the folder's own TypeScript.
- **`pi-roam migrate [--dry-run]`** converts a stopped Pi's data from the last build before the first release's reset
  to version 1 (main at `4b44326bab`): a checked copy swapped in, the old data kept as `<data>.pre-reset-<time>`
  (`src/migrate/`, [migrate.md](migrate.md)). A start refuses a Pi still in that build's shape and names the command.
- **`pi-roam login [--radius | --link]`** gets a person into the Pi, started unless it runs (`src/login-command.ts`). It
  asks how on a terminal (`src/terminal-menu.ts`, the installer's keys) unless a flag says; a Pi signed in to Radius asks
  whether to keep that account (the Pi's address, as a QR code too) or to sign in again. Without a terminal a flag is
  needed, except for a Pi signed in already, which keeps its account. `--link` makes a fresh owner link (`owner-link`) and
  asks nothing about Radius. `--radius` signs in through the Radius plugin's `radius-login`, remote access included: the
  device code is printed with its address and, on a terminal wide enough, as a QR code (`src/terminal-qr.ts`), a new one
  when it runs out; then the Pi's address at Radius once it is online. The command gives each sign-in an id and follows
  that one alone: the account from before stays signed in meanwhile, so the account never says how the new one went. A
  server older than the command is told by its answer, and the command says to restart it.
- **`pi-roam logout`** signs the running Pi out of Radius (`radius-logout`); a stopped Pi is not started for it.
- **`pi-roam restore [--from <folder> | --radius] [--device <id>]`** makes a new Pi from a backup through the Pi itself,
  as its page does: it starts the new Pi (or uses the one running), asks where the backup is unless `--from` (a folder
  on this computer) or `--radius` says it (a folder on this computer; the owner's Radius account: the Radius plugin's
  `radius-status` and `radius-login`, the device code printed; or a folder on a machine: the owner's machines read by
  `backup-machines` as the owner's picker lists them, a Radius sign-in offered first so the owner's Radius machines
  come, and "connect another…" printing the owner link for the page's make form, an SSH host's test and install being
  the SSH plugin's), lists the Pis there, newest first, each by its machine, when it last backed up, its sessions and
  its device id, and asks whose (`--device`, else the only one), then the backup plugin's
  `backup-list` and `backup-restore` (`plugins/backup/commands.ts`) restore it; the server restarts into it and the
  restored owner's link is printed. The command calls them by name over the Pi's socket (`ServerCommands`): the base
  imports no plugin's module. With `--from` the command first refuses a data directory that holds anything: it makes
  a new Pi only (a Pi with no session yet may hold projects, documents, people and settings).
- **Failures:** one nobody awaits goes to `reportError` (stderr; `<state directory>/logs/server.log` for a background
  server).
  `storage_failed` closes the server, which exits non-zero; the supervisor starts it again.
- **Stalls:** `pi-roam server` checks its event loop every second (`watchStalls`, `src/stall-watch.ts`) and logs "the
  event loop was blocked for N s" when a check runs 5 s or more late (a long synchronous handler, a GC over a heap
  swapped out on a loaded machine; measured on the monotonic clock). Its own heartbeat counts such a pause as no
  silence; the peers of its links do not: its pages close their links past 30 s of it, its session workers past 5
  minutes (`SERVER_SILENCE_MS`, below). The log says why a page or a worker lost its link.
- **A restart server code asks for** (`ServerRuntime.restart()`): the server closes and exits `RESTART_EXIT` (75); the
  supervisor starts it again at once, logged "the server restarts", no crash's wait. A foreground `pi-roam server` only
  stops: `ServerRuntime.supervised` says which (the server has its supervisor's IPC channel), and the owner's Restart on
  the Plugins page (`pi.control.plugins`' `restart()`) is offered and accepted only where it is true. A restart for a
  base change (that Restart, the agents' tool, `pi-roam restart`) first asks `ServerRuntime.startCheck` and is refused,
  the server running on, where the checkout would not start (below, "Apply and restart"). Each start first
  takes the data staged to replace the Pi's (`stagedDir`): once marked complete (`completeStaged`, written last) each
  staged entry (`server/`, `workers/`, a restore's carry-over file) replaces its namesake; unmarked staged data is
  dropped, so a restore cut off leaves the Pi as it was. The backup's restore uses it (`plugins/backup/onboarding.ts`,
  its carry-over `plugins/backup/carry-over.ts`).

A command is a plugin's contribution, never the base's (the control plugin's):

```ts
// plugins/control/server.ts
contribute(host, controlPlugin.id("stop"), (self) => {
	const runtime = self.registry(ServerRuntime);
	self.contribute(ServerCommands, {
		name: "stop",
		run: async () => {
			runtime.value.stop();
			return "stopping";
		},
	});
});
```

## Session workers and the runner

- **Start:** the route's `resolve` calls `startWorker`, which calls `runner.start` for a `StartedWorker` (`link`,
  `refused`). When the route does not take the link (stopped meanwhile, server closing) it calls `refused()`, and the
  runner stops that worker as a stop, not a crash.
- **The used runner** is the one `WorkerRunners` contribution (the runner plugin's `LocalRunner`) with the
  `WorkerRunnerWraps` composed over it in plugin order. The route, the status's pids (`pi-roam stop`), the apply's
  workers step and `testServer.workers` all ask it (`ServerRuntime.runner`).
- **`LocalRunner`** forks one process per session (`<data directory>/workers/<id>`), one operation at a time per
  session, and kills a start not ready in 60 s (`START_MS`, `plugins/runner/local-runner.ts`). A crash fails the session,
  as does a second lost link within a minute (below); a failed session recovers by itself after a backoff (1 s,
  doubling with each failure within the hour, up to 10 minutes: `RETRY_MS`, `RETRY_MAX_MS`, `FAILURES_MS`), or at once
  on `retry` or an apply, so a person's input that crashes the worker never keeps the session from everyone; a stop
  suspends it until `retry`.
- **An outdated worker:** a worker loads the base's code from disk, the server its own when it started. The start names
  the server's contracts every session's agent needs (`ServerRuntime.worker.contracts`, `src/worker-contracts.ts`: the
  session's `Workspace` and `ThingKindsView`); a worker with others (the checkout pulled, or the package updated, with
  no restart since) says `outdated` and exits before it takes the session's lock. The runner then contributes the
  session to `WorkerRefusals`, and the route denies people's holds of it with that message, so its page says that Pi
  needs a restart. Workers started before go on. A retry or an apply tries again; the restart is what helps.
- **A lost link** of a running worker (the server's heartbeat closed it: the worker stalled; or the worker's own:
  the server stalled, and the worker closed and exited 0) is no crash: the worker gets 5 s to exit (`GRACE_MS`), and
  its session's next start forks a new one (the route resolves a held session again once its link dropped; Durable
  runs on what the old worker's close or crash left). A second lost link within a minute of that recovery
  (`RECOVERY_MS`, measured on the monotonic clock: on a stalled server a timer runs late) fails the session, "lost its
  link (closed by the server) again within 60 s of the last", which recovers after the backoff above, so a worker that loses every link does not restart in a tight
  loop. A reload the loss interrupts is listed `failed` with that reason: the
  next worker runs the new code, but the apply did not reach this one. A link lost before `ready` is a failed start; a
  non-zero exit after the worker's own close is a crash. A server's close stops every worker, starting or running: it
  ends the route's context, each start's, before it closes the workers' links, so that close is a stop (a clean exit,
  or a crash when the worker's own close fails), never a lost link or a failed start. A loss the runner hears once its
  object ended (a reload of the runner plugin, a server's close) arms and reports nothing; from that end it also refuses
  new starts.
- **The worker** takes its session's `processLock` before it opens its store, so a successor waits for the previous
  worker's exit. Its heartbeat closes its link to the server only after 5 minutes of silence (`SERVER_SILENCE_MS`,
  `src/worker.ts`), not Chord's 30 s: the link is IPC on the same machine, so a server that is gone is seen at once
  (the channel's `disconnect`), and this close only fires on a server that lives but stalls, where leaving costs the
  session a restart. The server's heartbeat still closes a stalled worker's link after 30 s. Its link's close by
  either side stops it: it does not wait for the channel's `disconnect`, which Node holds back while a message it
  began to read is not whole (a server that stalled half way through writing one). It says `outdated` or `locked`,
  `ready`, `reloaded` (control messages beside the link's frames on IPC, `src/api/v1/shared/control.ts`). Stopping, it
  closes its host, then its store, and exits within 3 s (`FORCED_EXIT_MS`, `src/worker.ts`).
- **Idle:** the runner's worker facet calls `close` after `idleMs` (5 min, `IDLE_MS` in `src/server.ts`; 300 ms under
  `testServer`) with no references, calls, jobs or lingering objects and a `WorkerBusy` sum of 0. `end()` runs the
  `atEnd` steps, then closes; an ending worker takes no reload.
- **The exit counts** once its link closed and the commits its calls queued settled. Runners report each worker's
  plugins through `ServerRuntime.workerReported`.

## Apply and restart

| Changed | What happens |
| --- | --- |
| a plugin's files | **Live reload:** server, running workers (the runner's `reload` step), page. Running calls finish on the old code; tables stay; a plugin whose new code fails keeps its old code. Each apply also finds plugins added to or removed from a root. |
| a folder plugin's `package.json` (its author ran `npm install` there) | **Apply accepts the install:** the plugin is marked for install until an Apply (never a targeted one) finds npm installed that `package.json` (its lockfiles; none there: taken as done), counts it as installed and rebuilds it from `node_modules`; one whose install top lists `chord.external` packages only a restart of Pi loads ("Plugin sources" below holds the whole rule) |
| the base | **Restart needed:** the apply changes nothing of it and names the files; while a file the page's base read changed, it publishes no page scripts either (its `web` host fails `base code changed: restart first`, then those files; the page plugins stay changed): scripts built against the new `/v1` would fail on the page's old base. `pi-roam restart`, or the Plugins page's Restart on a supervised server (the agents' `pi__control__plugins__restart`), applies them: workers resume through Durable, pages reload if the page base changed. The loop around it: [developing.md](developing.md). |
| a base file that won't resolve | **Base not compared**, with why; compared again next apply |
| a base's recording that hangs | **Base not compared** past its deadline (3 minutes); the rollout goes on |
| a release | shipped plugins are installed (never watched), no base is compared: only an upgrade changes them |

**What is base:** what the server's, the workers' and the page's bases read: `src/` (the `/v1*` entry points and the
things layer among it) and Chord; no plugin's file, a built-in's contract included (other plugins bundle it as a copy).
`test/bases.test.ts` checks it. Files the server reads at its start (the fonts, the tokens, `src/web/public/`) are not
among them: an edit of one applies with a restart that no apply names.

**A restart never starts a checkout that would not start** (`src/start-check.ts`; target §21 "Plugins"). A checkout
moved to a newer commit without `npm ci` and `npm run build` imports built files that are missing or old; restarted,
its server dies before it serves. So before it restarts, the control plugin asks `ServerRuntime.startCheck`, and
`pi-roam restart`, before it stops anything, `commandStartCheck` (the same, and the supervisor's load too: it starts a new
supervisor). They answer in a few seconds:

- **installed:** `package-lock.json`'s packages are what npm installed (`node_modules/.package-lock.json`, written by
  every `npm ci` and `npm install`): same version, source, integrity and link, none more or fewer, but a package
  optional on another system; else "run `npm ci --ignore-scripts`";
- **built:** no built file of a workspace package (`<package>/dist/`) that a started process's base loads (Chord's
  scan, as the base records use) is older than its source in `<package>/src/`; each package's build rewrites all its
  outputs (`tsc -p`, pi-ai's data copied), so an older output is a source written since the build; else "run `npm run
  build`";
- **loads:** `node <the command's flags> bin.ts --version`, `node <the workers' flags> worker.ts` (and for `pi-roam restart`
  `supervisor.ts` without arguments) exit 0: every module of their static graphs resolves, links and evaluates as at
  a start. The entries run concurrently, each scanned before its dry load: a file removed after Node read it must
  already be in the scan for the final check to see its removal;
- **unchanged meanwhile:** no file of those graphs and no lockfile was written (`editedSince`) or removed
  while the check ran; else "try again". An edit after the check is not covered: nothing freezes a checkout between
  the check and the start.

A refusal lists each problem with what to run, and the server keeps running. Cancellation or the deadline (3 minutes)
ends the wait even on a pending read and kills the children (`SIGKILL`). A release skips the checkout check. After a
pull the control plugin uses the running base's check until the restart loads the new one. On a base without that
check it refuses a restart: a person runs `pi-roam restart` once in a terminal, which checks first.

A restart is refused the same way while the device policy over plugins has a problem the start would refuse
(`startCheck`'s `policy`: the server's live view of the file, read again once the checkout's check answered, so a file
gone bad meanwhile still refuses it). `pi-roam restart` reads and compiles the config itself as a start does, so it also
refuses a config the start would refuse for another reason (an unreadable device policy `pi.json`, an untrusted
config folder): the running server can't see those through its reader, which keeps the last good file.

An edit after the check or a failure opening the store, migrating or binding the port can still kill the new server.
Once one start served, the supervisor retries a start that dies before listening (including exit 75) after 1, 2, 4, 8
and 16 s. It runs the same command: no older copy of the checkout exists. It logs "the server died before it served
(exit 1); starting it again in 1000 ms (1 of 5)", then "... giving up". The start that serves gets the failed ones
(`FAILED_STARTS`, `ServerRuntime.failedStarts`): `pi-roam status`' "failed starts" row and the agents' restart answer say
them, with the log; a server that doesn't report them (an older checkout's) shows no such row.
A plugin that isn't required and fails at the start (on the server, or in the page's first build) is left out and
told once to the log (`plugin_failed`: `pi-roam: plugin_failed: pi.ssh on the server: <lines>`, by its manifest's name);
the status's `failing` names the plugins failing now on the server and in the page, and `pi-roam start`, `pi-roam
restart` and `pi-roam status` print it with the log's path (`failing: pi.ssh (the Plugins page, or …/server.log)`) while
it isn't empty.

**The start result** (`src/start-result.ts`). A server tells its supervisor over IPC `{ kind: "listening", port }` once
it listens (the picked port kept first: only that message counts as served) or `{ kind: "start-failed", failure }`
before it exits (it exits only once the message is sent). `StartFailure` is `{ code: "config" | "policy" | "sources" |
"plugins" | "port" | "other", problems: { path?, at?, text }[] }`, value-free: the config reader's refusal (the file,
the place in it, why), a busy port, the required plugins' (`plugins`: a required plugin missing, refused, denied or
without a facet its job needs, or one that failed to start, by name; what it threw only to the log), or "the server
failed to start; see the log" (the error itself only to the log).
The supervisor keeps a start's failure in the Pi's state folder, `start.json` (`{ "v": 1, "at", "failure" }`, version
1, stable: the Mac app reads it from `pi-roam paths --json`'s `state`), before it releases its socket, and removes it
once a start listens; a start that said nothing leaves none. `pi-roam start` (`untilRunning`) waits while the server
answers `starting` and prints each new step of it (`ServerStatus`'s `step`: "opening the store", "loading the plugins";
a long step says itself), fails with the kept failure's lines and the log once the supervisor is gone, and after 30 s
with no answer at all (`START_MS`) says it is still starting, never that it failed. `pi-roam status` of a stopped Pi
prints a kept failure. A foreground `pi-roam server` prints the problems to stderr and exits 1.

**One apply path:** `ServerRuntime.apply`, behind `pi-roam apply`, `ControlPlugins`' `apply()` and `testServer.apply`
(and the agents' `pi__control__plugins__apply`). One at a time; a requester's abort counts only before the rollout's
first step; recorded in `server/last-apply.json`. Base files are recorded at the first apply or once the owner holds
`ControlPlugins`.

**One ordering point for what runs** (`src/plugin-changes.ts`, `PluginChanges`): Apply, a switch
(`ServerRuntime.plugins.change({ kind: "switch", request })`) and a plugin source's publication
(`ServerRuntime.plugins.change({ kind: "source", sources, publish })`) take turns, one at a time, each to settlement,
starting once the plugins loaded. A switch is checked whole at its turn against the rows listed now (`proposalFor`, and
each named plugin's scope: a name two folders claim, or whose folder moved, is refused `identity`); refused, nothing is
written. Else it is written to the selection store and taken by the selection (the next discovery chooses by it), and
each named plugin whose wanted state differs from what runs or from what the installed discovery chose, or that is
still owed, is owed in the latest direction (`OwedState.plugins`): its removal while some kind runs its folder or the
installed discovery selects it, its start while a kind of its facets doesn't or the installed discovery excludes it (a
kind with no set yet runs nothing, and its first set is made from the installed discovery's choice; an Apply that
reached the workers in part shipped Chord a set no host record shows). A switched plugin is paid only once the installed
discovery chose it as switched. An enable is paid once, for each kind of its facets, the facet the rollout built is a
script that reached every host of the kind (a kind's first set too), or, not built by it, the kind runs its folder; a
removal once no kind runs its folder and a removal the rollout shipped reached every host of each kind of its facets.
Each listed plugin's switch from the selection's inputs now, whatever is owed or delivered, is published at each
commit and each installed discovery (`ServerRuntime.plugins.projection`): the Plugins page, `pi-roam plugin list` and
the agents' list show it, so a committed switch shows at once, also one whose rollout failed. A caller aborted before
its turn drops its change (nothing written); from its turn on a change runs in the server's own context: `publish` (its
checks, the transaction, the links), the repositories it published owed (`ServerRuntime.plugins.owed`, followed), a
rollout of everything owed, and an answer (`ChangeAnswer`): `delivered`, or `owed` with the record and why. What is owed
is kept in memory: a restart forgets it, and pays it, since the start loads what is listed. A repository is paid by a
rollout (this change's, a later one's or an Apply's) that stopped at no step and delivered each of its plugins (Chord
names `<repository>` or under `<repository>/`), per kind: every facet of theirs it built is a script (a failed build is
never paid, also where no host of its kind runs, so no host failed) that reached every host of its kind (the rollout's
evidence, `deliveryOf`, `src/delivery.ts`), and no kind still runs one of theirs it removed or rebuilt without a facet
of that kind (the record of what each kind runs after the rollout, `src/applied-plugins.ts`: a kind whose step failed
keeps the old facet, a kind that never ran the plugin has nothing to remove). A change's rollout is a targeted apply
(`Applying.applyOnly`, Chord's `applyOnly`, recorded as `ApplyRecord.scope`: a switch's plugins, a publication's
sources): it builds and removes only what is owed, the owed plugins' folders (every copy claiming the name, and any a
kind runs under it) and every plugin under an owed repository, never another pending edit; Apply ships everything and
pays what it delivered.

**A hung recording never holds an apply for good** (`BASE_RECORD_MS` in `src/base-code.ts`, 3 minutes; on an idle
machine each recording takes about 0.4 s, the worst in the gates 50 s): a Node base's scan past it has its base child
killed and is answered "base not compared: server: the scan took longer than 180 s", tried again at the next apply. The
page's build is the web surface's own, its one build: Pi Roam never ends it. Past its deadline every apply stops waiting
for it (the deadline counts once) and answers "base not compared: web: ..."; the scans start then, and the page's step
fails its host without waiting for that build, so its plugins stay dirty until an apply after the build publishes them.
The build's record is added once it ends, and the next apply compares it. The deadline counts from the recording's start
(the first apply, or the owner opening the Plugins page): a page request may have begun the build earlier inside Chord's
web surface, which tells no one when, so that first apply waits a full deadline though the build began earlier.

**The selection store** (`src/selection-store.ts`): the plugins' switches and sources, which discovery needs before
any plugin loads, live in the base's local `pi.plugin-state.store` (`PluginStateStore`, served by the base's facet
`pi.server`), in the server store, so a backup carries them. The start reads them below Chord, in SQL on the closed
file (`readSelectionStore`), after a staged restore is taken: no facet is served before the first discovery, which
the selection filters. Each table's record in Chord's catalog is checked first, with Chord's own refusals; the columns
read keep their meaning at every version ([data.md](data.md) "Read before Chord: the selection store"). A switch
writes it at its turn of the change queue ("One ordering point for what runs" below).

**Which plugins load** (`src/selection-hook.ts`, Chord's `select`): every discovery is judged before Chord installs it,
in one order: the manifest's rules (`PluginSelection.judge`), the plugin sources' verdict (ERNDL-1737's place), the
required set (`requiredVerdict`, `src/required-plugins.ts`, target §21 "Required plugins": its refusal fails the
discovery; a targeted apply's scope reaches it in its discovery's context, `TARGETED_APPLY`), the
identity a targeted apply was made for (`src/captured-identity.ts`: for each target, a switch's owed plugin by its
name or Check again's folder, the folder holding it and the other folders claiming its name, captured when the apply
is asked for with what each kind ran then and carried in that apply's context alone; a target the discovery judges
otherwise against that record (held or claimed otherwise, or now named after a plugin another folder still runs)
refuses it, nothing built; a target refused at the capture rolls nothing out), then the
switches (`selectionOf`, `src/plugin-switches.ts`:
the stored switches, the Pi's `pi.json` `plugins.off` and `plugins.on` live, the device policy's deny as the start read
it). Each `pi.json` state the reader publishes queues a turn of the change queue, which takes the newest generation then
(one taken already is not taken again), reports its entries (`pi.plugin-state`, `src/plugin-state-report.ts`: applied,
also where a stronger source holds the asked position; waiting for a plugin of that name; or not applied with why and
the position in force, `effective`; an empty report for a generation without them; each installed discovery reports
that generation again, so a waiting entry applies once its plugin comes) and owes and
rolls out each listed plugin whose effective on or off it changed. A chosen
plugin that isn't selected is excluded: listed, never built or loaded on any host, its row's switch saying why. A
discovery that can't be judged is refused before Chord installs it. The judgement is kept with the choices it answered,
so the rows (`ObservedPlugins`) are the judgement of the discovery Chord installed. Every other folder claiming a name
turned off (a shadowed shared copy, a refused duplicate) is excluded too, so an off name never runs through a second
copy: every refused folder is excluded with its refusal, every folder the Pi's own copy of its name shadows with what
shadows it (a copy Chord shadowed was never handed to the hook: no choice names it). A refused folder of a root
required as a whole but Pi's own (a test's tested root, an admin's folder of repositories) refuses the discovery: the
start fails naming it, an apply ships nothing (such a folder may hold no name the required set could name). A refused
folder of the shipped roots is a row like any other: the required set judges it by its name (a required plugin held
only by a refused folder refuses the discovery; another is excluded, listed refused).
What other plugins contribute to an excluded plugin's registries, and wait for of its types, is expected: the server's
host reporter drops `registry_undeclared` and `unbound_long` about a name of a plugin excluded on purpose
(`aboutExcluded`, `src/excluded-names.ts`), the names read at each report from the installed discovery's rows
(`excludedNames`, the rule `OffPlugins` tells the pages too); each worker's reporter does the same with the names its
runner sends (`ServerRuntime.excluded()`, with its start and, when a rollout finds them changed, as a message of their
own: an exclusion of a plugin with no worker facet changes no worker script, so no reload carries it), and the page's
with the names of `OffPlugins` (`src/web/quiet-reports.ts`: the two reports held until its first value after the
start and after each loss of the link, then judged; a hold that fails or ends reports what it held). A name a plugin
serves outside its own prefix stays reported.

**The Pi Roam a plugin was written for** (`src/plugin-sources/contract-package.ts`, `ContractPackages`): a plugin's
imports of built-in plugins' contracts (`/v1/<plugin>`, `/v1/<facet>/<plugin>`) come from the Pi Roam package in its own
`node_modules`, as any other package's would. Where it has none, Chord's build asks (`AppApi.files.packageFor`) and gets
the version the plugin was written for: the exact one in `devDependencies`, else a lockfile's, else the lowest the
development range admits, else the peer range's; the package's own say first, then that of those above it in its
repository, and for an installed dependency that of what it is installed for. Below 1.12.0 it is 1.12.0, and so it is for
a plugin that names none. Above the running one it is the running one's, from the running package: the plugin's range says
it works here, and it would ask for versions this Pi doesn't serve. An installed Pi Roam is also its own version's package;
a checkout isn't, as its files have moved on since the version it says. One rule for a plugin Pi fetched, one in a folder and a package installed for one; nothing is
written into any. The entry points (`/v1`, `/v1/server`, `/v1/web`, …), React and every other host package are the running
Pi's always, and Pi Roam's own plugins take their contracts from the package they lie in.

- **Kept** once per version in `<data>/pi-roam-packages/<version>/`: npm's whole package, its scripts never run, its
  dependencies left out (a contract file imports the host's modules and its own package's files alone). Fetched aside and
  renamed, so a folder there is whole. A version no build took for 180 days goes at a start.
- **Fetched before it is needed:** an install before it is answered (one that can't have it is refused with npm's reason,
  the version that runs stays); `pi-roam restart` before it stops the server it replaces, at most a minute, so an update
  by the installer, the Mac app or a checkout has what its plugins need. Only for plugins whose files import a contract.
- **Missing at a build** (a Pi started without a network after an update from 1.12.0, a data folder restored without
  it): one attempt of 20 seconds, then that facet fails with why, on the plugin's row, in `pi-roam start` and in the log.
  Never another version instead. Everything else runs. Check again and Apply ask anew, and Pi does by itself after a
  minute, later each time, ten minutes at most, and checks the plugins again that lacked it (`keepFetching`).
- **npm in a fetched copy** runs without Pi Roam among its development dependencies (`withoutPiRoam`): it would look up
  that version although it leaves it out, refuse one it never had (1.10.0), and write a lockfile naming another. The
  author's `package.json` and lockfile are put back.
- **Shown:** `ServerRuntime.plugins.writtenFor(key)`, in a plugin's details: the version, where it is from, and what its
  author should do.

**Plugin sources** (`src/plugin-sources/`): what people write as a source (`source.ts`: the grammar, the lossless
request, keys, labels, symlink names; `placeSource`: a folder source placed at its real path, the one its key,
request and label are made of, for a request, a staging and each `pi.json` generation's entries alike; a folder that
can't be looked at, for any reason, keeps its written path and is refused by the staging with the reason, never
failing the start, the file's follow or a request), versions (`versions.ts`, semver in the base, which facets can't import), and the
inert preview (`staging.ts`, `stage`): a source's target resolved (npm's newest version within the want whose
`@earendil-works/pi-roam` peer range admits this Pi's version; a git ref exactly, through `git ls-remote` with full ref
names) and fetched into an owned copy under `<data>/plugin-copies/<id>/` (`.pi-roam-copy` written first, Chord's
`fetchPlugin` writes `package/`, `copy.json` last), walked before anything reads it (regular files and folders only, at
most 100,000 entries and 256 MiB), then discovered under its final link name and read: each plugin's manifest and maker
as the selection reads them, each package's `@earendil-works/pi-roam` peer range and dependencies (no host package, at any
install top either), no `.npmrc` at an install top; no text the preview shows from the package (a manifest's fields, a
warning) holds a control character. Nothing of the package runs and no
dependency is installed. npm runs as `[node, npm-cli.js]` from Node's own distribution beside `process.execPath`; git
and tar from the system, each looked for until it is found once (git missing: the refusal says how to get it). The commands
(`commands.ts`) run in their own process group (on Windows their process tree, through a bounded `taskkill`), killed
and awaited, the killer too, at their deadline (30 s for metadata, 10 minutes for a fetch) or on abort; their output
goes to the server's log only, its last 64 KiB, terminal controls stripped, as everything the sources log, but for npm's
own first lines on why a plugin's dependencies couldn't be installed (`npmReason`), which the answer gives. A staging
that throws is a failed attempt like any other, one its caller stopped none. An install (`install.ts`, `stageInstall`) is the staging of
the source asked for with those of what its plugins say they need (`requiresFrom`), found one step at a time against the
plugins as the install would leave them (the staged ones, and the rows whose source it doesn't update, held against a
discovery made now): a missing one staged from its source, one older than `atLeast` as its own source's update, their requirements
next, at most 32 and 20 minutes; then the whole, no source alone, judged by the candidate check. A refusal, a failure or
a caller that left discards every copy, each on its own: one that can't be deleted is logged and left to the next
start's sweep. An update (`stageUpdate`) is walked the same way from the listed source's request. The disk (`disk.ts`): the sources root under `<data>/plugin-sources/` holds
one link per source (a directory junction on Windows), published under a hidden temporary name and renamed over the old
one; the copies under `<data>/plugin-copies/` (both private, `sourceDirs` in `files.ts`; `pi-roam paths` names them
`sources` and `copies`); Pi Roam deletes only a link with a reserved name (never its target) and a copy
holding `.pi-roam-copy`, and never replaces or removes something at a link's name that is no link (the start leaves it and
logs it); only `ENOENT` counts as nothing there. A copy counts only whole and exactly (`copyHolds`: its `package/` there,
its record naming the record's source and exact artifact, its dependencies installed). The sweep deletes every owned
copy no link points at but those being staged (each kept from the moment its folder is made) and those a record names
(a running copy or a pending target whose link is blocked, retried later), asked at each deletion (a staging begun
during the inventory is kept), and nothing at all when it can't list the root, the copies or a link. The effective list (`effective.ts`): the
admin's sources (but its folders of repositories, each a root of its own in the root set, never also linked),
`pi.json`'s and the app's merged by key, admin over file over app, each with its record's case
(current; exact recovery of the running artifact when its copy is gone, or of a committed target for the same request;
a changed request to resolve, also when the record is another layer's; the app's approved artifact back once the file
dropped it, the file's copy stopped; dropped), an owner's copy never serving the admin's; a `pi.json` never read whole
keeps its sources as recorded. A listed source's `running` is what may run now; a record no layer lists is listed
`dropped` (its link's name and revision) until a `follow` without a stage made against that revision unlinks it and
deletes it. A `follow` takes exactly the artifact its case names (exact recovery, an unshadowing), a staged one for a
source no longer listed is refused (its copy discarded), one without a stage links only what may run, as its case names it and whole (never a copy or folder that is gone; an
unshadowed source whose approved artifact isn't fetched has the file's copy stopped, the approved artifact its exact
target; one whose approval is on disk already makes the record the app's again, no link changed), and a refused one
is remembered as the source's failed state for the inputs it was made against. A failure counts only for the listed
request's inputs now (a stale one, or one of another request, never replaces it), and a stop that leaves the source
waiting for its artifact keeps it. A superseded pending removal (the file's copy stopped, its key still the app's)
keeps the record's exact approval. `byLink` answers a plugin's source by
its link's name. The start's plan (`start.ts`): pending intents judged against the list first (a pending target
promoted only whole: a copy holding it, a folder source's folder there), then the links to make, the missing folders
and the startup commit's record changes; a link something else occupies isn't made, so its source runs nothing and
its pending target isn't promoted. A publication's parts (`publication.ts`): each change planned against one snapshot
of the list (`plannedChange`), its link action, what a failed flip leaves; the rows and reports (`listing.ts`); the
update checks (`update-check.ts`). The base's object (`plugin-sources.ts`,
`ServerRuntime.plugins.sources`): at the start, after a staged restore is taken and before the store opens, the records
are read below Chord (`readSelectionStore`), the list made from them and `pi.json`'s boot state, and the sources root
made to match what may run; the sources root is a plugin root of the root set, after the shipped roots and the
device policy's folders, before a test's and the owner's. The startup commit is the change queue's first turn (queued before the plugins load): the plan's record changes
in one transaction fenced by the `pi.json` generation the plan was judged on (a plan `pi.json` overtook is made again
from the list then, its changed links owed to the queue's rollout under their sources: the startup change declares
every record's link, dropped ones too), then the sweep, and only then is the list `ready`
(`starting` before); the server's close cancels it quietly (no error, the list left `starting`); a failed one is
logged, sweeps nothing and leaves the list `starting` until the next start. After the start, `pi.json` is
followed: each generation makes the list again, republished and reported (`pi.plugin-sources`, a reporter
`PiConfigFile` declares, so `pi-roam config check` waits for it: each `/plugins/sources/<i>` applied, held, waiting or
not applied, value-free; one the device policy's entry shadows not applied; a failure of what the entry asks now
reported again under the generation then, an older one ignored). Chord's marks are followed too: a folder source whose
dependencies Chord marks for install (its `package.json` changed) is listed `deps_changed` without a change of the
source, until an Apply accepts the install its author ran (`src/accepted-installs.ts`, `acceptInstalls`; Pi Roam
never runs npm in the folder). Before its build, Apply (never a targeted apply: a switch's, a publication's or Check
again's, which would publish what is outside its scope) calls Chord's `acceptInstall` once: one discovery, each install
top a plugin asks an install for judged once with all its sharers as that discovery read them, excluded ones too, an
accepted top credited (its plugins dirty, so the build bundles from `node_modules` as it is), then one verify (an edit
made since asks again, never credited by a later sharer). **The rule:**
- A top any sharer (a switched-off one too) lists `chord.external` packages at is never accepted: those load through
  Node's module cache, which lives in the server process, so only a restart of the whole server loads them anew. It
  keeps its mark, its plugins `PluginMarks.restart` (judged on the installed discovery each time the marks are given:
  `restartOnly`, so the verdict never outlives the mark or the package it judged), listed `deps_changed` with `next:
  "restart"`, the Plugins page's Restart needed; a restart's discovery counts what it finds as installed.
- Every other top is accepted when npm installed it: the `package.json` bytes the discovery read are still on disk
  (`packageHashOf` of them is each package's hash; else refused: the judgement is of what was read), each one's
  `dependencies`, `devDependencies`, `optionalDependencies` and `peerDependencies` are those its `package-lock.json`
  entry lists (`packages[""]` for the top, a workspace by its own path; a name in both `dependencies` and
  `optionalDependencies` counts as optional alone, as npm locks it), and `package-lock.json` is what npm installed
  (`src/npm-lock.ts`'s comparison, `notInstalled`, with `node_modules/.package-lock.json`, which npm writes at the end of
  every install; missing while the lockfile lists packages: refused). So an Apply before `npm install`, also after a
  pull that brought `package.json` and `package-lock.json` together, keeps the mark, and the Apply after it ships it.
  No `package-lock.json` (another package manager): accepted. A lockfile without packages is accepted only as npm 6's
  (`lockfileVersion` 1); one that can't be read or parsed (npm writing it) is refused until the next Apply.
- The Apply's record names what it left (`ApplyRecord.installs`: `waiting` for `npm install`, `restart` for a restart
  of Pi), and its answer says each in a line ("waiting for npm install: …", "needs a restart of Pi: …").

Every change of a record
goes through `submit` (one change per source in a batch: a second is refused before anything installs, and never takes a
copy the first keeps; stopped before its turn, it discards every copy of its batch once, those it didn't reach too): a
staged copy's dependencies installed first (never a folder source's), then at its turn of `ServerRuntime.plugins.change`
its `publish` checks each change again against one snapshot of the list then (still listed or not, the record's
revision, the request, admission, the `pi.json` generation, the staging's `against` as the staging began, its `pi.json`
generation the entry's now in both directions (a file's entry gone or come); a follow of a source current already takes
nothing staged; a folder source read again in place, refused when it no longer reads as its preview showed: its plugins,
their manifests, its peers; a copy refused unless still whole, `copyHolds`) and judges the batch's plugins with the
plugins found now by the selection's rules (`candidates.ts`: each changed source's old plugins left out, its staged ones
in under their final names; a change whose plugin wouldn't be chosen is refused and the rest judged again until nothing
more drops), commits the passing ones in one transaction (`publishSources`, fenced by the snapshot's generation in the
transaction's check, an app's own change too), and flips their links. From its turn's start the publication owns the
staged copies (it discards each it doesn't commit; a caller that stops waiting undoes nothing). An install goes the same
way (`install`), but whole: a source whose dependencies fail, that is refused at the turn, or a requirement no longer as
it was shown (`changedSince`) publishes none of it, and a link that can't be made takes the commit back where it brings others along (`#undone`: the
links made so far first, then the app's rows, the records and the switches as they were, in one transaction, then the
copies; a crash in between leaves what was committed, which the next start links). Where a link or the store refuses that too, the whole
commit stands, never a part of it: every link is made again, those that can't be are pending changes, and the answer says
so. The switches it showed (`switchesOf`) are written in the same transaction (`SourcePublished.switched`). Its rollout is no part of that: a plugin that
fails to build or load is installed and shown failing, as after any install. In any other batch a failed flip keeps the
commit and marks the record pending (a failure to write that mark is logged, the publication kept): what ran before
stays its running artifact when it was the same layer's (another layer's copy is no fallback), the committed one
its target, and a `follow` without a stage flips it again while that
change still stands (the record's layer and request the effective ones). On Windows a replaced or removed link (a
removal, a drop, a relink) waits for the next start, recorded as the pending change with the layer it is for. A link
already pointing where it should is no change. Only repositories whose link changed are owed; the queue's rollout
delivers them. The owner's way to them is the control plugin's `pi.control.sources` (target-api §21, "Plugin
sources"), with `pi-roam plugin install|remove|update|retry|check-updates|sources` and the agents' tools on top;
`pi-roam plugin new` and the agents' `new` add a scaffolded repository through the same add (`ServerRuntime.newPlugin`,
then `add`: `plugins/control/new-plugin.ts`). The rest (the selection's part): [ERNDL-1737 Install plugins from npm, git
or a local folder](https://linear.app/earendil/issue/ERNDL-1737), planned. The start installs and links the device
policy's own sources before discovery (`SourcesBase.prepare`), refusing the start (`SourcesRefused`) for one it can't
install with no earlier copy of the device policy's serving; a provisional one (or a standing pending update the start
linked) that would break the set goes back to its earlier copy before anything loads, and one whose plugins fail to load
is marked so the next start serves the earlier copy. The Plugins page's source parts are the chrome's (target-api §21,
"Plugin sources").

## The API surface

| Entry point | For | Holds (target-api §2 lists every name) |
| --- | --- | --- |
| `@earendil-works/pi-roam/v1` | every facet; browser-safe | `plugin` (every name a plugin declares, target §2 "Names"), Chord's root less its definers of names, pi-schema's root, context helpers, `defineFacet`, `Server`, `Session`, `contribute`, `until`, `checkValue`, `withTicks`, `reportError`, the base's addresses (`SIGN_OUT_PATH`, `INVITE_PATH`); the things layer's shared names (kinds, interfaces, workspaces, roles and ticks, marks, selections, the lists and objects it serves) |
| `/v1/server` | server facets | Chord's HTTP surface, `ServerRuntime`, `WorkerRunners`, `WorkerRunnerWraps`, `WorkerRefusals`, `LinkOpened`, `PageHeadScripts`, `ServerCommands`, `SessionAccess`, the base's plugin state (read only), control messages, `processLock`, token helpers, `piEnvDaemons` and pi-env's client, pi-mcp's client, Durable's and pi-ai's roots; the things layer's server side (`thingServer`, `Things`, `People`, `ThingRecords`, `ThingCleanups`, `PersonsRemoved`, ...) |
| `/v1/worker` | worker facets | `WorkerRuntime`, `WorkerBusy`, Durable's and pi-ai's roots with Durable's worker surface, `piEnvDaemons` and pi-env's client, `chord`, `hold`, `admitBySessionAccess` |
| `/v1/web` | web facets | Chord's React bindings, `PageConnection`, component tokens, `namedContext`, the page's address (`useRoute`, `currentAddress`), the link base (`LinkBase`, `useLinkHref`), sheets, popups, icons, the things layer's page side (`thingPage`, `appView`, the view host, its row components and hooks) |
| `/v1/web/kit` | the base's component implementations and the page host (the things and chrome plugins, a token's replacement) | `PageRoot`, the page host's parts (`PageShown`, `usePageStep`, ...), the registries of kinds' pages, faces and headings, the view order, the pickers' and owners' lists, the things plugin's own dialogs and moves, the tokens' props types |
| `/v1/<plugin>`, `/v1/<facet>/<plugin>` | any facet, as its facet allows | a built-in plugin's contract files (`plugins/<plugin>/contract.ts`, `contract.<facet>.ts`), bundled into each importer as a tracked copy: the harness's `thingHarness` and `thingTools` (`/v1/worker/harness`), the chrome's `useChrome`, the layout, the sessions plugin's kinds and hooks |
| `/v1/testing` | a plugin's `test/` | `testPlugin`, `testServer`, `workerScripts`, `testHarness` (`held`, `respond`, `harness`, `ask`, `results`, `sections`, `reload`, `restart`, `close`), `openPage`, `Browser`, `testModelProvider` with `callAnswer` and `callsAnswer`, `person`, `owner`, `within`, `kindServer` with `refused`, `runTool`, `toolNames`, `thingsStore`, `pageWorld`, `Place` with `TEST_PLACES`, `pluginFacet` with `builtInPlugin` (its parts in `src/api/v1/testing/`) |
| `/v1/testing/component` | a plugin's component tests (`*.test.tsx`), run with the register | `componentPage`: a page of a real Chromium on a real test server, a person signed in with a role, and on it `things`, `render`, `show`, `loaded`, `screen`, `user`, `calls`, `frames`, `moves`, `rendered` (its parts in `src/api/v1/testing/in-page/`) |
| `/v1/testing/register` | a third party's tests, loaded first with `node --import` | no names: a load hook stripping the types of an ESM `.ts`/`.mts` under `node_modules` (another plugin's contract from npm) with Node's `stripTypeScriptTypes`, and running a component test file in its page (`testing-register.ts`) |

- **Where its files live** (`src/api/v1/`): the seven entry files (`index.ts`, `server.ts`, `worker.ts`, `web.ts`,
  `web-kit.ts`, `testing.ts`, `testing-component.ts`) at the top, each re-exporting from the folders, so `package.json`'s
  exports and every import path stay
  the same; the rest in a folder by the host that loads it: `shared/` what several hosts load (`/v1`'s parts, the ids,
  `plugin`, the control messages both sides of a worker's link read, `loadProvider`, `SessionAccess`), `worker/` what
  only a session worker loads (`chord`, `hold`, `admitBySessionAccess`), `web/` what only the page loads (holds, the
  address and its history, links, sheets, popups, the viewport), `testing/` `/v1/testing`'s helpers (`testing/in-page/`
  `/v1/testing/component`'s). No file is the server's alone yet: `server/` appears with the first. A host's folder imports
  no other host's folder, `shared/` imports none, and no other host's entry reaches a host's folder
  (`test/api-surface.test.ts`), but through an entry point it loads only to read its names: the server loads
  `/v1/worker` whole (`NAMED_MODULES` in `server.ts`, about 8 MB once) so that its builds of the worker facets read
  the names from the module instead of bundling it (about 180 ms at the first worker start after each server start);
  it calls nothing of it.
- **Instances:** each process hands plugins its own instance of the base's entry points (`SERVER_MODULES` in
  `server.ts`, `WORKER_MODULES` in `worker.ts`); a contract is no such module: each importer bundles its copy, so
  editing it is a reload of its importers, never a restart. The import rules are [plugins.md](plugins.md) §1.
- **Pinned:** `test/entry-points.test.ts` pins every runtime name, `test/bases.test.ts` each base's files,
  `test/api.test.ts` the module graphs (`/v1` holds no Node module; no worker reaches `/v1/server`),
  `test/api-surface.test.ts` the boundaries (the entry points reach only `src/`, the API's host folders hold their
  host's files, the base imports no plugin but in `/v1/testing`'s helpers, no plugin's production code imports by path
  outside its folder, `package.json`'s four contract patterns; a plugin's test imports its own files, `/v1*` and
  `test/`'s helpers, which import no plugin's file), `test/host-packages.test.ts` the host packages.
- **Not exported:** `withoutAbortSignal` (work that outlives its caller runs under its object's own context, as
  `self.onLive`'s) and `pluginFile`, which Chord binds to each plugin's folder through the facet's loader, so no `/v1`
  module can pass it on: a facet imports it from `@earendil-works/chord/plugins` itself, the one Chord import a facet
  has (plugins.md §1; awaiting approval); no `terminal` facet kind.

## The test harness

Plugins test with `/v1/testing`: `testPlugin` (one facet beside the base's facet, whose `ServerRuntime` doesn't
listen, start workers or apply), `testServer` (the real server, workers as processes) and `testHarness` (one session's
worker in the test's process linked to a `testServer`, `src/api/v1/testing/test-harness.ts`), and a page's components
with `/v1/testing/component` (`componentPage`: a page of a real browser on the test server); see [testing.md](testing.md).
The base's own tests in `test/` add:

| Tool | For |
| --- | --- |
| `test/topology.ts` | server and workers as hosts in one process with the real `serverCoreFacet`, `admitRoute`, `workerCoreFacet`; `client`, `reload`, `count`. No fork, IPC or apply |
| `test/command.test.ts` | `pi-roam` as processes on a temporary home: crashes, stale sockets, hung servers |
| `npm run release:roam:local -- --out /tmp/pi-roam-release --force` (repository root) | the installed package, a third-party plugin on the installed API; it needs every system's pi-env daemon in `packages/env/bin/` first, prebuilt (CI's `env-daemons` artifacts, or a released pi-env's `bin/`), and refuses otherwise; CI runs it on Linux in `.github/workflows/pi-roam-release.yml`, with daemons built from the commit |
| `test/apply.test.ts` with `copyApp` (`test/copied.ts`) | a copy of Pi Roam as `pi-roam server`, its base files edited, applied |

Helpers: `test/support.ts` (`PROBE`, `AGENTS_PROBE` with `letIn` and `WITHOUT_SESSIONS`, `ANN`, `launch`, `launchPi`,
`childrenOf`, `temporaryHome`, `homeEnv`, `envWithHome`, `withoutXdg`), `test/until.ts` (`eventually`, `collected`; `within` is `/v1/testing`'s), `test/mutate.ts` (the mutation check; the base's own rules in `test/mutations.ts`).

Test what a plugin contributes to the base at the lowest tier that runs it: a command from its registry, as
`plugins/sign-in/test/owner.test.ts` does
(`(await t.host.registry(ServerCommands, ctx)).value.get("owner-link")!.run(ctx)`); a wrap with `workerScripts`
(`plugins/runner/test/runner.test.ts`), whose root is judged as a test server's tested root (each folder with its
`plugin.json`; `origin` `"earendil"` for Pi Roam's built-in plugins, which take `pi.*` names).

## Rules

1. **Build on the base's registries from a plugin:** an owner's command is a `ServerCommands` entry (the owner's OS
   user only; a JSON answer), a hook on links a `LinkOpened` entry returning its disposer, script for the page's head a
   `PageHeadScripts` entry (plain script, run with the page's nonce before the base's own scripts and the first paint:
   `when: "always"` on every page (the chrome's theme as this browser last saw it), `"signedOut"` only when the page's
   head read no sign-in, which the page's entry follows; a classic script sharing the page's globals, so wrapped as an
   IIFE: whoever reaches the page runs it, so no data or secret goes there; the base's own for an icon on an iPhone's home screen runs first, `home-screen-head.ts`), work that keeps a worker alive a `WorkerBusy` count,
   what a worker's end owes an `atEnd` step (check `ending` first; register before acquiring what it closes).
2. **One runner; wraps change how workers run.** A wrap running sessions elsewhere answers `pids()` and `state()` for
   its own plus `inner`'s, reports through `workerReported`, and keeps its state in its contributing object.

## Latency and cost

- **The store is synchronous SQLite:** a query blocks its process's event loop.
- **Worker memory:** the budget is [testing.md](testing.md)'s; the base serves it with the V8 flags in `install.ts`
  and no server modules in a worker.
- **Lazy:** the page base builds at the first page request or apply, base records at the first apply (or once the
  owner holds `ControlPlugins`). A server that served no page and applied nothing has paid for neither.
- **A worker start** is a fork, a lock, a store and plugin evaluation; the compile cache is flushed, so the next
  starts warm. That cache (Node's, `workers/` in the cache directory) is the worker's alone: it takes
  `NODE_COMPILE_CACHE` out of its environment first, so no command it runs fills it. A start removes other Node
  versions' folders there, and `node/`, its name until 2026-12-23, in the background (`src/cache-sweep.ts`).
  Facets compile from their code kept in the cache directory's `v8/` (Chord's `CodeCache`, the server's and every
  worker's: the start message names it), written after a facet's first run. The runner's stand-in process
  (`plugins/runner/test/stand-in.ts`) takes the worker's real IPC envelope from `src/api/v1/shared/control.ts` through `test/worker-control.ts`, without loading all of `/v1/server` per fork.
- **The composed runner** is recomposed only when the runner or a wrap changes.

## Footguns

**A worker facet importing `/v1/server`** pulls Chord's HTTP stack into every worker.

```ts
// wrong: plugins/x/worker.ts
import { hashToken } from "@earendil-works/pi-roam/v1/server";
// right: /v1 and /v1/worker only; the server does it behind a contract
```

**A second runner** is a conflict, never used. And spreading a class instance drops its methods:

```ts
// wrong
self.contribute(WorkerRunners, countingRunner);
self.contribute(WorkerRunnerWraps, (inner) => ({ ...inner, start: counted(inner.start) })); // LocalRunner is a class
// right: delegate every member
self.contribute(WorkerRunnerWraps, (inner): WorkerRunner => ({
	start: (address, ctx) => {
		starts.count += 1;
		return inner.start(address, ctx);
	},
	stop: (id) => inner.stop(id),
	retry: (id) => inner.retry(id),
	remove: (id, ctx) => inner.remove(id, ctx),
	stored: (ctx) => inner.stored(ctx),
	state: () => inner.state(),
	pids: () => inner.pids(),
	reload: (ctx) => inner.reload(ctx),
}));
```

**A closure that outlives its call keeps its scope:** V8 keeps one context per scope, so every open link would keep
its request (headers, cookie).

```ts
// wrong: inside linkOpened(table, request, close)
return () => { for (const { plugin, end } of ends) isolated(plugin, end); };
// right: made in a function of its own, given only what it needs (src/server.ts)
return ends.length === 0 ? undefined : disposerOf(ends);
```

**Revoking a device with `host.revoke`** ends shared objects on every device. Delete the sign-in's row, then
`runtime.value.closeLinks(signIn)`.

**A name taken from a factory's `principal`** is the one the person had when the object was made; the object lives on
through a rename.

```ts
// wrong
host.serve(Comments, (_params, principal, _admitted, self) => ({ add: async (text, ctx) => put(nameOf(principal), text) }));
// right: the call's
host.serve(Comments, (_params, _principal, _admitted, self) => ({ add: async (text, ctx) => put(nameOf(ctx.principal), text) }));
```

**A persisted state with a random `initial`:** initial values are never stored, so every start would make a new key
and sign every browser out. Use an empty initial value and write a generated one once; a restart test pins it.

**Holding right after an apply that reloads the runner plugin:** the next runner comes only after the old one closed.

```ts
await t.apply(ctx);
await until(await t.host.registry(WorkerRunners, ctx), (runner) => runner !== undefined, ctx);
```

**A dependency that imports by a computed path** works from source and fails in a release: the bundle has only its
chunks next to the importing module. pi-ai loads its OAuth flows (a sign-in, and every request's auth of an OAuth
credential) and Bedrock's request code that way unless a host registers literal imports;
`src/api/v1/shared/providers.ts` registers both beside `loadProvider`, on every host that loads a provider. Without
them a signed nightly's sign-ins fail with `Cannot find module …/dist/chunks/anthropic.js`; the release test loads
both on the server and a worker.

```ts
// wrong: a module Pi Roam bundles, loading by a path built at runtime
await import(new URL(`./${name}.js`, import.meta.url).href);
// right: literal imports the bundler follows into chunks of their own
registerLazyOAuthFlows();
registerLazyBedrockProvider();
```

**Linux-only facts:** relying on them makes Pi Roam fail on an Android phone whose kernel lacks
`/proc/<pid>/task/<pid>/children` and which refuses hard links. A process says its state over IPC or a marker file;
a private file is written with `writePrivate` (temporary, synced, renamed).

## Reference code

Under `apps/roam/`:

- `src/server.ts` `serverCoreFacet`: serving registries: one value, first wins with a reported conflict, a
  list in plugin order, keyed by name.
- `src/server.ts` `linkOpened`, `disposerOf`, `isolated`: each plugin's hook on its own; a disposer that
  keeps no request.
- `src/server.ts` `admitRoute`; `src/api/v1/worker/admit-by-session-access.ts` `admitBySessionAccess`: live
  admission over `SessionAccess`.
- `src/server.ts` `usedRunner` (recomposed only on an identity change; `next` waits with `until`);
  `closeAll` (last first, each runs, one `AggregateError`).
- `src/worker.ts` `workerRuntime` (the process values with their ending), `workerEnding` (latch, `allSettled`, then
  `close`), `workerCoreFacet`.
- `src/current-workers.ts`; `src/followed-value.ts` (a `self.follow` source); `src/app.ts` (`PiRoamPrincipal`, `callerKey`).
- `src/api/v1/index.ts` `contribute`, `until`.
- Contracts to cite per field: `src/api/v1/server.ts` (`ServerRuntime`; `WorkerRunner`, `WorkerRunnerWrap`; `newToken`,
  `hashToken`, `matchesHash`); `src/api/v1/worker.ts` (`WorkerRuntime`, `WorkerBusy`);
  `src/api/v1/shared/session-access.ts`, `shared/check-value.ts`, `worker/chord-scope.ts`.
- The server's start: `src/server.ts` `startServer` (the route, the `ServerRuntime` value, the core facets).
- Tests: `test/until.ts`; `src/api/v1/testing/test-server.ts` (`testPlugin`, `testServer`).

## Don't copy

- `src/api/v1/testing/test-server.ts` (`serverStubs`) and `test/topology.ts` (`topology`) build the server's runtime
  value `src/server.ts` builds: the same lines three times. A worker's is `workerRuntime` (`src/worker.ts`).
- `src/route-recovery.ts` (`Unsettled`): five booleans where a tagged state belongs.
- `src/server.ts` `startServer` (230 lines): a map of the start, not a model of function size.
- `src/api/v1/shared/providers.ts`: the one sanctioned dynamic import in server and worker code (memory, measured). The
  page's base code has its own, `src/web/engines.ts`: KaTeX, Pele and Shiki each by a literal `import()`, a lazy page
  module of Chord's (a chunk of its own, fetched at its first use; page.md "Markdown", its cost in its commit).
  `shared/with-ticks.ts`: use it, don't copy its types.

## Planned

- `reportError` records on telemetry with [ERNDL-715 Telemetry](https://linear.app/earendil/issue/ERNDL-715).
- Windows, in progress: every command says so first (`WINDOWS_IN_PROGRESS` in `src/bin.ts`), and each refusal of what
  Windows does not have yet carries the same words, "Pi Roam on Windows is in progress (ERNDL-1059)", so a search finds
  them all: the ssh plugin's SSH hosts (`runtime.ts`: a Unix socket broker, master connections). The secrets plugin's
  built-in key vault works there, its key unencrypted and protected only by the profile's access list (`file-vault.ts`,
  `WINDOWS_KEY_FILES`), which the same first words say; a key wrapped by the system (DPAPI) or an access list Pi Roam
  sets and checks is later work. The processes remain: a stop that has to kill ends each process at once (any signal is
  `TerminateProcess`; a negative pid ends its leader alone), so does a stop of a server that only starts (its
  supervisor's; a running one closes itself), and detached workers outlive a crashed server until their link drops:
  [ERNDL-1059 Platform hardening of the command channel: Windows named pipes, the takeover
  guard](https://linear.app/earendil/issue/ERNDL-1059).

## Where to read next

| To understand or debug | Read |
| --- | --- |
| a server process value | `src/api/v1/server.ts` (`ServerRuntime`), `src/server.ts` (`startServer`) |
| a worker process value | `src/api/v1/worker.ts` (`WorkerRuntime`), `src/worker.ts` (`open`, `workerEnding`) |
| a command | `src/bin.ts` (usage, `status`), `src/local-socket.ts` (`ServerStatus`), `plugins/control/server.ts` |
| how workers run | `plugins/runner/{local-runner,worker-process,server,worker}.ts`; `src/server.ts` (`usedRunner`, `startWorker`) |
| apply, restart needed | `src/applying.ts`, `src/base-code.ts`, `test/apply.test.ts`, `test/bases.test.ts` |
| a restart refused, the supervisor's tries | `src/start-check.ts`, `src/supervisor.ts`, `plugins/control/restart.ts`, `test/start-check.test.ts`, `test/command.test.ts` ("the supervisor") |
| links and sign-ins at the route | `src/links.ts`, `src/route-recovery.ts`, `plugins/sign-in/sign-ins.ts` |
| an API name | `target-api.md` §2, `test/entry-points.test.ts`, `test/api.test.ts` |
| release, worker flags | `src/install.ts`, `test/release/release.test.ts` |
| what a release loads late (pi-ai's OAuth flows, Bedrock) | `src/api/v1/shared/providers.ts`, `test/plugins/probe/late-loads.ts`, `test/release/release.test.ts` |
| where a pi-env daemon comes from | `src/daemons.ts`, `test/daemons.test.ts`, `scripts/release-local.ts` (`missingDaemons`) |
| the harness | `src/api/v1/testing.ts` and `src/api/v1/testing/`, `test/{topology,support,until,copied,mutate,mutations}.ts` |
| component tests | `src/api/v1/testing-component.ts`, `src/api/v1/testing/in-page/` (`component-page.tsx`, then `stage.ts`, `run-in-page.ts`), `test/component-tests.test.ts` |
| the page base | [page.md](page.md); `src/web/page.tsx`, `page-facet.ts`; `src/api/v1/web/{route,links,page-history,sheet,popup,viewport,held}.ts` |
| commands and keys | target-api §21 "Commands and keys"; `src/api/v1/web/{commands,scope-walk,command-scope,key-bindings,key-dispatch,key-events,pending-key,popup,overlay-wrappers}.ts`, `src/api/v1/shared/key-names.ts`; `test/key-dispatch.component.test.tsx` on `test/plugins/commands-probe/` |
| Chord's routes, workers, reload | Chord `docs/design.md` §23 and §21, `docs/http-workers/book.md` |
