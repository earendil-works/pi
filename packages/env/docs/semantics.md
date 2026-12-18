# Semantics

The reference is Durable's `NodeExecutionEnv` (`packages/durable/src/env/node.ts`) on the remote machine. Durable's
env conformance suite and `test/differential.test.ts` check each rule below.

## Split of work

| Concern | Where |
|---|---|
| Path resolution: `~` (remote home), `file://`, relative to `cwd`; on Windows drive-relative paths against the remote's working directories | client, the remote system's `path` rules |
| Abort checkpoints of each method | client, as `NodeExecutionEnv` |
| Error code mapping (`ENOENT` → `not_found`, ...) | client, as `NodeExecutionEnv`'s `toFileError` |
| `readFile`'s read sizes, size limit and decoding (`StringDecoder`, byte-order mark kept) over the daemon's `open(path, "r")` | client |
| `writeFile` in 512 KiB writes with an abort check before each; `appendFile` without checks | client, over one open file |
| Line reader | client, positional reads and Durable's `StreamDecoder` |
| Watching: snapshots, native events, polling | daemon, a port of Durable's `NodeFileWatcher` |
| Timeout validation, result precedence (callback error, timeout, abort, spill failure, exit code) | client |
| System calls, processes, spill files, line scans | daemon |
| Command output decoding: per stream, WHATWG UTF-8, only a leading byte-order mark dropped | daemon (`encoding_rs`) |

## Rules the standard libraries do not follow

- Recursive `mkdir`: an existing directory is fine, an existing file fails with `EEXIST`, a file in the way of a parent
  fails with `ENOTDIR`. Writes create missing parents this way.
- `rm`: a missing path fails unless `force`; a directory without `recursive` fails with `ERR_FS_EISDIR`
  (`FileError` code `unknown`).
- `mkdtemp`: `mkdtemp(3)` of `<tmpdir>/<prefix>XXXXXX`; the prefix is joined with POSIX `path.join`, so `../x` works.
- `tmpdir`: `TMPDIR`, `TMP`, `TEMP`, then `/tmp` (Termux: `$PREFIX/tmp`), trailing slash removed.
- `listDir`: names in byte order, like libuv's `scandir`; skips entries removed meanwhile (`ENOENT`) and fails if any
  other entry cannot be lstat'ed. `openDirReader` keeps directory order, skips entries removed meanwhile, reports an
  entry that cannot be lstat'ed in its page's `unreadable` and reads on, and fills each page after skipping
  (`maxEntries` bounds entries and unreadable ones together). Names that are not UTF-8 are decoded with replacement characters and lstat'ed under that name, so they
  fail with `ENOENT` as in Node. Windows: an entry's metadata is what the directory scan reported, not an lstat: no
  handle per entry (files the system holds, such as `C:\DumpStack.log.tmp`, refuse one), but NTFS may report an
  outdated size and time for a file open for writing. A name that is not valid UTF-16 fails with `ENOENT`, as Node's
  lstat of its decoded name does.
- `openBinaryReader`: nonblocking open; directories fail with `is_directory`, other non-regular files with `invalid`;
  `noFollow` refuses a final symbolic link (`O_NOFOLLOW`).
- `readBinaryFile`, `readTextFile` and `openTextLineReader` open any file like `open(path, "r")`: `/dev/null` reads
  empty, a FIFO blocks until it has a writer, and a directory fails when read (a line reader at `readLine`). A regular
  file is read up to its size at open; other files to their end.
- `flushDir`: POSIX opens the directory read-only with `O_DIRECTORY`, so a file or a FIFO fails with `not_directory`
  at the open (a FIFO never blocks it). Windows flushes a handle only with write access and opens a file that way too:
  the path's kind is checked before the open (a read-only file answers `not_directory`, not `permission_denied`) and
  again on the opened handle. A daemon released before it answers `not_supported`.
- `listFiles` has no `NodeExecutionEnv` counterpart: the daemon implements it for remote and local environments
  alike (`LocalExecutionEnv` runs a daemon on the same machine), so both list with the same code. Unlike `fd`,
  symbolic links are not followed; unlike `git ls-files`, a tracked file that matches an ignore rule is left out.
- `readBinaryFile` returns a `Buffer`, reader reads a plain `Uint8Array`, as Node does.
- Windows: error codes are libuv's translations; `rm` of a symbolic link or junction to a directory removes the link;
  creating a file where a directory exists fails with `EISDIR`; modification times before 1970 are negative.

## Commands

- A string runs through the shell: a configured `shellPath` that does not exist (following links) fails with
  `shell_unavailable`; otherwise `/bin/bash`, `which bash`, then `sh`, with `-c`. On Windows the shell is Git Bash
  under Program Files, then `where bash.exe`: a legacy WSL `bash.exe` in System32 reads the command on stdin, and
  any other `bash.exe` outside `WindowsApps` gets it in the environment variable `PI_BASH_COMMAND`, because its Cygwin
  runtime cuts quoted arguments after about 8 KB and splits unquoted ones at newlines. An argv array runs its program
  directly; on Windows it is searched like libuv does (working directory, then `PATH`, adding `.com` and `.exe`), and
  batch files are refused.
- The working directory must exist (`spawn_error`).
- Environment: with `inheritEnv` (default), the daemon's environment, then `shellEnv`, then `env`; without it, only
  `env`.
- A command inherits only its own stdin, stdout and stderr, not the daemon's connection to the client, so nothing it
  leaves running keeps that connection open: on Unix every other descriptor is close-on-exec, and on Windows a
  command is started with a list of the handles it inherits.
- Each command gets a new session (process group), default signal dispositions and an empty signal mask. Timeout,
  abort and `cleanup()` kill the group with `SIGKILL`.
- On Windows each command runs in a job object of its own, and timeout, abort, `cleanup()` and a lost connection end
  the job: everything the command started, also processes whose parent already exited (which `taskkill /T` misses),
  and the command's descendants outside the job while their parent runs (a packaged app's children leave every job).
  Packaged command-line apps that start other programs and whose manifests disable write virtualization, the Store's
  PowerShell (`pwsh.exe`, `pwsh-preview.exe`) and WinGet (`winget.exe`) under `WindowsApps`, are started so that their
  children stay in their package, and so in the job; other packaged apps' children would then run in their package,
  which may redirect their writes. The command starts suspended and runs once it is in its job, so nothing it starts misses the job.
  Nothing may break away from it either, unlike `setsid` on Unix: Git Bash's runtime starts every child with
  `CREATE_BREAKAWAY_FROM_JOB` where the job allows it, so a program that asks to break away fails to start that child.
  A command whose job cannot be set up runs anyway, without one: a kill reaches only its descendants found from it,
  not those whose parent already exited, and a terminated daemon leaves it running.
- What a command leaves running in the background (`server &`, `start /b server`) keeps running once the command
  settled, also after the connection ends, as under Node.
- After the process exits, output is still collected until both pipes end, or 100 ms pass without output; the timeout
  still applies meanwhile. The pipes are closed when the command settles, even if a descendant keeps them open.
- An abort settles as `aborted`; `cleanup()` kills without aborting, so the command settles with exit code 137
  (`SIGKILL`; 1 on Windows).
- A process killed by a signal reports `128 + signal`.
- Spill: once the output crosses `spill.afterBytes` or `spill.afterLines` (counted over raw chunks in arrival order, as
  Node counts), the complete raw output goes to `pi-output-<uuid>.log` in a fresh `tmp-` directory.

## Watching

- The daemon runs Durable's `NodeFileWatcher` next to the files: native events (inotify, FSEvents) only trigger a
  debounced rescan, and changes are the difference between snapshots plus the event paths. Reads are not events.
- Windows and network or FUSE file systems poll, as `NodeExecutionEnv` does; running out of native watches switches to
  polling and reports `overflow`.
- When the connection is lost, the client opens the watcher again once a new daemon starts and reports `overflow`.
