# Changelog

## [Unreleased]

### Breaking Changes

- A string command without `profile` runs in the machine's shell for commands (`terminalProfiles`' `execution`): on Windows PowerShell 7, else Windows PowerShell, no longer Git Bash; pass Git Bash's profile (its id is its path) for bash there. Unix is unchanged (`/bin/bash`, else `bash` on `PATH`, else `/bin/sh`).
- `exec` takes no `shellPath`, and `RemoteExecutionEnv`, `DaemonCommands` and `DaemonCommandsExecutionEnv` no longer take it: a string command runs in the terminal profile `profile` names (an id from `listTerminalProfiles`), else in the machine's shell for commands. A daemon given `shellPath` refuses it (`EINVAL`) rather than run another shell. Without it, a legacy WSL `bash.exe` no longer reads commands on stdin.
- `openTerminal` takes no `argv`, and `pty` refuses it (`EINVAL`): a terminal starts a terminal profile (`profile`, an id from `listTerminalProfiles`), else the machine's default for terminals. Type a program into the shell to run it there (`exec <program>` ends the terminal with it).
- `RemoteTerminal.foreground()` answers a tagged `TerminalForeground`: `{ kind: "program" }` (a shell at its prompt; before, `undefined`), `{ kind: "job", pid, name? }` (before, `{ pid, name? }`) or `{ kind: "unknown" }`, which a Windows daemon answers since Windows has no process groups. Treat `unknown` as possibly busy. The daemon's `ptyForeground` answers the same tagged shape (`{ kind, pid?, name? }`) instead of `{ foreground }`.

### Added

- Terminal profiles: `listTerminalProfiles(connection)` (`terminalProfiles`) lists the machine's shells (one PowerShell, 7 else 5.1, Command Prompt, Git Bash and each WSL distribution on Windows; bash and the user's `SHELL` elsewhere), each `{ id, name, language }` (names unique on the machine), and names the profiles commands run in and terminals open by default. A client names a profile by its id; how it starts stays in the daemon. The daemon looks them up as it starts, in two phases: file checks (milliseconds, both defaults among them) published at once, then probes that start programs (on Windows Git Bash of the `git` on `PATH`, WSL distributions; parallel, each bounded to 5 s, its output too); `complete` says whether they ended, `complete: true` waits for them, `refresh: true` looks again. A relative folder on `PATH` is skipped. A `cmd` command with a line break inside is refused rather than cut to its first line. `openTerminal({ profile })` (an id) starts one as a person starts it (a login shell on Unix and for bash builds on Windows); `RemoteExecutionEnv({ profile })` and `DaemonCommandsExecutionEnv({ profile })` run string commands in it: PowerShell with `-NoProfile -NonInteractive`, UTF-8 output, no progress bars or color codes, PowerShell 7's exit codes from both PowerShells (Windows PowerShell 5.1's error records for a program's redirected stderr not counted as failures, as pi's `powershell` tool does) and a refusal (`spawn_error`) for a command too long for a Windows command line, as in pi's `powershell` tool; `cmd` with the command line as written; WSL through `wsl.exe --exec bash -c`. `hello.features` lists `terminalProfiles` (`docs/protocol.md`).
- `pi-env http --token <hex>`: a mode that makes HTTP/1.1 requests from the machine it runs on (servers on its `localhost` or inside its VPN), over the wire protocol with an `http` operation: the response head and streamed body as events, cancellation, Node's error codes, the operating system's trust store, `https_proxy`/`http_proxy`/`no_proxy`, and idle connections reused for 30 s (`docs/http.md`). `connectionFetch(connection, options)` returns a standard `fetch` whose requests leave from that machine, starting the program at the first request and again after it ended; `openHttp(connection, options)` starts one program. Response bodies flow within a 1 MiB window the client grants as it reads (`httpCredit`), loopback hosts never go through a proxy, and `timeoutMs` is one deadline up to the response head. `hello` reports `exe`, the daemon binary's full path (`RemoteInfo.exe`).
- `EnvPaths.uploads` and `remoteUploadsDir(info)`: the Uploads folder of p4's sessions on a machine (`~/Library/Application Support/Pi/uploads` on macOS, `~/.local/share/pi/uploads` on Linux, `%LOCALAPPDATA%\Pi\uploads` on Windows; `docs/paths.md`). `hello` reports `dataHome`, `LOCALAPPDATA` on Windows (`RemoteInfo.dataHome`).
- Terminals on Windows: `openTerminal` (`pty`) runs the program in a pseudo-console of Microsoft's console host, which the Windows daemon embeds (`OpenConsole.exe` and `conpty.dll` from the NuGet package `Microsoft.Windows.Console.ConPTY`, pinned in `daemon/build.rs`, written on first use to `conpty-<hash>` in the Tools folder). Unlike Windows' own `conhost.exe`, it passes the program's escape sequences through as written. The program runs in a job object of its own; the default shell is PowerShell 7, else Windows PowerShell or `ComSpec`. `ptyForeground` answers `unknown` on Windows. `hello.features` lists `pty`; `openTerminal` fails with `not_supported` on a Windows daemon released before it.
- Kept terminals on Windows: the holder (`pi-env hold`) runs outside the daemon's job objects and console, keeps its metadata in `<TEMP>\pi-env-<user>` and is reached through a named pipe that only the user may open, so a kept terminal outlives the daemon and the process that started it, as on Unix. A program killed by `ptyClose` reports exit code 1 there (137 on Unix). A daemon started in a job that forbids leaving it (an SSH server's, say) keeps its holders in that job.
- `DaemonCommandsExecutionEnv`: `LocalExecutionEnv` with its commands in the daemon, so a timeout, an abort or `cleanup()` ends everything a command started, also on Windows, where Node's `taskkill /T` misses processes whose parent exited. Files stay on Node.
- `pi-env install --managed-by NAME` records who installed the agent (`managedBy` in `agent.json`), kept by later installs without it; `install` also records the installed binary's `version`. `status` reports `managedBy`, `version` and `principalId` (`docs/agent.md`).
- `pi-env install --force` replaces the installed binary whatever its version. `pi-env uninstall --keep-registration` keeps the machine registered at Radius, and `uninstall --force` goes on when the gateway cannot unregister it.
- `pi-env` without a command prints the setup commands' options too, so installers can tell which options a pi-env has.

### Changed

- `piFoldersOn` puts the config family folder on Windows in `<home>\.config\pi`, as on macOS (`docs/paths.md`).
- The folders below Pi's family folders are lower case on every system: `Pi/env` and `Pi/tools` on macOS, `Pi\env`, `Pi\tools`, `Pi\logs` and `Pi\cache` on Windows, as on Linux (`docs/paths.md`). macOS's and Windows' file systems ignore case by default, so existing folders keep working.
- `pi-env install` no longer downgrades: it replaces the installed binary only when none is installed, its version is unknown, or the running binary is newer. A daemon built with `PI_ENV_BUILD=<YYYYMMDDhhmm>` (CI's builds for the Mac app and the command-line install) has the version `<release>-build.<build>`, newer than that release. When nothing would change (the enrollment and binary kept, the same name, the same service running), it neither stops nor restarts the agent. Its last line adds `changed` and `binary` (`replaced` or `kept`).
- `pi-env uninstall` unregisters the machine at Radius by revoking its grant (`POST /v1/oauth/revoke`) before it removes anything, and fails without removing anything when the gateway can't do that. Its output adds `unregistered`.

### Fixed

- On Windows a caller without a console of its own (a detached process such as Pi Roam's session workers, a GUI app) no longer opens a console window for the daemon or `ssh`: they start hidden (`windowsHide`).

- A daemon that takes longer than 30 s to answer `hello` (a VM booting without KVM, say) no longer fails with `pi-env connection timed out`: the 30 s silence limit starts after `hello`, and only the 60 s start limit bounds the start ([#12648](https://github.com/earendil-works/pi/issues/12648)).
- Kept terminals release the pseudo-terminal and input thread when the program exits, without losing replay. Closing the last terminal in a scope removes its empty runtime folder.
- On Windows, aborting an `exec` command, its timeout and a lost connection kill everything the command started. Before, processes whose parent had already exited, such as `sleep` under Git Bash's `bash.exe` launcher, kept running. Each command now starts suspended and runs once it is in a job object of its own, so not even a child started at once escapes the job; kills no longer start `taskkill`. The Store's PowerShell and WinGet keep their children in the job (they left every job). Where no job can be set up, `exec` and `process` run the program anyway instead of failing. Closing a connection on Windows gives the daemon up to 2 s to end what its commands started before it is terminated, as `SIGTERM` does elsewhere. What a command leaves in the background after it settled keeps running, as before.
- On Windows, a background process an `exec` command left running no longer keeps the daemon's stdout open after the daemon exits, which kept an SSH connection open until that process ended: commands inherit only their own standard handles.
- A kept terminal's holder that can't take a connection (out of file descriptors, say) waits a second and tries again instead of retrying at once at full CPU.

## [1.10.0] - 2026-12-11

### Breaking Changes

- pi-env keeps its files where each platform expects them (`docs/paths.md`): the deployed daemon goes to the remote's Tools folder (`~/Library/Application Support/Pi/Tools` on macOS, `~/.local/share/pi/tools` on Linux and Android, `%LOCALAPPDATA%\Pi\Tools` on Windows) instead of `~/.pi/mobile/tools`, which is left as it is. `pi-env agent` keeps its enrollment, credentials, forwards and installed binary in its data directory (`~/Library/Application Support/Pi/Env`, `~/.local/share/pi/env`, `%LOCALAPPDATA%\Pi\Env`) and `agent.log` and `status.json` in its state directory (`~/Library/Logs/Pi/Env`, `~/.local/state/pi/env`, `%LOCALAPPDATA%\Pi\Logs\Env`) instead of `~/.pi/env`; `--state DIR` still keeps everything in one directory. A machine already enrolled in `~/.pi/env` keeps it, as if `--state ~/.pi/env` were given, unless it is enrolled in the new data directory too (that one wins); only machines enrolled anew use the new directories (`docs/agent.md`). `status` reports `dataDir` beside `stateDir`. On Linux and Android pi-env follows no `XDG_*` variable, so every shell, `ssh` command and service manager finds the same enrollment; one that would move its folders is named in a warning.

### Added

- `pi-env paths [--state DIR] [--json]` prints the agent's data and state directories and the Tools folder.
- `piFoldersOn(platform, env, home)`, `envPathsOn(platform, env, home)` and `remoteToolsDir(remote)`: the family folders of Pi's tools per kind (config, data, state, cache) and pi-env's folders on any platform, and the Tools folder of a detected remote system. `RemotePlatform.dataHome` is the remote's `LOCALAPPDATA` (Windows) when it is an absolute path cmd.exe can take literally.

### Changed

- File search (`searchQuery`) ranks names starting with the query with names equal to it, shallower entries first and an equal name before a start at the same depth: `dev` finds `Development/` before a `DEV.md` five folders down.

### Fixed

- `detectPlatform` refuses a remote home that is not an absolute path, and starting a daemon on Windows through cmd.exe refuses a path with characters cmd.exe interprets.
- Input written to a kept terminal right after `openTerminal` or `attachTerminal` returned could be dropped: the daemon reported the terminal before `ptyWrite` could reach it.

## [1.9.1] - 2026-12-10

### Added

- `openFileSearch` on `RemoteExecutionEnv` and `LocalExecutionEnv`: a fuzzy search for files and directories below a directory through the daemon (`searchOpen`, `searchQuery`, feature `search`). The daemon walks the tree once in the background into a compact tree (about 40 bytes per entry), cheapest directories first (hidden ones count deeper, deferred ones such as `node_modules` are read only once a query names them), and ranks each query next to the files with nucleo; only the best matches cross the connection, with the characters the query matched (`marks`) for highlighting. A query naming a directory (`src/ma`) is answered below it.
- Kept terminals (feature `keptPty`, Unix): `openTerminal`'s `keep: { scope, tag? }` runs the program under a holder process that outlives the connection and keeps the last 4 MiB of output; `attachTerminal` reattaches from an output offset, `listTerminals` and `closeTerminal` list and kill a scope's kept terminals, `RemoteTerminal.detach()` ends an attachment. `onData` gets each chunk's output offset. The daemon's `ptyAttach`, `ptyList` and `ptyClose` operations and `pty`'s `keep` (`docs/protocol.md`).

## [1.9.0] - 2026-12-09

### Breaking Changes

- `Transport.close` returns `void | Promise<void>`: a transport whose close returns another value (such as `() => socket.end()`) needs a block body.

### Added

- `SshTarget.identityAgent`: the agent socket keys come from (`IdentityAgent`), such as an application's own `ssh-agent`; with `identityFile` naming the public key, only that agent key is offered.
- `SshConnectOptions.binary` may be a function of the detected remote system, so an application carrying daemons of its own picks the remote's after detection.
- `SshTarget.controlPath`: the socket of a master connection the application keeps; the connection runs over it (`ControlMaster=no`) and needs no credentials of its own, such as a password only the application's server holds.
- `Connection.close()` returns a promise that resolves once a start in flight stopped and every transport the connection opened is gone: a daemon started by `command` has exited, and a transport whose `close` returns a promise has settled it.
- `command` and `transport` get an `AbortSignal` that aborts when the connection closes; `sshConnection` passes it to detection and deployment, so closing stops their `ssh`. `detectPlatform` and `deployDaemon` take an optional `signal`.

### Changed

- `ssh` runs with every source of host-key trust besides the application's own known-hosts file turned off and no automatic pin updates (`KnownHostsCommand none`, `VerifyHostKeyDNS no`, `UpdateHostKeys no`), whatever the `ssh` configuration says; with `identityAgent`, authentication is public keys only (no GSSAPI, host-based, PKCS#11 or keyboard methods, no keys added to the agent).
- `pi-env agent` reaches Radius with the hybrid post-quantum key exchange X25519MLKEM768 (rustls with aws-lc-rs), so recorded traffic stays safe if X25519 or P-256 is broken; a gateway without it falls back to a classical key exchange.

### Fixed

- Fixed an `ssh` run for detection or deployment rejecting at its timeout before the killed `ssh` exited; it now settles once `ssh` is gone.

## [1.8.0] - 2026-12-03

### Added

- `RemoteExecutionEnv.flushDir` and the daemon's `fsyncdir` operation (feature `fsyncdir`): a directory's list of names flushed to disk, Durable's new `FileSystem.flushDir`. A daemon released before it reports `not_supported` ([#12683](https://github.com/earendil-works/pi/issues/12683)).
- `pi-env agent`: the daemon as a Radius relay host. `pi-env install` enrolls the machine with Radius (an enrollment code on stdin, `PI_ENV_CODE` or the device flow) and installs a user service (systemd user unit, LaunchAgent, scheduled task or Termux:Boot); the agent then serves pi-env sessions and HTTP/WebSocket port forwards (private, or public for anyone with the link) to the owner through Radius, with no open port. `enroll`, `status` and `uninstall` manage it (`docs/agent.md`).
- `Connection`'s `transport` option: a connection over any byte stream to a daemon (`Transport`, `TransportEvents`) instead of a command, such as a Radius client channel to a machine running `pi-env agent`.
- `runDaemon`: runs a deployed daemon once over SSH with arguments and stdin (for one-shot commands such as `pi-env install`).

### Fixed

- Fixed shell commands on Windows remotes running only partly, with exit code 0, under Git Bash when longer than about 8 KB or made of newline-separated words without spaces; the daemon now passes them in the `PI_BASH_COMMAND` environment variable, as `NodeExecutionEnv` does ([#12704](https://github.com/earendil-works/pi/issues/12704))

## [1.7.0] - 2026-11-27

### Fixed

- A terminal's background jobs no longer outlive it: when its shell exits, or the terminal is closed (`RemoteTerminal.close()`, a cancelled `pty`, a lost connection or the daemon's exit), every process of its session is killed on Linux, Android and macOS, not only the shell's process group (a shell with job control puts each background job, `sleep 60 &`, in a group of its own). Commands of `exec` and `process` are ended the same way. A program that left the session (`setsid`, a daemon) is not reached; a process id found for the session is checked again when it is signalled: held through a pidfd on Linux where `pidfd_open` works, else (macOS, Android, older kernels) checked right before the signal, which leaves a small window. A `pty` or `process` program's registration is its own: a later program that gets the same process id is never forgotten or signalled by the earlier one's late close or cleanup (`exec` commands still forget and kill by process id after they are reaped)

## [1.6.1] - 2026-11-25

### Fixed

- Fixed `RemoteExecutionEnv` text line readers rescanning an incomplete line after every read, which made long lines take time quadratic in their length ([#12224](https://github.com/earendil-works/pi/issues/12224))

## [1.6.0] - 2026-11-20

### Fixed

- `RemoteExecutionEnv.listDir()` leaves out an entry removed between enumeration and `lstat` instead of failing, like `NodeExecutionEnv.listDir()` and both directory readers. Names that are not valid UTF-8, which `lstat` also reports as missing, are now left out the same way instead of failing the listing, as the directory readers already did ([#11994](https://github.com/earendil-works/pi/issues/11994))
- Fixed the end of a program's output going missing when the program exited while the link was backed up: the daemon stopped reading 100 ms after the exit even though the rest still sat in the pipe, so `exec` without an output window, `pty` and `process` could lose up to one pipe buffer (64 KiB on Linux). Reading now continues while the link holds output back

## [1.5.2] - 2026-11-10

## [1.5.1] - 2026-11-09

### Added

- The daemon's `process` operation runs a program with plain pipes for stdin, stdout and stderr, for programs that speak a protocol on stdin and stdout such as MCP servers: `processWrite` and `processCloseStdin` feed its stdin in arrival order, output arrives as raw bytes per stream, and cancelling, a lost connection or the program's own exit kills its process group (on Windows, its job object), so a wrapper such as `npx` that exits leaves nothing running. `hello` reports it in `features`. `openProcess()` returns a `RemoteProcess`; daemons released before it fail the open with `not_supported`. Unlike terminals, it works on Windows too.

### Fixed

- An aborted or timed-out request no longer waits for a remote host that does not answer: aborting while the connection starts rejects at once with `aborted`, a sent request settles as `aborted` if the daemon does not answer its cancel within a second, `RemoteExecutionEnv.exec` enforces its timeout locally as well, and file operations stop waiting for the connection when aborted. `ssh` gets `ConnectTimeout=15`, so a host that is down fails a start within 15 s.
- On Windows, an `exec` command's output readers stop once the command has settled, also while a descendant keeps a pipe open without writing; they stayed blocked until it exited, because cancelling a blocked read did not reach the standard library's overlapped pipe I/O.

## [1.5.0] - 2026-11-02

### Breaking Changes

- `RemoteWatcher` follows Durable's `FileWatcher`: `close(context)` is `stop(context)`, and its changes are tagged (`{ kind: "paths", paths }`, `{ kind: "overflow" }`, `{ kind: "failed", error }`). The daemon's `watch` protocol is unchanged. Migration: `await watcher.close(ctx)` becomes `await watcher.stop(ctx)`; test `change.kind` instead of `"overflow" in change` or `"error" in change`.

### Fixed

- `exec` and `pty` fail with `spawn_error` instead of hanging when the daemon cannot start a helper thread (for example at a cgroup task limit); the started command is killed and reaped ([#11433](https://github.com/earendil-works/pi/issues/11433)).
- `Connection.close()` on Unix no longer leaves running commands behind: the daemon used to die from the client's `SIGTERM` before killing its process groups. It now kills them on `SIGTERM`, `SIGINT` or `SIGHUP` before exiting.

## [1.4.0] - 2026-10-21

## [1.3.0] - 2026-10-15

## [1.2.0] - 2026-10-12

### Added

- The daemon's `listFiles` operation: a bounded, cancellable, gitignore-aware listing of a directory tree (files, directories and unfollowed symlinks); `hello` reports it in `features`, and older daemons answer `not_supported` without a request.
- `RemoteExecutionEnv.listFiles` and `LocalExecutionEnv`, a local `ExecutionEnv` on a pi-env daemon connection with the same operations.
- `nodePlatform(info)` maps the daemon's platform and architecture names to Node's.
- Pseudo-terminals for interactive programs: the daemon's `pty`, `ptyWrite`, and `ptyResize` operations stream raw terminal output as events, write input in arrival order, send `SIGWINCH` on resize, and kill the process group on cancel or a lost connection. `openTerminal()` returns a `RemoteTerminal`, and `localDaemon()` starts the daemon for this machine. Unix only; Windows answers `ENOTSUP`.
- `RemoteTerminal.foreground()` (daemon `ptyForeground`) reports the process group in front of a terminal when it is not the program's own, such as a job its shell runs, with the leader's name on macOS and Linux (`TerminalForeground`).

## [1.1.0] - 2026-10-07

## [1.0.4] - 2026-10-05

### Added

- Initial release of `@earendil-works/pi-env`: `RemoteExecutionEnv`, a Durable `ExecutionEnv` on another machine, and `Connection` to the `pi-env` daemon that runs there. Results match `NodeExecutionEnv` on that machine on Linux, macOS, Android and Windows. The daemon watches files natively (polling on Windows and network file systems), honors output windows so dropped command output is not transferred, and keeps control replies ahead of bulk output; watchers report `overflow` and resume after a lost connection.
- SSH bootstrap: `connectSsh` detects the remote system, deploys the daemon this package ships for it (named by its SHA-256 and verified before every start), and connects; `sshConnection` does the same lazily at the first operation, so building an environment never needs the network without forwarding, shared connections or configured commands; `loginShell` starts it through the user's login shell, and Termux hosts get setup warnings. `scanHostKey`, `acceptHostKey` and `forgetHostKey` manage trusted host keys; a changed key is never accepted without removing the old one.
