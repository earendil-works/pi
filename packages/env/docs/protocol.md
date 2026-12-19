# pi-env wire protocol

Version 1. The client starts `pi-env serve --token <hex>` (over `ssh`, or directly in tests) and talks to it over the
process's stdin and stdout. stderr is diagnostic text for logs only.

`pi-env agent` serves the same byte stream over a Radius env channel instead of stdio ([agent.md](agent.md)): the
client's text head `{"type":"pi-env","token":"<hex>"}` takes the place of `--token`, the client's binary messages are
stdin and the agent's binary messages are stdout (message boundaries carry no meaning), and the end of the channel is
the end of stdin. Everything below applies unchanged; only sessions of the agent have the `forwards` operations.

`pi-env http --token <hex>` speaks the same protocol (sync line, frames, cancellation, liveness) with only `hello` and
its `http` and `httpCredit` operations, for HTTP requests from the machine; a client starts it with `process`
([http.md](http.md)).

## Sync

Shell startup files may print to stdout before the daemon runs. The daemon's first output is the line
`PI-ENV <token>\n`, with the token from its command line. The client discards everything before that line. After it,
stdout carries only frames.

## Frames

Every frame, in both directions:

```text
u32 length      bytes after this field
u8  type
u32 id          request id; 0 for frames that belong to no request
u32 jsonLength
json            UTF-8 JSON object, jsonLength bytes
bytes           raw payload, the remaining length - 9 - jsonLength bytes
```

All integers are big-endian. A frame is at most 16 MiB; larger transfers are split by the client. A request whose JSON
does not parse gets an `EINVAL` error; framing errors end the connection.

| type | name | direction | meaning |
|---|---|---|---|
| 1 | request | client → daemon | `json.op` names the operation |
| 2 | result | daemon → client | success of request `id`; the request is finished |
| 3 | error | daemon → client | failure of request `id`; the request is finished |
| 4 | event | daemon → client | progress of a running request (`exec`, `pty`, `ptyAttach` and `process` output, `watch` changes), not finishing it |
| 5 | cancel | client → daemon | cancel request `id`; see below |
| 6 | ping | both | liveness; the receiver ignores it |

Errors are `{ code, message, syscall?, path? }`. `code` is a Node-style error code (`ENOENT`, `EISDIR`,
`ERR_FS_EISDIR`, ...) or one of the execution codes `shell_unavailable`, `spawn_error`, `timeout`, `aborted`, `unknown`.
Messages are diagnostic; only codes are part of the contract.

Paths are absolute JSON strings; the client resolves relative paths, `~` and `file://` URLs before sending. Strings are
sent well-formed (lone surrogates become U+FFFD) and encoded as UTF-8, as Node encodes string paths and arguments. File
contents and output travel as raw payload bytes.

## Cancellation

A cancel names one request. The daemon registers each request before running it, so a cancel sent right after its
request is never lost. `exec`, `pty` and `process` kill the command's process group and finish with `aborted`; `{ mode: "kill" }` kills
without aborting, so the command finishes with the killed process's status, as `cleanup()` does. `scanLines` stops
between chunks and `listFiles` between entries, with `aborted`. `watch` stops and finishes with `{}`. Other operations
are short and finish normally. Cancelling `ptyAttach` or a `pty` with `keep`, in either mode, only detaches: the
request finishes with `aborted` and the program keeps running.

## Scheduling

File operations run on a fixed pool of worker threads; `exec`, `pty`, `process` and `watch` run on their own threads.
`ptyWrite`, `ptyResize`, `ptyForeground`, `processWrite` and `processCloseStdin` are answered in arrival order by the
thread that reads frames, so keystrokes and protocol messages never swap. Chunk writes to one handle run in arrival order. Results, errors, pings and `watch` events are sent before queued
command output, and results with payloads above 64 KiB queue behind output too, so a slow link delays bulk data, not
replies. Output of a command without an output window waits while more than 4 MiB of output is unsent, which slows the
command as a full pipe would.

## Liveness

Each side sends `ping` every 5 seconds. The daemon kills every process group it started and exits after 30 seconds
without receiving any bytes, when stdin ends, or on `SIGTERM`, `SIGINT` or `SIGHUP`. A dropped connection or a
stopped daemon therefore stops remote commands, except kept terminals, whose attachments only detach. On Windows, a terminated daemon cannot clean up, but the job
objects of running `exec` commands, `process` programs and `pty` terminals (not kept ones) end with it, with everything
these started; a packaged
app's children (other than those of the Store's PowerShell and of WinGet) leave every job and keep running, as does a
command that runs without a job. The client fails requests of a lost
connection with `{ code: "unknown", lost: true }` and starts a new daemon on the next request; handles belong to the
daemon that opened them, so requests on them fail instead of reaching the new one.

## Operations

`hello { protocol }` → `{ protocol, version, os, arch, home, dataHome, tmpdir, cwd, driveCwds, pid, exe, features }`.
The first request. `version` is the npm package version the daemon shipped with; `os` and `arch` are Rust's
`std::env::consts` values (`linux`, `android`, `macos`, `windows`; `x86_64`, `aarch64`), which the client's
`nodePlatform` maps to Node's names; `dataHome` is `LOCALAPPDATA` on Windows (left out elsewhere and when unset), which
places Pi's folders there ([paths.md](paths.md)); `tmpdir` follows the remote Node's `os.tmpdir()` rules; `cwd` and
`driveCwds` (Windows' `=C:` variables) are what Node's `path.resolve` falls back to for drive-relative paths. `exe` is
the full path of the running binary, which a client runs to start its other modes (`pi-env http`); older daemons omit
it, and so does a system that cannot tell. `features` lists operations added to protocol 1 after its first release
(`listFiles`, `process`, `fsyncdir`, `search`, `pty`, `keptPty`, `terminalProfiles`); older daemons omit the field and refuse those operations as
unknown, so clients check it first. `pty` marks a daemon that runs terminals on every system: Unix daemons always did,
Windows daemons before it answered `pty` with `ENOTSUP`. Sessions of `pi-env agent` also list `forwards`; `serve` never does.

File operations take `{ path }` (and the listed fields) and return `{}` unless noted:

| op | fields | result |
|---|---|---|
| `lstat` | | `info` |
| `realpath` | | `{ path }` |
| `write` | `append`, `parents?` (default true), `keep?`, payload | creates missing parents like Node's recursive `mkdir`, opens like `writeFile` (`w`) or `appendFile` (`a`), writes the payload; with `keep`, `{ handle }` for `writeChunk` |
| `writeChunk` | `handle`, payload | appends to a kept write handle; after a failed chunk, later chunks fail with `EBADF` |
| `truncate` | `size` | |
| `fsync` | | |
| `fsyncdir` | | feature `fsyncdir`: flushes the directory's list of names (`flushDir`); a path that is no directory fails with `ENOTDIR` |
| `rename` | `to` | |
| `mkdir` | `recursive` | |
| `rm` | `recursive`, `force` | Node `fs.rm` semantics |
| `mkdtemp` | (`path` is the prefix) | `{ path }` |
| `open` | `noFollow`, `mode?` | `{ handle, info }` for `openBinaryReader`: nonblocking, regular files only. With `mode: "read"`, Node's `open(path, "r")` of any file, blocking: `{ handle, stat }` or `{ handle, statError }` |
| `pread` | `handle`, `offset?`, `length` | payload; without `offset`, one read at the current position |
| `fstat` | `handle` | `info` |
| `scanLines` | `handle`, `startLine`, `endLine?` | `LineScan` |
| `opendir` | | `{ handle }` |
| `readdir` | `handle`, `max` | `{ entries, done }` |
| `close` | `handle` | |

`listFiles { path, hidden?, gitignore?, exclude?, maxEntries?, maxBytes?, timeoutMs? }` lists the tree below the
directory `path` (feature `listFiles`): files, directories and symbolic links, which are not followed; other kinds of
files are left out, and entries that cannot be read are skipped. The payload holds one record per entry: a kind byte
(`f` file, `d` directory, `l` symbolic link), the path relative to `path` with `/` separators as UTF-8 (names that are
not UTF-8 get replacement characters), and a NUL byte. Records come depth first, siblings in byte order of their
names. The result is `{ count, truncated }`. Entries named `.git` and the names in `exclude` are skipped with
everything below them. `hidden` (default true) includes names starting with `.` (and Windows' hidden files).
`gitignore` (default true) skips, inside git work trees, what the `.gitignore` files of `path`, its subdirectories and
its parents, `.git/info/exclude` and the global excludes file ignore, using the `ignore` crate of `fd` and ripgrep. The
listing stops with `truncated: true` at the first entry beyond `maxEntries` (default 50 000), beyond `maxBytes` of
payload (default 4 MiB, at most the frame limit less 64 KiB), or after `timeoutMs` (default 10 000). A missing `path`
fails with `ENOENT`, a file with `ENOTDIR`.

`searchOpen { path, gitignore?, exclude?, defer?, maxEntries? }` starts a fuzzy search below the directory `path`
(feature `search`) and returns `{ handle }` at once; `close { handle }` ends it. The search walks `path` in the
background into memory, never following symbolic links (they count as files), with `.git`, the names in `exclude` and
(`gitignore`, default true) what git ignores left out as for `listFiles`; hidden entries are included. Directories
named in `defer` (a `*.ext` entry matches a suffix), and on macOS those with the hidden flag, are listed but read only
once a query names them. The walk reads cheapest directories first: by depth, a directory named with a leading `.`
counting three levels deeper. It ends at `maxEntries` entries (default 500 000) with `truncated`.

`searchQuery { handle, query, limit? }` returns `{ matches: [{ path, dir, marks? }], scanned, complete, truncated }`: the best
`limit` (default 20, at most 200) of the entries found so far, best first, `path` relative to the searched directory
with `/` separators; `scanned` entries found so far, `complete` while nothing is left to read. The part of a query
before its last `/` is resolved segment by segment against found directories (each exactly, else in any case); the
rest of the query is matched below the deepest one found, whose part of the tree the walk reads first (a deferred one
it reads now); an empty rest lists the directory's own entries, directories first, hidden names last.
Matching is nucleo's (fzf's syntax: words separated by spaces, `'exact`, `^prefix`, `suffix$`, `!not`), on paths;
for one plain word without `/`, entries named as the word (also before an extension) come first, the shallowest folder
of the word's name among them, then files whose name matches well. An entry whose parent's path holds every word
ranks by its own name only. Ties go to the cheaper entry, then the name. `marks` lists the UTF-16 offsets into `path`
of the characters the query matched, ascending, for highlighting: the directory the query named, then the rest's match
in the entry's name when its name ranked it, else in its path. A handle that is no search fails with
`EBADF`.

`info` is `{ name, kind, size, mtimeSec, mtimeNsec, dev, ino }` with `kind` one of `file`, `directory`, `symlink`, `other`.
`readdir` entries are `{ name, raw?, info }` or `{ name, raw?, error }` when the entry's `lstat` failed. Names are
decoded as UTF-8 with replacement characters, and lstat'ed under that name, as Node does; `raw` holds the original
bytes of a name that is not valid UTF-8, for sorting. Handles are numbers, valid until `close` or the end of the
connection; opening more than 4096 fails with `EMFILE`.

`exec { command | argv, cwd, env, inheritEnv, profile?, timeoutMs?, spill?, window? }` runs a shell string or an argv
array. A string runs in the terminal profile whose id is `profile` (see `terminalProfiles`; feature
`terminalProfiles`), as its api says; else in the machine's shell for commands, the profile `terminalProfiles` names
`execution` (on Unix `/bin/bash`, else `bash` on `PATH`, else `/bin/sh`; on Windows PowerShell 7, else Windows
PowerShell, else `cmd.exe`). A profile id the machine doesn't have (see `terminalProfiles`) fails with
`shell_unavailable`. `shellPath`, which daemons released before terminal profiles took, is refused (`EINVAL`). A command a
shell can't run whole fails with `spawn_error` before anything runs: a PowerShell command too long for a Windows
command line (about 32,000 UTF-16 units), a `cmd` one with a line break inside it. While it runs, `event` frames `{ kind: "output", stream, skipped? }` carry decoded output text as UTF-8
payload. With `window { maxBytes, maxLines, minIntervalMs, bytesPerSecond }`, output is coalesced and paced like the
caller's commits, at most one output frame per command is unsent, and output followed by more than the window is
replaced by `skipped { bytes, newlines, endsWithNewline }` on the next event, which carries all output after it
(`ShellOutputInfo.skipped`). The result is `{ exitCode, spillPath? }`; failures are errors with codes `timeout` or
`aborted` (carrying `spillPath`), `shell_unavailable`, `spawn_error`, or `unknown` (spill failure).

`watch { targets, mode?, pollIntervalMs?, maxDirectories? }` runs Durable's `NodeFileWatcher` in the daemon. `targets`
are `{ path, recursive, exclude: { hidden, names } }`. Once coverage is established, an event `{ kind: "ready", mode }`
follows; then `{ kind: "change", paths }` or `{ kind: "change", overflow: true, mode: "polling" }` (native watching
failed), or `{ kind: "error", code, message }`, after which nothing follows. The request lasts until cancelled.
Failing to establish coverage is an error of the request.

`pty { profile?, cwd, env, inheritEnv, cols, rows }` runs a shell in a new pseudo-terminal of `cols` × `rows` cells (1
to 4096), as the leader of a new session with the terminal as its controlling terminal. `profile`, a profile id
(feature `terminalProfiles`), starts that profile's program as a person starts it, as its api says (see
`terminalProfiles`; an id the machine lacks fails as for `exec`). Without one, it starts the default `interactive`
profile: `SHELL` (from `env`, else the daemon's environment, else `/bin/sh`) as a login shell (`-` before its name). A
terminal always starts a shell; a program runs by typing it there (`exec <program>` ends the terminal with it).
`argv`, which daemons released before terminal profiles took, is refused (`EINVAL`). The
environment is built as for `exec`; set `TERM` in `env`. Once the program runs, an event `{ kind: "started", pid }`
comes first; then `{ kind: "output" }` events carry the terminal's raw output bytes as payload (not decoded, unlike
`exec`). Output waits while more than 4 MiB of output is unsent, like a full pipe. After the program exits, output is
collected until the terminal closes or 100 ms pass without output; what is left in its session is killed. The result
is `{ exitCode }`.

On Windows (feature `pty`) the terminal is a pseudo-console of Microsoft's console host, bundled with the daemon
(`OpenConsole.exe` and `conpty.dll` from the NuGet package `Microsoft.Windows.Console.ConPTY`, written on first use to
`conpty-<hash>` in the Tools folder, docs/paths.md), not Windows' own `conhost.exe`, which re-renders the output: it
clears the screen, rewrites links and breaks long lines. The program's escape sequences pass through as written, with
`\n` sent as `\r\n` as a Unix terminal does; the console adds a few of its own: at the start `CSI 1 t`, a primary
device attributes request (`CSI c`, which it does not wait for), focus reporting (`CSI ? 1004 h`) and win32-input-mode
(`CSI ? 9001 h`), and it turns the two modes off at the end. Input is read as VT (keys, `\r` for Enter), not as raw
bytes: a console's input is keyboard events. The program runs in a job object of its own, as an `exec` command does
(where none can be set up, it runs without one, and only its descendants found from it are killed); when it exits,
what is left in the job is killed before the exit is reported. The size change of `ptyResize` reaches the program as a
console buffer size event, not `SIGWINCH`. Without `profile`, it starts PowerShell 7 (on `PATH`, under
`ProgramFiles\PowerShell` or the Store's alias), else Windows PowerShell, else `ComSpec`.
The console needs Windows 10 1809 or later.

`terminalProfiles { refresh?, complete? }` → `{ profiles, execution, interactive, complete }` (feature
`terminalProfiles`) lists the machine's terminal profiles: the shells and shell-like programs a terminal opens and
commands run in, each program once. On Unix these are bash (commands run in it; `/bin/sh` where there is no bash) and
the user's `SHELL` (terminals open it); on Windows one PowerShell (7, else Windows PowerShell; commands run in it and
terminals open it), Command Prompt, Git Bash and every WSL distribution. The daemon can find more (every shell
`/etc/shells` lists and known shells on `PATH`; the other PowerShells, MSYS2, Cygwin, a bash on `PATH` and OpenSSH's
`DefaultShell` on Windows), switched off for now to keep the choice simple. The daemon (`serve`, `agent`) looks them up as it starts, in two phases: what file
checks find (milliseconds; both defaults among it), published at once, then what programs it starts find (on Windows
`git var GIT_SHELL_PATH` and `wsl.exe --list`, in parallel, each with its output bounded to 5 seconds), added when
they answered; `complete` says whether the second phase ended. The lock on the list is held only to publish one. A
request answers what is known now; with `complete: true` it waits for the second phase (at most 15 seconds);
`refresh: true` looks again. These requests run on threads of their own, never holding up file operations. Only
programs whose path is a full path are listed: a relative folder on `PATH`, or a relative `SHELL`, names another
program from each working directory. A profile is
`{ id, name, language }`: `id` is stable across lists and daemon starts (the program's path, or `wsl:<distribution>`)
and is what `exec` and `pty` take, `name` is for menus (`bash`, `PowerShell`, `Git Bash`, `Ubuntu (WSL)`) and unique
on the machine (a name two programs share gets the program's folder after it: `bash (/opt/homebrew/bin)`), `language`
is what a command is written in (`sh`, `bash`, `zsh`, `fish`, `nu`, `ksh`, `csh`, `pwsh` for PowerShell 7,
`powershell` for Windows PowerShell 5.1, `cmd`, or another shell's program name). How a profile starts is the daemon's
own: its program, its api (below) and the arguments it adds (a WSL distribution's `-d <name>`) never leave it. A kept terminal's holder gets the program itself from the daemon, in its internal request. `execution` and `interactive` are
the ids of the profiles commands run in and terminals open by default: the machine's shell for commands (what `exec`
runs a string in without a profile), and the shell `pty` starts without one; neither changes when the second phase adds
profiles. A profile id `exec` or `pty` names that is not listed yet waits for the second phase, then for one more
lookup (requests that miss at once share it), before it fails with `shell_unavailable`.

The apis (the daemon's own, not on the wire):

| api | found | `exec` runs | `pty` starts |
|---|---|---|---|
| `unix` | `/bin/bash` (else `bash` on `PATH`, else `/bin/sh`) and `SHELL`; one entry per program and name | `<path> <args> -c <command>` | a login shell: `-<name>` as `argv[0]` |
| `powershell` | `pwsh` on `PATH` (and on Windows under `ProgramFiles\PowerShell` and the Store's alias), the first found; else Windows PowerShell | `<path> -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command <script>`. The script sets UTF-8 output, no progress bars and plain text (no color codes: `$PSStyle.OutputRendering`, 7.2+), then runs the command. Exit codes are PowerShell 7's under `-Command`: 0 when the last statement succeeded, else 1 (a program's own code too: `$LASTEXITCODE` may be an earlier program's), a command's own `exit` as given. Windows PowerShell 5.1 (`powershell.exe`) gets a last line that keeps it so: it exits 0 also when the only failure is the error record 5.1 makes of a program's redirected stderr while the program exited 0 (pi's #8842); a command ending in a backtick gets none. Only `-Command` answers these: a script file and stdin answer others (a top-level `return`, an unfinished statement), so a command too long for a Windows command line is refused (`spawn_error`). `POWERSHELL_TELEMETRY_OPTOUT=1` unless set | on Unix a login shell; on Windows the program with its profiles |
| `msys` (Windows) | Git Bash (`ProgramFiles`, `LOCALAPPDATA\Programs\Git`, else `git var GIT_SHELL_PATH`), one | `<path> <args> -c <runner>`, the command in `PI_BASH_COMMAND` (the Cygwin runtime cuts long arguments; a variable has no such bound: 200 KB arrive whole) | `--login -i` with `CHERE_INVOKING=1`, in the terminal's folder |
| `wsl` (Windows) | each distribution `wsl.exe --list` names (started with `-d <name>`), Docker Desktop's left out | `wsl.exe <args> --exec bash -c <command>`, in the folder as WSL translates it; a command too long for a command line fails with `spawn_error` | the distribution's login shell |
| `cmd` (Windows) | `ComSpec` | `cmd.exe /d /s /c "<command>"`, the command line as written, trailing line breaks dropped; a line break inside it is refused (`spawn_error`: cmd would run the first line only); cmd takes at most 8,191 characters | the program |

While a `pty` request runs, `ptyWrite { target }` writes its payload to the terminal's input, and
`ptyResize { target, cols, rows }` changes its size (the program gets `SIGWINCH`); `target` is the id of the `pty`
request. Both return `{}` at once; input is queued and written in order, waiting while the program does not read it.
Once the terminal has ended, they fail with `EBADF`.

`ptyForeground { target }` reports what is in the terminal's foreground: `{ kind: "program" }` while the program itself
is in front, `{ kind: "job", pid, name }` for another process group, where `pid` is the group's id and `name` its
leader's process name (`null` if unknown), or `{ kind: "unknown" }`. For a shell this tells a running job (an editor, a
build) from the prompt; background jobs are not reported. It fails with `EBADF` once the terminal has ended. Windows has
no process groups, so a Windows daemon can't tell a job from the prompt: it always answers `{ kind: "unknown" }`, and a
client treats the terminal as possibly busy (asks before killing it).

## Kept terminals

With feature `keptPty` (a Windows daemon released before Windows' kept terminals omits it and answers these operations
with `ENOTSUP`), a terminal's program can outlive the connection, as under `dtach` or `abduco`: the machine keeps it, not the connection.
A later connection, after the client restarted or SSH dropped, finds it, reattaches and gets the output it missed.

`pty { ..., keep: { scope, tag? } }` runs the program under a **holder**, a process of the daemon's binary
(`pi-env hold`) started outside the daemon's groups: on Unix in a session of its own with stdio on `/dev/null`, on
Windows without a console, out of the job the daemon runs in where that job allows it (Node's job for its children
does), in no job of the daemon's, and with its stdio closed once it runs. The daemon's exit, a hangup and the daemon's
killing of what it started do not reach it. The holder owns the pseudo-terminal and the program, started as for `pty`
(when the program exits, the rest of its session or job is killed), and keeps the last 4 MiB of output at absolute offsets:
byte offsets in the output since the start. `scope` is any string; only requests naming the same scope see the
terminal. `tag` is any JSON value, reported by `ptyList`. The request is an attachment from offset 0: the first event
is `{ kind: "started", pid, kept }`, `kept` being the terminal's id (12 characters of `[a-z2-7]`), then `output`
events.

`ptyAttach { scope, id, from }` attaches to a kept terminal. The first event is
`{ kind: "attached", pid, cols, rows, from, skipped, end }`: `from` is the offset of the first byte it delivers, the
requested one or the oldest kept byte if that is later (at most `end`), `skipped` counts the bytes after the requested
offset that are no longer kept, and `end` is the output's end at that moment: output before it is replay, output from
it on is live. Then come the kept output from there and live output. An unknown id fails
with `ENOENT`. Any number of attachments, from any connections, may follow one terminal at once; each gets all output.

For both, every `{ kind: "output" }` event carries `offset`, the absolute offset of its first byte. The program is
never slowed by a slow link: the holder always reads, and an attachment that falls more than 4 MiB behind skips ahead;
the gap shows as an `offset` beyond the previous event's end. The request finishes with `{ exitCode }` once the program
ended and the output through its end was delivered (an attachment to an ended program, at once after the replay).
Cancelling it, in either mode, or losing the connection only detaches: the program keeps running. A holder that dies
before its program ended (killed with `SIGKILL`) finishes its attachments with `ECONNRESET`. `ptyWrite`, `ptyResize`
and `ptyForeground` work on a kept terminal through the id of the `pty` or `ptyAttach` request (`target`), in arrival
order as for `pty`; once the program has ended they fail with `EBADF`.

`ptyList { scope }` → `{ terminals }`: the scope's kept terminals, oldest first, as
`{ id, pid, tag, cols, rows, startedAt, end, exitCode }`, where `startedAt` is milliseconds since the epoch, `end` the
offset after the last output byte, and `exitCode` `null` while the program runs. Ended programs stay listed, with
their output, until closed. `tag` is `null` without one.

`ptyClose { scope, id }` → `{}` kills the program and everything in its session or job, as closing a `pty` does, waits
for its end, ends the holder and removes its files. An unknown id fails with `ENOENT`. Its live attachments finish with
the killed program's exit code (137 for `SIGKILL`; 1 on Windows, which the job's termination sets) after the output
through its end. A holder whose program ended and that
nobody closed exits on its own 24 hours after the end (`ENDED_LIFETIME` in `holder.rs`).

### Where holders live

Each holder has a metadata file in a private runtime folder, `<tmpdir>/pi-env-<user>` (`tmpdir` as in `hello`), and is
reached through a Unix socket beside it or, on Windows, a named pipe. On Unix `<user>` is the uid and the folder is
created with mode 0700. It is not `XDG_RUNTIME_DIR`: systemd-logind removes that folder when the user's last
session ends, as when the only SSH connection drops, and the next connection would not find the holders. The daemon
refuses (`EACCES`) a runtime folder, or a scope folder in it, that is not a directory owned by the user or that the
group or others may enter. Each scope has a folder named by the first 12 hex digits of its SHA-256 (short: macOS
allows socket paths of 103 bytes and its `TMPDIR` takes about 49); the holder checks the scope itself, so a collision
does not mix scopes. In it, `<id>.sock` is the socket and `<id>.json` the metadata:
`{ holder, pid, scope, tag, cols, rows, startedAt, exitCode, end }` (`holder` is the holder's pid; `exitCode` and `end`
are `null` while the program runs). A socket path too long for the system fails the `pty` request with `ENAMETOOLONG`.
`ptyList` removes the files of holders that are gone (the socket is missing or refuses connections; a holder renames
its socket into place only once it listens). A holder checks every 5 seconds that its socket and metadata are still in
place and recreates the folders, the socket and the metadata if a cleaner of temporary files removed them.

The holder accepts connections only from processes of its own user (`SO_PEERCRED`, `getpeereid`).

On Windows `<user>` is the first 12 hex digits of the SHA-256 of the user's SID. `tmpdir` (`TEMP`) is inside the user's
profile, which only the user and administrators may enter, so the folders' own access lists are not checked; a link or
junction is refused (`EACCES`). The scope folder holds only `<id>.json`. The holder listens on the named pipe
`\\.\pipe\pi-env-<user>-<scope folder>-<id>`, whose access list admits only the user, with local clients only;
the daemon connects with identification-level security (the holder cannot act as it), and each side checks that the
other end's process runs as the user. The holder always keeps an instance of the pipe waiting, so `ptyList` and
`ptyAttach` take a pipe that does not exist as a holder that is gone and remove its files. Since a pipe cannot be
closed one way, the holder ends an attachment by waiting until the daemon has read everything, then disconnecting it. Its protocol with
the daemon is internal: frames as above, without the sync line. The daemon's first frame is a request
`{ protocol: 1, scope, op }` with `op` one of `info` (answered with the `ptyList` entry), `close` (answered once closed)
or `attach` with `from`; an attachment then carries the `attached`, `output` and `ended { exitCode, end }` events from
the holder and `write`, `resize` and `foreground` requests from the daemon, and the holder ends it once everything
through the end was sent.

A holder lives in the cgroup of whoever started the daemon. Under a systemd unit with the default
`KillMode=control-group`, such as `pi-env agent`'s user service, stopping or restarting the unit kills the holders too:
an agent restart or upgrade ends its kept terminals. On Windows a daemon started in a job that forbids leaving it keeps
its holders in that job, which may end them with the daemon's session (an SSH server's job for a connection, say).

`process { argv, cwd, env, inheritEnv }` runs a program with plain pipes for stdin, stdout and stderr (feature
`process`), for programs that speak a protocol on stdin and stdout, such as MCP servers. `argv` is required and runs
directly, without a shell, resolved and started as an `exec` argv command is (its own process group, the same
environment rules), and on Windows also in a job object of its own. When the program exits, whatever it started in its
session (on Windows, its job object, and its descendants outside it while their parent runs) is killed: a wrapper
such as `npx` that exits does not leave the server it started running. On Unix, a process that moved to a session of
its own (`setsid`) has left it and keeps running. On Windows, the program starts suspended and runs once it is in its
job object, so its children cannot leave the job, except those of a packaged app other than the Store's PowerShell and
WinGet, which leave every job.
Where no job can be set up, the program runs anyway, as an `exec` command does, and only its descendants found from it
are killed, not those whose parent already exited. Once the program runs, an event `{ kind: "started", pid }` comes
first; then `{ kind: "output", stream }` events carry raw bytes of `stdout` or `stderr` as payload (not decoded, not
translated). Output waits while more than 4 MiB of output is unsent, like a full pipe. After the program exits, output
is collected until both pipes close or 100 ms pass without output. The result is `{ exitCode }`; a program that cannot start fails with `spawn_error`.

While a `process` request runs, `processWrite { target }` writes its payload to the program's stdin and
`processCloseStdin { target }` closes stdin after the input queued before it; `target` is the id of the `process`
request. Both return `{}` at once; input is queued and written in order, waiting while the program does not read it.
Input queued after `processCloseStdin` is dropped; once stdin is closed, and once the program has ended, both fail
with `EBADF`.

## Forwards (agent only)

With feature `forwards`, sessions of `pi-env agent` manage the machine's port forwards: HTTP services on its
`localhost` that the owner reaches at their own Radius origins. They are stored in the agent's `forwards.json` and
shared by all its sessions. A forward is `{ id, port, name?, public, tag?, url?, publicUrl? }`: `id` is 10 random
characters of `[a-z0-9]`, `tag` any JSON value the opener chose, `url` (`https://fwd--<label>--<id>.<domain>`, when
the machine's origin `https://<label>.<domain>` is known) and `publicUrl` (`https://pub--<label>--<id>.<domain>`, only
for public forwards) its addresses, without a trailing slash.

| op | fields | result |
|---|---|---|
| `forwards` | | `{ origin, forwards }`; `origin` is the machine's origin or `null` |
| `forwardSet` | `id?`, `port`, `name?`, `public?`, `tag?` | `{ forward }`. With `id`, updates that forward (`ENOENT` if unknown); without, updates the forward with the same `port` and a JSON-equal `tag` (both absent counts as equal), else adds one. Omitted fields keep their values; a blank `name` clears it. `EINVAL` for a port outside 1 to 65535, a name over 40 characters or with control characters, or a 51st forward |
| `forwardRemove` | `id?`, `tag?` | `{ removed }`: the forward `id`, else every forward whose `tag` is JSON-equal; neither is `EINVAL` |
