# @earendil-works/pi-env

Remote execution environments for [Pi Durable](../durable): an agent's tools run on another machine, usually over SSH,
while the Durable worker, its storage and credentials stay local.

- `pi-env` (`daemon/`): a small Rust program that runs on the remote machine. It speaks a framed protocol on stdin and
  stdout ([docs/protocol.md](docs/protocol.md)) and performs file operations and commands there.
- `RemoteExecutionEnv`: a Durable `ExecutionEnv` that talks to the daemon through a `Connection`. Its results match
  `NodeExecutionEnv` running on the remote machine; only error messages may differ
  ([docs/semantics.md](docs/semantics.md)).

```ts
import { acceptHostKey, connectSsh, RemoteExecutionEnv, scanHostKey, sshConnection } from "@earendil-works/pi-env";

const target = { host: "gpu-box", knownHostsFile: "/data/ssh/known_hosts", hostKeyAlias: "pi-env-gpu" };
// Once: show the host's key fingerprint to the owner, who compares it out of band and accepts it.
const { lines, fingerprints } = await scanHostKey(target);
await acceptHostKey(target, lines);

// Detects the remote system, deploys the daemon if missing (named by its SHA-256 and verified before every start),
// and returns a connection that starts it over ssh.
const { connection } = await connectSsh(target);
const env = new RemoteExecutionEnv({ connection, id: "pi-env:gpu", cwd: "/home/me/project" });

// Or lazily: nothing happens until the first operation, which detects, deploys and connects. A failure (no network,
// untrusted host key) is that operation's error, and the next operation tries again.
const lazy = sshConnection(target);
const lazyEnv = new RemoteExecutionEnv({ connection: lazy.connection, id: "pi-env:gpu", cwd: "/home/me/project" });
```

The package ships the daemon for every supported remote system in `bin/`. `ssh` runs with `BatchMode`, strict host-key
checking against the application's own known-hosts file under a fixed alias, no forwarding of any kind, no shared
connections (but an application's own master, `controlPath`) or configured commands, and without forwarding the local locale. On Windows, detection and deployment go
through PowerShell, and the daemon starts through the server's default shell (cmd.exe or PowerShell).

`env.listFiles(path, options, context)` lists the tree below a directory in the daemon, as `fd --hidden --exclude .git`
does without following symbolic links: files, directories and links as relative `/` paths, skipping what git ignores
inside work trees, bounded by `maxEntries`, `maxBytes` and `timeoutMs` with a `truncated` flag, and stopped by aborting
the context. It is Durable's optional `ExecutionEnv.listFiles`. A daemon released before it reports `not_supported`
(`hello.features` lacks `listFiles`), and callers fall back to their own walk. For local sessions,
`LocalExecutionEnv` is `NodeExecutionEnv` plus `listFiles` and `openFileSearch` through a daemon on the same machine.
`DaemonCommandsExecutionEnv`, with the same options and a terminal `profile`, runs its `exec` in the daemon too, in
that profile's shell (else the machine's shell for commands), and ends everything a command started on a timeout, an
abort or `cleanup()` also on Windows (a job object per command), where Node's `taskkill /T` misses processes whose
parent exited; its files stay Node's:

```ts
const local = new Connection({ command: [localDaemon()] }); // owned by the caller; close() it at shutdown
const env = new LocalExecutionEnv({ cwd: "/home/me/project", connection: local });
const listing = await env.listFiles(".", { exclude: ["node_modules"] }, context);
// { ok: true, value: { entries: [{ path: "src", kind: "directory" }, { path: "src/a.ts", kind: "file" }], truncated } }
```

The deployed daemon goes to the remote's Tools folder, where its system keeps such files
([docs/paths.md](docs/paths.md)): `~/Library/Application Support/Pi/tools` on macOS, `~/.local/share/pi/tools` on Linux and Android (pi-env
follows no `XDG_*` variable), `%LOCALAPPDATA%\Pi\tools` on Windows. `remoteToolsDir(remote)` names
it for a detected system; `envPathsOn(platform, env, home)` gives pi-env's folders (data, state, Tools) on any
platform, and `pi-env paths` prints them on a machine.

`nodePlatform(await connection.info())` gives the remote system in Node's names (`win32`, `darwin`, `x64`, `arm64`),
as `process.platform` and `process.arch` spell them.

`openTerminal(connection, options)` runs a shell, a terminal profile (`profile`; by default the machine's, the user's
login shell on Unix), in a pseudo-terminal of the daemon: raw output, input, resizing and its exit code, for
interactive terminals. `localDaemon()` is the daemon for this machine, for terminals without SSH (`new Connection({ command: [localDaemon()] })`). On Windows the terminal is a
pseudo-console of Microsoft's console host, which the daemon bundles (docs/protocol.md), and the default shell is
PowerShell. `terminal.foreground()` answers what is in front: the program (a
shell at its prompt), a job it started, or, on Windows, which has no process groups, `unknown`: a program may be
running there, so ask before killing it. A Windows daemon released before it fails the open with `not_supported` (`hello.features` lacks `pty`).

`listTerminalProfiles(connection, { refresh?, complete? })` lists the machine's terminal profiles as the daemon knows
them: its shells and shell-like programs, each `{ id, name, language }` (`name` unique on the machine; `language`: what
a command is written in, `bash`, `zsh`, `pwsh`, `powershell` for Windows PowerShell 5.1, `cmd`, ...), the ids of the
machine's shell for commands and of the shell terminals open, and whether the lookup is `complete`. The daemon lists
what file checks find at once (both defaults among it) and adds what programs it starts find (on Windows Git Bash of
the `git` on `PATH`, WSL distributions); `complete: true` waits for those. How each profile starts stays in the daemon:
a client names one by its `id`. Unix lists bash and the user's `SHELL`; Windows lists one PowerShell (7, else Windows
PowerShell), Command Prompt, Git Bash and every WSL distribution. The daemon can find more shells (`/etc/shells`, the
other PowerShells, MSYS2, Cygwin), switched off for now.
`openTerminal(connection, { profile })` starts a profile's shell as a person starts it there (a login shell on Unix and
for bash builds on Windows), and `new RemoteExecutionEnv({ profile })` runs string commands in it (PowerShell as pi's
`powershell` tool runs it, `cmd` with the command line as written). Without a profile a string command runs in the
machine's shell for commands: on Unix bash, on Windows PowerShell 7, else Windows PowerShell. Daemons released before
profiles have no feature `terminalProfiles`: the list and a terminal fail with `not_supported`, a command with
`shell_unavailable`.

```ts
const { execution } = await listTerminalProfiles(connection);
const env = new RemoteExecutionEnv({ connection, id, cwd, profile: execution });
```

With `keep: { scope, tag? }`, the program outlives the connection, as under `dtach`: a holder process on the machine
keeps it and the last 4 MiB of its output. `listTerminals(connection, scope)` lists a scope's kept terminals,
`attachTerminal(connection, { scope, id, from, onData })` reattaches and replays the output from an offset (`onData`
gets each chunk's offset), `terminal.detach()` ends an attachment and `closeTerminal` (or `terminal.close()`) kills the
program. When discarding a scope, stop opening terminals in it, then use `await closeTerminal(connection, scope, id)`
for each listed terminal, including ended ones. Closing the connection only detaches. A daemon released before kept
terminals (on Windows, before Windows' kept terminals) reports `not_supported` (`hello.features` lacks `keptPty`). On
Windows the holder is reached through a named pipe; a daemon started in a job that forbids leaving it (an SSH server's,
say) keeps its holders in that job, which may end them with the connection.

```ts
const terminal = await openTerminal(connection, { cwd, cols: 80, rows: 24, keep: { scope: "p4" }, onData });
// Later, from another connection:
const [kept] = await listTerminals(connection, "p4");
const again = await attachTerminal(connection, { scope: "p4", id: kept.id, from: seen, onData });
```

`openProcess(connection, options)` runs a program with plain pipes, for programs that speak a protocol on stdin and
stdout, such as an MCP server: `write()` and `closeStdin()` for its input, raw stdout and stderr bytes through
`onStdout` and `onStderr`, `close()` to kill its process group, and `exited` for its exit code. When the program exits,
what it started in its process group is killed too, so a wrapper such as `npx` leaves nothing running. Nothing is
echoed, translated or merged, unlike a terminal; it works on every supported system. A daemon released before it fails
the open with `not_supported`. `argv` runs as an `exec` argv command does: on Windows, batch files such as `npx.cmd` are
refused, as Node refuses them without a shell, so callers start them through `cmd.exe`.

```ts
const server = await openProcess(connection, {
	cwd: "/home/me/project",
	argv: ["npx", "-y", "@modelcontextprotocol/server-filesystem", "."],
	onStdout: (bytes) => parser.push(bytes),
});
server.write(`${JSON.stringify(initialize)}\n`);
```

`connectionFetch(connection, options)` returns a standard `fetch` whose requests leave from the connection's machine,
so servers only it reaches (its `localhost`, a VPN it is in) answer ([docs/http.md](docs/http.md)): the operating
system's trust store, its proxy variables (loopback always direct), streamed response bodies that wait on the machine
while unread, `signal` and `redirect` as `fetch` has them. It starts `pi-env http` there at the first request and
again after the program ended or a request failed as lost; a failed request is never resent. `close()` ends it.
`openHttp(connection, options)` is the level below: one program, whose requests fail as lost once it ended. A daemon
released before them fails with `not_supported`.

```ts
const machine = connectionFetch(connection);
const response = await machine.fetch("https://mcp.corp.internal/mcp", { method: "POST", headers, body });
```

A `Connection` starts its daemon with a command (`command`, which gets `serve --token <hex>` appended) or opens a byte
stream to one some other way (`transport`): a function of the token that resolves to `{ write, close }` and reports the
daemon's bytes, diagnostic text and the stream's end through the events it is given. The stream is what the daemon's
stdout is: its sync line `PI-ENV <token>\n`, then frames, chunked anyhow; closing it ends the daemon's work except
kept terminals, as stdin EOF does; a `close` returning a promise tells when the stream is gone. Both get a signal that aborts
when the connection closes, so a start in flight (a detection, an upload) stops, and `await connection.close()`
resolves once the start and the connection's transports have stopped. Framing, keepalive and lost-connection handling are the same for
both. p2 uses it for a
machine running `pi-env agent`, reached through a relayed channel:

```ts
const connection = new Connection({
	transport: async (token, events) => {
		const socket = await openChannel(); // anything carrying bytes both ways
		socket.send(JSON.stringify({ type: "pi-env", token }));
		socket.on("message", (bytes) => events.data(bytes));
		socket.on("close", () => events.end("channel closed"));
		return { write: (bytes) => socket.send(bytes), close: () => socket.close() };
	},
});
```

Supported remote systems: Linux, macOS, Android (Termux) and Windows, on x86-64 and arm64. On Windows, string commands
run in PowerShell unless a `profile` names another shell (Git Bash's profile id is its path); argv commands run
directly.

## Development

`npm run build:daemon` builds the daemon with Cargo. Build it before running apps from a source checkout: `bin/` holds
the released daemons only in the published package, so `localDaemon()` falls back to the newest build in
`daemon/target` (p2's `@` file completion needs it). The tests talk to `daemon/target/debug/pi-env` over a pipe, or to
the binary named by `PI_ENV_DAEMON` (CI tests the release builds this way). They run Durable's env conformance suite
against `RemoteExecutionEnv` and compare random operation sequences and Durable's tools against `NodeExecutionEnv` on
the same machine. `test/ssh-external.test.ts` runs the suite over a real SSH server when `PI_ENV_SSH_HOST` is set.

A Windows build of the daemon downloads Microsoft's console host (the NuGet package
`Microsoft.Windows.Console.ConPTY`, pinned by version and SHA-256 in `daemon/build.rs`) with `curl` and embeds it.
Without network access, set `PI_ENV_CONPTY_PACKAGE` to a copy of the `.nupkg`; it is checked all the same. Its license
is in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
