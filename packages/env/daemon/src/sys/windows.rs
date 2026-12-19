//! Windows, following libuv (`src/win/error.c`, `src/win/process.c`, `src/win/fs.c`) and Node's `child_process`.

use super::{
    CommandTransport, Input, Launch, OpenMode, SHELL_COMMAND_ENV_VAR, ShellConfig, path_exists,
    synthetic,
};
use crate::errors::Failure;
use serde_json::{Map, Value};
use std::collections::hash_map::RandomState;
use std::ffi::OsStr;
use std::fs::{File, Metadata};
use std::hash::{BuildHasher, Hasher};
use std::io;
use std::os::windows::ffi::OsStrExt;
use std::os::windows::fs::FileExt;
use std::os::windows::io::{AsHandle, AsRawHandle, BorrowedHandle, FromRawHandle, OwnedHandle};
use std::os::windows::process::{CommandExt, ExitStatusExt};
use std::path::Path;
use std::process::{Command, ExitStatus, Stdio};
use std::sync::OnceLock;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};
use windows_sys::Win32::Foundation::{
    CloseHandle, ERROR_ACCESS_DENIED, ERROR_IO_PENDING, FALSE, FILETIME, GENERIC_READ,
    GENERIC_WRITE, HANDLE, INVALID_HANDLE_VALUE, LocalFree, TRUE, WAIT_OBJECT_0, WAIT_TIMEOUT,
};
use windows_sys::Win32::Security::Authorization::{
    ConvertSidToStringSidW, ConvertStringSecurityDescriptorToSecurityDescriptorW, SDDL_REVISION_1,
};
use windows_sys::Win32::Security::{
    GetLengthSid, GetTokenInformation, PSECURITY_DESCRIPTOR, SECURITY_ATTRIBUTES, TOKEN_QUERY,
    TOKEN_USER, TokenUser,
};
use windows_sys::Win32::Storage::FileSystem::{
    BY_HANDLE_FILE_INFORMATION, CREATE_ALWAYS, CreateFileW, FILE_APPEND_DATA,
    FILE_ATTRIBUTE_NORMAL, FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_FIRST_PIPE_INSTANCE,
    FILE_FLAG_OPEN_REPARSE_POINT, FILE_FLAG_OVERLAPPED, FILE_GENERIC_READ, FILE_GENERIC_WRITE,
    FILE_READ_ATTRIBUTES, FILE_SHARE_DELETE, FILE_SHARE_READ, FILE_SHARE_WRITE,
    FILE_WRITE_ATTRIBUTES, FILE_WRITE_DATA, GetFileInformationByHandle, MOVEFILE_REPLACE_EXISTING,
    MoveFileExW, OPEN_ALWAYS, OPEN_EXISTING, PIPE_ACCESS_INBOUND, PIPE_ACCESS_OUTBOUND, ReadFile,
    WriteFile,
};
use windows_sys::Win32::System::Console::HPCON;
use windows_sys::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW, TH32CS_SNAPPROCESS,
};
use windows_sys::Win32::System::IO::{CancelIoEx, GetOverlappedResult, OVERLAPPED};
use windows_sys::Win32::System::JobObjects::{
    AssignProcessToJobObject, CreateJobObjectW, JOB_OBJECT_LIMIT_DIE_ON_UNHANDLED_EXCEPTION,
    JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
    JobObjectExtendedLimitInformation, SetInformationJobObject, TerminateJobObject,
};
use windows_sys::Win32::System::Pipes::{
    CreateNamedPipeW, PIPE_READMODE_BYTE, PIPE_REJECT_REMOTE_CLIENTS, PIPE_TYPE_BYTE, PIPE_WAIT,
};
use windows_sys::Win32::System::Threading::{
    CREATE_BREAKAWAY_FROM_JOB, CREATE_NEW_PROCESS_GROUP, CREATE_NO_WINDOW, CREATE_SUSPENDED,
    CREATE_UNICODE_ENVIRONMENT, CreateEventW, CreateProcessW, DETACHED_PROCESS,
    DeleteProcThreadAttributeList, EXTENDED_STARTUPINFO_PRESENT, GetCurrentProcess,
    GetExitCodeProcess, GetProcessId, GetProcessTimes, INFINITE, InitializeProcThreadAttributeList,
    LPPROC_THREAD_ATTRIBUTE_LIST, OpenProcess, OpenProcessToken,
    PROC_THREAD_ATTRIBUTE_DESKTOP_APP_POLICY, PROC_THREAD_ATTRIBUTE_HANDLE_LIST,
    PROC_THREAD_ATTRIBUTE_PSEUDOCONSOLE, PROCESS_INFORMATION, PROCESS_QUERY_LIMITED_INFORMATION,
    PROCESS_TERMINATE, ResumeThread, STARTF_USESTDHANDLES, STARTUPINFOEXW, TerminateProcess,
    UpdateProcThreadAttribute, WaitForSingleObject,
};
use windows_sys::Win32::System::WindowsProgramming::PROCESS_CREATION_DESKTOP_APP_BREAKAWAY_DISABLE_PROCESS_TREE;
use windows_sys::core::BOOL;

/// libuv's `uv_translate_sys_error` for the errors file and process operations produce.
pub fn os_error_name(error: &io::Error) -> &'static str {
    let Some(code) = error.raw_os_error() else {
        return "UNKNOWN";
    };
    match code {
        1 => "EISDIR",                             // ERROR_INVALID_FUNCTION
        2 | 3 | 15 | 123 | 161 | 4392 => "ENOENT", // FILE_NOT_FOUND, PATH_NOT_FOUND, INVALID_DRIVE, INVALID_NAME, BAD_PATHNAME, INVALID_REPARSE_DATA
        4 => "EMFILE",                             // ERROR_TOO_MANY_OPEN_FILES
        5 | 1314 => "EPERM",                       // ACCESS_DENIED, PRIVILEGE_NOT_HELD
        6 => "EBADF",                              // ERROR_INVALID_HANDLE
        8 | 14 => "ENOMEM",                        // NOT_ENOUGH_MEMORY, OUTOFMEMORY
        17 => "EXDEV",                             // ERROR_NOT_SAME_DEVICE
        19 => "EROFS",                             // ERROR_WRITE_PROTECT
        32 | 33 => "EBUSY",                        // SHARING_VIOLATION, LOCK_VIOLATION
        39 | 82 | 112 => "ENOSPC",                 // HANDLE_DISK_FULL, CANNOT_MAKE, DISK_FULL
        50 => "ENOTSUP",                           // ERROR_NOT_SUPPORTED
        80 | 183 => "EEXIST",                      // FILE_EXISTS, ALREADY_EXISTS
        13 | 87 | 122 | 131 | 1464 => "EINVAL", // INVALID_DATA, INVALID_PARAMETER, INSUFFICIENT_BUFFER, NEGATIVE_SEEK, SYMLINK_NOT_SUPPORTED
        126 => "ENOENT",                        // ERROR_MOD_NOT_FOUND
        145 => "ENOTEMPTY",                     // ERROR_DIR_NOT_EMPTY
        206 => "ENAMETOOLONG",                  // ERROR_FILENAME_EXCED_RANGE
        267 => "ENOENT",                        // ERROR_DIRECTORY (libuv maps it to ENOENT)
        998 => "EFAULT",                        // ERROR_NOACCESS
        740 | 1920 => "EACCES",                 // ELEVATION_REQUIRED, CANT_ACCESS_FILE
        1921 => "ELOOP",                        // ERROR_CANT_RESOLVE_FILENAME
        _ => "UNKNOWN",
    }
}

pub const PATH_SEPARATOR: &str = "\\";

pub fn read_at(file: &File, buffer: &mut [u8], offset: u64) -> io::Result<usize> {
    file.seek_read(buffer, offset)
}

/// Modification time as seconds and nanoseconds since the epoch; before 1970 the seconds are negative.
pub fn mtime(metadata: &Metadata) -> (i64, i64) {
    let Ok(time) = metadata.modified() else {
        return (0, 0);
    };
    match time.duration_since(UNIX_EPOCH) {
        Ok(after) => (after.as_secs() as i64, i64::from(after.subsec_nanos())),
        Err(before) => {
            let before = before.duration();
            let nanos = i64::from(before.subsec_nanos());
            if nanos == 0 {
                (-(before.as_secs() as i64), 0)
            } else {
                (-(before.as_secs() as i64) - 1, 1_000_000_000 - nanos)
            }
        }
    }
}

/// File index numbers need a handle per file; the creation time tells a replaced file or directory apart instead.
pub fn identity(metadata: &Metadata) -> (u64, u64) {
    use std::os::windows::fs::MetadataExt;
    (0, metadata.creation_time())
}

/// Node's `os.tmpdir()` on Windows.
pub fn tmpdir() -> String {
    let variable = |key: &str| std::env::var(key).ok().filter(|value| !value.is_empty());
    let mut path = variable("TEMP")
        .or_else(|| variable("TMP"))
        .unwrap_or_else(|| {
            format!(
                "{}\\temp",
                variable("SystemRoot")
                    .or_else(|| variable("windir"))
                    .unwrap_or_default()
            )
        });
    if path.len() > 1 && path.ends_with('\\') && !path.ends_with(":\\") {
        path.pop();
    }
    path
}

/// libuv's `uv_os_homedir`: `USERPROFILE` first.
pub fn home() -> String {
    std::env::var("USERPROFILE").unwrap_or_default()
}

/// A NUL-terminated wide path; an embedded NUL fails like the standard library's path conversion (Node rejects such
/// paths before any system call, which the client reports with the same code).
pub fn wide(text: impl AsRef<OsStr>) -> io::Result<Vec<u16>> {
    let mut wide: Vec<u16> = text.as_ref().encode_wide().collect();
    if wide.contains(&0) {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "path contains a NUL byte",
        ));
    }
    wide.push(0);
    Ok(wide)
}

/// libuv's `fs__mkdtemp`: `prefix` plus six characters from `[a-zA-Z0-9]`, retried while the name exists.
pub fn mkdtemp(prefix: &str) -> io::Result<String> {
    const CHARACTERS: &[u8] = b"abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    static COUNTER: AtomicU64 = AtomicU64::new(0);
    let state = RandomState::new();
    for _ in 0..1000 {
        let mut hasher = state.build_hasher();
        hasher.write_u64(COUNTER.fetch_add(1, Ordering::Relaxed));
        let mut random = hasher.finish();
        let mut path = prefix.to_string();
        for _ in 0..6 {
            path.push(CHARACTERS[(random % CHARACTERS.len() as u64) as usize] as char);
            random /= CHARACTERS.len() as u64;
        }
        match std::fs::create_dir(&path) {
            Ok(()) => return Ok(path),
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(error) => return Err(error),
        }
    }
    Err(io::Error::from_raw_os_error(80))
}

/// Windows cannot open a directory as a file and has no `O_NOFOLLOW`: check the path first, as `NodeExecutionEnv` does
/// there (not race-free).
pub fn open_reader(path: &str, no_follow: bool) -> Result<File, Failure> {
    if no_follow
        && std::fs::symlink_metadata(path).is_ok_and(|metadata| metadata.file_type().is_symlink())
    {
        return Err(Failure::new("SYMLINK", "Refusing to follow a symbolic link").path(path));
    }
    if std::fs::metadata(path).is_ok_and(|metadata| metadata.is_dir()) {
        return Err(
            Failure::new("EISDIR", "EISDIR: illegal operation on a directory, read").path(path),
        );
    }
    File::open(path).map_err(|error| Failure::io(&error, "open", path))
}

/// A directory opened to flush its names: Windows flushes a handle only with write access, and opens a file that way
/// too, so the kind is checked first (a read-only file answers `ENOTDIR`, as on POSIX, not `EPERM`) and again on the
/// opened handle (the path may have changed in between).
pub fn open_directory(path: &str) -> io::Result<File> {
    if !std::fs::metadata(path)?.is_dir() {
        return Err(synthetic("ENOTDIR"));
    }
    let directory = open(path, OpenMode::ReadWrite)?;
    if !directory.metadata()?.is_dir() {
        return Err(synthetic("ENOTDIR"));
    }
    Ok(directory)
}

/// libuv's `fs__open` for Node's write modes: `CreateFileW` with its access, sharing and disposition, always with
/// `FILE_FLAG_BACKUP_SEMANTICS`, so a directory opens and later calls on it fail as in Node; creating a file where a
/// directory exists reports `EISDIR`. (Rust's `File::create` opens with `OPEN_ALWAYS` and truncates afterwards.)
pub fn open(path: &str, mode: OpenMode) -> io::Result<File> {
    let (access, disposition) = match mode {
        OpenMode::Read => (FILE_GENERIC_READ, OPEN_EXISTING),
        OpenMode::Write => (FILE_GENERIC_WRITE, CREATE_ALWAYS),
        OpenMode::Append => (
            (FILE_GENERIC_WRITE & !FILE_WRITE_DATA) | FILE_APPEND_DATA,
            OPEN_ALWAYS,
        ),
        OpenMode::ReadWrite => (FILE_GENERIC_READ | FILE_GENERIC_WRITE, OPEN_EXISTING),
    };
    let name = wide(path)?;
    // SAFETY: a NUL-terminated wide path; the returned handle is owned by the File on success.
    let handle = unsafe {
        CreateFileW(
            name.as_ptr(),
            access,
            FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
            std::ptr::null(),
            disposition,
            FILE_ATTRIBUTE_NORMAL | FILE_FLAG_BACKUP_SEMANTICS,
            std::ptr::null_mut(),
        )
    };
    if handle == INVALID_HANDLE_VALUE {
        let error = io::Error::last_os_error();
        // ERROR_FILE_EXISTS while creating means the path is a directory.
        if error.raw_os_error() == Some(80) && matches!(mode, OpenMode::Write | OpenMode::Append) {
            return Err(synthetic("EISDIR"));
        }
        return Err(error);
    }
    // SAFETY: `handle` is a valid, owned file handle.
    Ok(unsafe { File::from_raw_handle(handle as _) })
}

/// libuv's `uv_fs_realpath`: the final path without the `\\?\` prefix.
pub fn realpath(path: &str) -> io::Result<String> {
    let resolved = std::fs::canonicalize(path)?.to_string_lossy().into_owned();
    Ok(if let Some(unc) = resolved.strip_prefix("\\\\?\\UNC\\") {
        format!("\\\\{unc}")
    } else {
        resolved
            .strip_prefix("\\\\?\\")
            .map(str::to_string)
            .unwrap_or(resolved)
    })
}

/// libuv's `fs__rename`: `MoveFileExW` replacing an existing destination.
pub fn rename(from: &str, to: &str) -> io::Result<()> {
    let (from, to) = (wide(from)?, wide(to)?);
    // SAFETY: both arguments are NUL-terminated wide strings that outlive the call.
    if unsafe { MoveFileExW(from.as_ptr(), to.as_ptr(), MOVEFILE_REPLACE_EXISTING) } == 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(())
}

/// Node's `rm` on Windows: a symbolic link or junction to a directory is removed as a directory entry (libuv's
/// `fs__unlink`), and a read-only file is retried after making it writable.
pub fn remove_file(path: &str) -> io::Result<()> {
    use std::os::windows::fs::FileTypeExt;
    if std::fs::symlink_metadata(path).is_ok_and(|metadata| metadata.file_type().is_symlink_dir()) {
        return std::fs::remove_dir(path);
    }
    match std::fs::remove_file(path) {
        Err(error) if error.kind() == io::ErrorKind::PermissionDenied => {
            let mut permissions = std::fs::metadata(path)?.permissions();
            #[allow(clippy::permissions_set_readonly_false)]
            permissions.set_readonly(false);
            std::fs::set_permissions(path, permissions)?;
            std::fs::remove_file(path)
        }
        other => other,
    }
}

/// The daemon's end of a child pipe. The standard library opens it for overlapped I/O, so a blocked read or write can only
/// be cancelled with `CancelIoEx`, not `CancelSynchronousIo`; readers and writers issue their own overlapped operations
/// and wait for them 100 ms at a time instead, like the Unix side's `poll`.
pub trait Pipe: AsRawHandle {}
impl<T: AsRawHandle> Pipe for T {}

/// How long one wait for an overlapped operation lasts before `stop` is looked at again.
const STOP_POLL_MS: u32 = 100;

/// The event of overlapped operations, one at a time, each completed or cancelled by the thread that started it, so
/// nothing is left pending on a buffer that goes away.
struct Overlapped {
    event: OwnedHandle,
}

impl Overlapped {
    fn new() -> io::Result<Overlapped> {
        // SAFETY: a manual-reset, unnamed event; ReadFile and WriteFile reset it when they start.
        let event = unsafe { CreateEventW(std::ptr::null(), TRUE, FALSE, std::ptr::null()) };
        if event.is_null() {
            return Err(io::Error::last_os_error());
        }
        Ok(Overlapped {
            // SAFETY: the event created above, owned from here on.
            event: unsafe { OwnedHandle::from_raw_handle(event as _) },
        })
    }

    /// Run one operation on `handle` that `start` begins with the `OVERLAPPED` it is given; the bytes it transferred,
    /// or `None` once `stop` was set while it waited, after cancelling it.
    fn run(
        &self,
        handle: HANDLE,
        stop: &AtomicBool,
        start: impl FnOnce(*mut OVERLAPPED) -> BOOL,
    ) -> io::Result<Option<u32>> {
        // SAFETY: a zeroed OVERLAPPED is valid; only its event is set.
        let mut overlapped: OVERLAPPED = unsafe { std::mem::zeroed() };
        overlapped.hEvent = self.event.as_raw_handle() as HANDLE;
        if start(&mut overlapped) == FALSE {
            let error = io::Error::last_os_error();
            if error.raw_os_error() != Some(ERROR_IO_PENDING as i32) {
                return Err(error);
            }
        }
        loop {
            // SAFETY: the event outlives the wait.
            let waited = unsafe { WaitForSingleObject(overlapped.hEvent, STOP_POLL_MS) };
            if waited == WAIT_OBJECT_0 {
                return result(handle, &overlapped, FALSE).map(Some);
            }
            if waited == WAIT_TIMEOUT && !stop.load(Ordering::SeqCst) {
                continue;
            }
            let failure = (waited != WAIT_TIMEOUT).then(io::Error::last_os_error);
            // SAFETY: cancels only this operation, then waits for it to finish before `overlapped` and the caller's
            // buffer go away.
            unsafe { CancelIoEx(handle, &overlapped) };
            let _ = result(handle, &overlapped, TRUE);
            return failure.map_or(Ok(None), Err);
        }
    }
}

/// What the overlapped operation on `handle` transferred, waiting for its end with `wait`.
fn result(handle: HANDLE, overlapped: &OVERLAPPED, wait: BOOL) -> io::Result<u32> {
    let mut transferred = 0u32;
    // SAFETY: the OVERLAPPED of an operation started on this handle.
    if unsafe { GetOverlappedResult(handle, overlapped, &mut transferred, wait) } == FALSE {
        return Err(io::Error::last_os_error());
    }
    Ok(transferred)
}

/// Read `pipe` until it ends, `on_data` returns false, or `stop` is set (looked at every 100 ms, also while no output
/// arrives); the pipe closes when this returns.
pub fn read_pipe(pipe: impl Pipe, stop: &AtomicBool, mut on_data: impl FnMut(&[u8]) -> bool) {
    let Ok(io) = Overlapped::new() else {
        return;
    };
    let handle = pipe.as_raw_handle() as HANDLE;
    let mut buffer = vec![0u8; 64 * 1024];
    while !stop.load(Ordering::SeqCst) {
        let read = io.run(handle, stop, |overlapped| {
            // SAFETY: the buffer outlives the operation, which `run` completes or cancels before returning.
            unsafe {
                ReadFile(
                    handle,
                    buffer.as_mut_ptr(),
                    buffer.len() as u32,
                    std::ptr::null_mut(),
                    overlapped,
                )
            }
        });
        // A broken pipe (every writer closed) is the end, as for the standard library's reads.
        match read {
            Ok(Some(read)) if read > 0 => {
                if !on_data(&buffer[..read as usize]) {
                    return;
                }
            }
            _ => return,
        }
    }
}

/// The daemon's end of a pipe a writer thread writes, with the event of its overlapped writes made once, so a write can
/// stop when the program settles.
pub struct PipeWriter<P> {
    pipe: P,
    io: Overlapped,
}

impl<P: AsRawHandle> PipeWriter<P> {
    /// Make the event `pipe`'s writes wait on.
    pub fn new(pipe: P) -> io::Result<PipeWriter<P>> {
        Ok(PipeWriter {
            pipe,
            io: Overlapped::new()?,
        })
    }

    /// Write all of `bytes`, waiting while the program does not read; false once the pipe is closed or `stop` is set
    /// (looked at every 100 ms, also while the write waits).
    pub fn write_all(&mut self, mut bytes: &[u8], stop: &AtomicBool) -> bool {
        let handle = self.pipe.as_raw_handle() as HANDLE;
        while !bytes.is_empty() {
            if stop.load(Ordering::SeqCst) {
                return false;
            }
            let length = bytes.len().min(u32::MAX as usize) as u32;
            let written = self.io.run(handle, stop, |overlapped| {
                // SAFETY: `bytes` outlives the operation, which `run` completes or cancels before returning.
                unsafe {
                    WriteFile(
                        handle,
                        bytes.as_ptr(),
                        length,
                        std::ptr::null_mut(),
                        overlapped,
                    )
                }
            });
            match written {
                Ok(Some(written)) if written > 0 => bytes = &bytes[written as usize..],
                _ => return false,
            }
        }
        true
    }
}

/// libuv's `search_path` for an argv command: a name with a directory is tried as given, otherwise the working
/// directory and then each `PATH` entry; a name without an extension also tries `.com` and `.exe`. Node refuses
/// batch files without a shell.
pub fn resolve_program(
    program: &str,
    cwd: &str,
    env: &Map<String, Value>,
) -> Result<String, Failure> {
    let found = find_program(program, cwd, env, &["com", "exe"])?;
    if is_batch(&found) {
        return Err(Failure::new(
            "spawn_error",
            format!("spawn {program} EINVAL"),
        ));
    }
    Ok(found)
}

/// libuv's `search_path` for `program`, a name without an extension trying each of `extensions` in each directory.
fn find_program(
    program: &str,
    cwd: &str,
    env: &Map<String, Value>,
    extensions: &[&str],
) -> Result<String, Failure> {
    let has_extension = Path::new(program).extension().is_some();
    let candidates = |base: &Path| -> Vec<std::path::PathBuf> {
        let mut names = Vec::new();
        if has_extension {
            names.push(base.to_path_buf());
        }
        for extension in extensions {
            let mut name = base.as_os_str().to_owned();
            name.push(".");
            name.push(extension);
            names.push(name.into());
        }
        names
    };
    let found = if program.contains(['\\', '/', ':']) {
        candidates(&Path::new(cwd).join(program))
            .into_iter()
            .find(|path| path.is_file())
    } else {
        std::iter::once(std::path::PathBuf::from(cwd))
            .chain(path_directories(env))
            .flat_map(|directory| candidates(&directory.join(program)))
            .find(|path| path.is_file())
    };
    found
        .map(|path| path.to_string_lossy().into_owned())
        .ok_or_else(|| Failure::new("spawn_error", format!("spawn {program} ENOENT")))
}

/// Whether `path` names a batch file, which only `cmd.exe` runs.
fn is_batch(path: &str) -> bool {
    let lower = path.to_lowercase();
    lower.ends_with(".bat") || lower.ends_with(".cmd")
}

/// What `process` starts: a program and its whole command line, as `CreateProcessW` takes them.
pub struct ProcessCommand {
    program: String,
    line: String,
}

/// What `process` starts for `argv`: a program as `resolve_program` finds it, its command line as libuv writes it; or a
/// batch file (`npx.cmd`, `uvx.cmd`, a package's shim: found with `.bat` and `.cmd` after `.com` and `.exe`, as
/// `PATHEXT` orders them), which Windows runs only through `cmd.exe`. That runs as cross-spawn runs one, so an MCP
/// server's command works as it does in pi: `cmd.exe /d /s /c "<line>"`, each argument quoted and cmd's special
/// characters escaped (`cmd_argument`).
pub fn process_command(
    argv: &[String],
    cwd: &str,
    env: &Map<String, Value>,
) -> Result<ProcessCommand, Failure> {
    let found = find_program(&argv[0], cwd, env, &["com", "exe", "bat", "cmd"])?;
    if !is_batch(&found) {
        return Ok(ProcessCommand {
            line: command_line(&found, &argv[1..]),
            program: found,
        });
    }
    // An npm shim passes its arguments on with `%*`, which cmd reads a second time.
    let lower = found.to_lowercase().replace('/', "\\");
    let times = if lower.contains("node_modules\\.bin\\") {
        2
    } else {
        1
    };
    // A file's path holds no quote: quoted, cmd reads it whole.
    let mut inner = format!("\"{found}\"");
    for argument in &argv[1..] {
        inner.push(' ');
        inner.push_str(&cmd_argument(argument, times));
    }
    let shell = variable(env, "ComSpec").unwrap_or_else(|| "cmd.exe".into());
    Ok(ProcessCommand {
        line: format!("{} /d /s /c \"{inner}\"", command_line(&shell, &[])),
        program: shell,
    })
}

/// cross-spawn's `escapeArgument`: `argument` quoted for the program's own parser (as `quote_argument` quotes, always
/// in quotes), then each of cmd's special characters escaped with `^`, `times` times (once per reading of cmd's).
fn cmd_argument(argument: &str, times: usize) -> String {
    let mut quoted = String::from("\"");
    let mut backslashes = 0;
    for character in argument.chars() {
        if character == '\\' {
            backslashes += 1;
            continue;
        }
        // Backslashes before a quote are doubled, and the quote escaped; others stay as they are.
        let written = if character == '"' {
            backslashes * 2 + 1
        } else {
            backslashes
        };
        quoted.extend(std::iter::repeat_n('\\', written));
        quoted.push(character);
        backslashes = 0;
    }
    // Before the closing quote, doubled.
    quoted.extend(std::iter::repeat_n('\\', backslashes * 2));
    quoted.push('"');
    (0..times).fold(quoted, |text, _| {
        text.chars()
            .flat_map(|character| {
                let special = CMD_SPECIAL.contains(character);
                special.then_some('^').into_iter().chain([character])
            })
            .collect()
    })
}

/// cross-spawn's `metaCharsRegExp`: what cmd reads as more than itself outside quotes.
const CMD_SPECIAL: &str = "()[]%!^\"`<>&|;, *?";

/// Start `command` (`process_command`) as `spawn` starts a program.
pub fn spawn_process(
    command: &ProcessCommand,
    launch: &Launch,
    stdin: Input,
) -> io::Result<(Child, Group)> {
    spawn_line(&command.program, &command.line, launch, stdin)
}

/// The directories of `PATH`: the request's (its name in any case), else the daemon's.
pub fn path_directories(env: &Map<String, Value>) -> Vec<std::path::PathBuf> {
    std::env::split_paths(&variable(env, "PATH").unwrap_or_default()).collect()
}

/// An environment variable as a command gets it: the request's (its name in any case), else the daemon's.
pub fn variable(env: &Map<String, Value>, name: &str) -> Option<String> {
    env.iter()
        .find(|(key, _)| key.eq_ignore_ascii_case(name))
        .and_then(|(_, value)| value.as_str().map(str::to_string))
        .or_else(|| std::env::var(name).ok())
}

/// Node's `isLegacyWslBashPath`: `^[a-z]:\\windows\\(system32|sysnative)\\bash\.exe$`, case-insensitive.
fn is_legacy_wsl_bash(path: &str) -> bool {
    let normalized = path.replace('/', "\\").to_lowercase();
    let mut characters = normalized.chars();
    characters
        .next()
        .is_some_and(|drive| drive.is_ascii_lowercase())
        && matches!(
            characters.as_str(),
            ":\\windows\\system32\\bash.exe" | ":\\windows\\sysnative\\bash.exe"
        )
}

/// Node's `getBashShellConfig` on Windows. Bash builds for Windows (Git Bash, MSYS2, Cygwin) parse their command line
/// with the Cygwin runtime, which silently cuts quoted arguments after about 8 KB and splits unquoted ones at newlines
/// (#12704), so `bash -c <command>` can run only part of a command. The command goes in an environment variable
/// instead, which arrives whole or not at all. Other shells keep argv.
fn bash_config(program: &str) -> ShellConfig {
    let (args, transport) = if is_legacy_wsl_bash(program) {
        (vec!["-s".into()], CommandTransport::Stdin)
    } else if is_windows_bash(program) {
        (
            vec!["-c".into(), env_command_runner()],
            CommandTransport::Env,
        )
    } else {
        (vec!["-c".into()], CommandTransport::Argv)
    };
    ShellConfig {
        program: program.into(),
        args,
        transport,
    }
}

/// Node's `WINDOWS_ENV_COMMAND_RUNNER`: drops the variable before the command runs, so child processes do not inherit
/// it, and fails if it is missing. The `unset` shares the command's first line, so `$LINENO` and error line numbers
/// match `bash -c`; `--` keeps a command that starts with `-` from being read as an option of `eval`.
fn env_command_runner() -> String {
    let name = SHELL_COMMAND_ENV_VAR;
    format!(
        ": \"${{{name}?pi: the command was not passed in {name}}}\"; eval -- \"unset {name}; ${name}\""
    )
}

/// Node's `isWindowsBashPath`: `bash.exe` or `bash`, not under a `WindowsApps` directory, whose launchers start WSL,
/// which does not receive Windows environment variables.
fn is_windows_bash(path: &str) -> bool {
    let normalized = path.replace('/', "\\").to_lowercase();
    let mut segments: Vec<&str> = normalized.split('\\').collect();
    let name = segments.pop();
    matches!(name, Some("bash.exe" | "bash")) && !segments.contains(&"windowsapps")
}

fn where_bash() -> Option<String> {
    let output = Command::new("where")
        .arg("bash.exe")
        .creation_flags(CREATE_NO_WINDOW)
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let first = String::from_utf8_lossy(&output.stdout)
        .trim()
        .lines()
        .next()?
        .trim()
        .to_string();
    path_exists(&first).then_some(first)
}

/// Node's shell resolution on Windows: a configured shell, Git Bash, `where bash.exe`, or `shell_unavailable`.
pub fn shell_config(shell_path: Option<&str>) -> Result<ShellConfig, Failure> {
    if let Some(configured) = shell_path {
        if path_exists(configured) {
            return Ok(bash_config(configured));
        }
        return Err(Failure::new(
            "shell_unavailable",
            format!("Custom shell path not found: {configured}"),
        ));
    }
    let mut candidates = Vec::new();
    for variable in ["ProgramFiles", "ProgramFiles(x86)"] {
        if let Ok(directory) = std::env::var(variable) {
            candidates.push(format!("{directory}\\Git\\bin\\bash.exe"));
        }
    }
    if let Some(found) = candidates.iter().find(|candidate| path_exists(candidate)) {
        return Ok(bash_config(found));
    }
    if let Some(found) = where_bash() {
        return Ok(bash_config(&found));
    }
    let searched: String = candidates
        .iter()
        .map(|candidate| format!("  {candidate}\n"))
        .collect();
    Err(Failure::new(
        "shell_unavailable",
        format!(
            "No bash shell found. Options:\n  1. Install Git for Windows: https://git-scm.com/download/win\n  2. Add your bash to PATH (Cygwin, MSYS2, etc.)\n  3. Configure an explicit shellPath\n\nSearched Git Bash in:\n{}",
            searched.trim_end()
        ),
    ))
}

/// libuv's `quote_cmd_arg`: how one argument is written into the command line the child splits again.
pub fn quote_argument(argument: &str) -> String {
    if argument.is_empty() {
        return "\"\"".into();
    }
    if !argument.contains([' ', '\t', '"']) {
        return argument.into();
    }
    if !argument.contains(['"', '\\']) {
        return format!("\"{argument}\"");
    }
    // Walk backwards: backslashes before a quote (or the closing quote) are doubled, and quotes are escaped.
    let mut reversed = Vec::new();
    let mut quote_hit = true;
    for character in argument.chars().rev() {
        reversed.push(character);
        if quote_hit && character == '\\' {
            reversed.push('\\');
        } else if character == '"' {
            quote_hit = true;
            reversed.push('\\');
        } else {
            quote_hit = false;
        }
    }
    let mut quoted = String::from("\"");
    quoted.extend(reversed.into_iter().rev());
    quoted.push('"');
    quoted
}

/// Variables libuv copies from the parent into every child environment that lacks them.
const REQUIRED_VARIABLES: [&str; 11] = [
    "HOMEDRIVE",
    "HOMEPATH",
    "LOGONSERVER",
    "PATH",
    "SYSTEMDRIVE",
    "SYSTEMROOT",
    "TEMP",
    "USERDOMAIN",
    "USERNAME",
    "USERPROFILE",
    "WINDIR",
];

/// The child environment as Node builds it on Windows: the variables in object order, sorted by UTF-16 code units,
/// keeping the first of names that differ only in case; then libuv adds required variables the result lacks.
fn child_environment(env: &Map<String, Value>, inherit_env: bool) -> Vec<(String, String)> {
    let mut entries: Vec<(String, String)> = Vec::new();
    let mut set =
        |key: String, value: String| match entries.iter_mut().find(|(name, _)| *name == key) {
            Some(entry) => entry.1 = value,
            None => entries.push((key, value)),
        };
    if inherit_env {
        for (key, value) in std::env::vars_os() {
            set(
                key.to_string_lossy().into_owned(),
                value.to_string_lossy().into_owned(),
            );
        }
    }
    for (key, value) in env {
        if let Some(value) = value.as_str() {
            set(key.clone(), value.to_string());
        }
    }
    entries.sort_by(|(a, _), (b, _)| a.encode_utf16().cmp(b.encode_utf16()));
    let mut seen = std::collections::HashSet::new();
    entries.retain(|(name, _)| seen.insert(name.to_uppercase()));
    for required in REQUIRED_VARIABLES {
        if !entries
            .iter()
            .any(|(name, _)| name.eq_ignore_ascii_case(required))
            && let Ok(value) = std::env::var(required)
        {
            entries.push((required.to_string(), value));
        }
    }
    entries
}

/// A started command: its process and the daemon's ends of its pipes, as the standard library's `Child` has them. The
/// pipes are opened for overlapped I/O, which `read_pipe` and `PipeWriter` use.
pub struct Child {
    process: OwnedHandle,
    pid: u32,
    pub stdin: Option<File>,
    pub stdout: Option<File>,
    pub stderr: Option<File>,
}

impl Child {
    /// The process id.
    pub fn id(&self) -> u32 {
        self.pid
    }

    /// Wait until the process has exited; its exit status.
    pub fn wait(&mut self) -> io::Result<ExitStatus> {
        // SAFETY: a valid process handle while `self` lives.
        if unsafe { WaitForSingleObject(self.process.as_raw_handle() as HANDLE, INFINITE) }
            != WAIT_OBJECT_0
        {
            return Err(io::Error::last_os_error());
        }
        self.exit_status()
    }

    /// The exit status if the process has exited.
    #[cfg(test)]
    pub fn try_wait(&mut self) -> io::Result<Option<ExitStatus>> {
        // SAFETY: a valid process handle while `self` lives.
        match unsafe { WaitForSingleObject(self.process.as_raw_handle() as HANDLE, 0) } {
            WAIT_OBJECT_0 => self.exit_status().map(Some),
            WAIT_TIMEOUT => Ok(None),
            _ => Err(io::Error::last_os_error()),
        }
    }

    fn exit_status(&self) -> io::Result<ExitStatus> {
        let mut code = 0;
        // SAFETY: a valid process handle while `self` lives.
        if unsafe { GetExitCodeProcess(self.process.as_raw_handle() as HANDLE, &mut code) } == FALSE
        {
            return Err(io::Error::last_os_error());
        }
        Ok(ExitStatus::from_raw(code))
    }
}

impl AsHandle for Child {
    fn as_handle(&self) -> BorrowedHandle<'_> {
        self.process.as_handle()
    }
}

/// Start `program` (absolute, or a name the system finds) with `args` as libuv starts commands: its quoting, Node's
/// environment, a hidden console, piped stdout and stderr; with its group (`Group`). It starts suspended and runs once
/// it is in its job, so nothing it starts misses the job. Done here rather than with the standard library's `Command`,
/// which on stable Rust cannot pass process attributes:
/// - Only its three standard handles reach it (`PROC_THREAD_ATTRIBUTE_HANDLE_LIST`), not what else the daemon holds
///   inheritable, such as its own connection to the client, which a background process would keep open.
/// - A packaged app that starts other programs keeps them in the job (`keeps_children_in_package`).
///
/// Once `CommandExt::spawn_with_attributes` is stable (feature `windows_process_extensions_raw_attribute`,
/// <https://github.com/rust-lang/rust/issues/114854>), the standard library's `Command` may replace this, `Child` and
/// the pipes below: it passes the policy as is; the handle list must name the very handles it gives the child as
/// stdio, which it creates (or duplicates) itself, so check that first.
pub fn spawn(
    program: &str,
    args: &[String],
    launch: &Launch,
    stdin: Input,
) -> io::Result<(Child, Group)> {
    spawn_line(program, &command_line(program, args), launch, stdin)
}

/// `spawn`, its command line `line` as written (a program's own, `command_line`'s, first).
fn spawn_line(
    program: &str,
    line: &str,
    launch: &Launch,
    stdin: Input,
) -> io::Result<(Child, Group)> {
    let (our_stdin, their_stdin) = match stdin {
        Input::Null => (None, null_device()?),
        Input::Pipe => {
            let (ours, theirs) = pipe(Flow::ToChild)?;
            (Some(ours), theirs)
        }
    };
    let (our_stdout, their_stdout) = pipe(Flow::FromChild)?;
    let (our_stderr, their_stderr) = pipe(Flow::FromChild)?;
    let handles =
        [&their_stdin, &their_stdout, &their_stderr].map(|handle| handle.as_raw_handle() as HANDLE);
    let (mut child, group) = start(program, line, launch, Streams::Handles(&handles))?;
    child.stdin = our_stdin;
    child.stdout = Some(our_stdout);
    child.stderr = Some(our_stderr);
    Ok((child, group))
}

/// Start `program` as `spawn` does, but attached to the pseudo-console `console` (`pty::windows`), which gives it its
/// standard streams: it inherits no handle and has no pipes of the daemon's.
pub fn spawn_in_console(
    program: &str,
    args: &[String],
    launch: &Launch,
    console: HPCON,
) -> io::Result<(Child, Group)> {
    start(
        program,
        &command_line(program, args),
        launch,
        Streams::Console(console),
    )
}

/// Where a started program's standard streams go.
enum Streams<'a> {
    /// Its three standard handles, which are all it inherits; its window is hidden.
    Handles(&'a [HANDLE; 3]),
    /// A pseudo-console. Its standard handles are set, but null: otherwise a program started from a process with
    /// redirected stdio, as the daemon is, writes to the daemon's stdout instead of the console.
    Console(HPCON),
}

/// Create the process suspended, put it in its group, and let it run.
fn start(
    program: &str,
    line: &str,
    launch: &Launch,
    streams: Streams,
) -> io::Result<(Child, Group)> {
    let (child, thread) = create(program, line, launch, streams, CREATE_SUSPENDED)?;
    let fail = |child: Child, error: io::Error| {
        // SAFETY: a valid process handle; the process never ran.
        unsafe { TerminateProcess(child.process.as_raw_handle() as HANDLE, 1) };
        Err(error)
    };
    let group = match group(&child) {
        Ok(group) => group,
        Err(error) => return fail(child, error),
    };
    // SAFETY: the main thread's handle, created suspended above.
    if unsafe { ResumeThread(thread.as_raw_handle() as HANDLE) } == u32::MAX {
        return fail(child, io::Error::last_os_error());
    }
    Ok((child, group))
}

/// Start `program` outside every group of the daemon's, for a process that outlives it (a kept terminal's holder):
/// without a console (`DETACHED_PROCESS`), out of a job the daemon runs in where that job allows it (Node's job for its
/// children does, silently; one that forbids it keeps the program in it), and in no job of the daemon's. Its stdin and
/// stdout are pipes (the daemon's ends overlapped, for `read_pipe` and `PipeWriter`), its stderr the null device, and
/// those are all it inherits. It runs in the system folder, which is never removed while it runs there.
pub fn spawn_detached(program: &str, args: &[String]) -> io::Result<Child> {
    let (our_stdin, their_stdin) = pipe(Flow::ToChild)?;
    let (our_stdout, their_stdout) = pipe(Flow::FromChild)?;
    let their_stderr = open_inheritable(
        &wide("NUL")?,
        GENERIC_WRITE,
        FILE_SHARE_READ | FILE_SHARE_WRITE,
    )?;
    let handles =
        [&their_stdin, &their_stdout, &their_stderr].map(|handle| handle.as_raw_handle() as HANDLE);
    let system = std::env::var("SystemRoot").unwrap_or_else(|_| r"C:\Windows".into());
    let launch = Launch {
        cwd: &system,
        env: &Map::new(),
        inherit_env: true,
    };
    let detached = DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP;
    let line = command_line(program, args);
    let created = create(
        program,
        &line,
        &launch,
        Streams::Handles(&handles),
        detached | CREATE_BREAKAWAY_FROM_JOB,
    );
    // A job that forbids breaking away refuses the start; then the program stays in that job, as everything else does.
    let created = match created {
        Err(error) if error.raw_os_error() == Some(ERROR_ACCESS_DENIED as i32) => create(
            program,
            &line,
            &launch,
            Streams::Handles(&handles),
            detached,
        ),
        other => other,
    };
    let (mut child, _thread) = created?;
    child.stdin = Some(our_stdin);
    child.stdout = Some(our_stdout);
    Ok(child)
}

/// `CreateProcessW` of `program` with command line `line`, `streams` and the creation flags `flags` adds; the process
/// and its main thread.
fn create(
    program: &str,
    line: &str,
    launch: &Launch,
    streams: Streams,
    flags: u32,
) -> io::Result<(Child, OwnedHandle)> {
    let mut line = wide(line)?;
    let environment = environment_block(launch.env, launch.inherit_env)?;
    let cwd = wide(launch.cwd)?;
    let policy = PROCESS_CREATION_DESKTOP_APP_BREAKAWAY_DISABLE_PROCESS_TREE;
    let mut attributes = AttributeList::new(2)?;
    // SAFETY: zeroed structs are valid; the fields set are what the call reads.
    let mut startup: STARTUPINFOEXW = unsafe { std::mem::zeroed() };
    startup.StartupInfo.cb = std::mem::size_of::<STARTUPINFOEXW>() as u32;
    startup.StartupInfo.dwFlags = STARTF_USESTDHANDLES;
    let (inherit, window) = match streams {
        Streams::Handles(handles) => {
            attributes.set(PROC_THREAD_ATTRIBUTE_HANDLE_LIST, handles)?;
            [
                startup.StartupInfo.hStdInput,
                startup.StartupInfo.hStdOutput,
                startup.StartupInfo.hStdError,
            ] = *handles;
            // Ignored with `DETACHED_PROCESS`, which has no console at all.
            (TRUE, CREATE_NO_WINDOW)
        }
        Streams::Console(console) => {
            attributes.set_console(console)?;
            (FALSE, 0)
        }
    };
    if keeps_children_in_package(program) {
        attributes.set(PROC_THREAD_ATTRIBUTE_DESKTOP_APP_POLICY, &policy)?;
    }
    startup.lpAttributeList = attributes.pointer();
    // SAFETY: as above.
    let mut information: PROCESS_INFORMATION = unsafe { std::mem::zeroed() };
    // SAFETY: NUL-terminated wide strings, an environment block and an attribute list that outlive the call.
    let created = unsafe {
        CreateProcessW(
            std::ptr::null(),
            line.as_mut_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            inherit,
            flags | window | CREATE_UNICODE_ENVIRONMENT | EXTENDED_STARTUPINFO_PRESENT,
            environment.as_ptr().cast(),
            cwd.as_ptr(),
            &startup.StartupInfo,
            &mut information,
        )
    };
    if created == FALSE {
        return Err(io::Error::last_os_error());
    }
    // SAFETY: handles the call created, owned from here.
    let (process, thread) = unsafe {
        (
            OwnedHandle::from_raw_handle(information.hProcess as _),
            OwnedHandle::from_raw_handle(information.hThread as _),
        )
    };
    let child = Child {
        process,
        pid: information.dwProcessId,
        stdin: None,
        stdout: None,
        stderr: None,
    };
    Ok((child, thread))
}

/// The packaged apps `keeps_children_in_package` starts so that their children stay in the job, by the file name of
/// their App Execution Alias. Windows starts a packaged app's children outside its package, and so outside every job,
/// unless the app is started with `DISABLE_PROCESS_TREE`; its children then run in its package. An app belongs here
/// when it is a command-line program that starts others and its manifest disables both `FileSystemWriteVirtualization`
/// and `RegistryWriteVirtualization`, so that its children's writes to `%APPDATA%` and the registry are not redirected
/// into the package. Not here, for that reason: the Store's Python (file system virtualization on; its alias names are
/// also those of App Installer's stub that offers to install it) and Windows Terminal.
const CHILDREN_KEPT_IN_PACKAGE: [&str; 3] = [
    // PowerShell and PowerShell Preview (Microsoft.PowerShell, Microsoft.PowerShellPreview).
    "pwsh.exe",
    "pwsh-preview.exe",
    // WinGet, which runs installers (App Installer, Microsoft.DesktopAppInstaller).
    "winget.exe",
];

/// Whether `program` is the App Execution Alias (under a `WindowsApps` directory) of an app in
/// `CHILDREN_KEPT_IN_PACKAGE`.
fn keeps_children_in_package(program: &str) -> bool {
    let normalized = program.replace('/', "\\").to_lowercase();
    let mut segments: Vec<&str> = normalized.split('\\').collect();
    let name = segments.pop();
    name.is_some_and(|name| CHILDREN_KEPT_IN_PACKAGE.contains(&name))
        && segments.contains(&"windowsapps")
}

/// The command line libuv builds: the program in quotes (it cannot contain any), then each argument as `quote_argument`
/// writes it.
fn command_line(program: &str, args: &[String]) -> String {
    let mut line = format!("\"{program}\"");
    for argument in args {
        line.push(' ');
        line.push_str(&quote_argument(argument));
    }
    line
}

/// `child_environment` as a Unicode environment block: `NAME=value` strings, each NUL-terminated, then a NUL.
fn environment_block(env: &Map<String, Value>, inherit_env: bool) -> io::Result<Vec<u16>> {
    let mut block = Vec::new();
    for (key, value) in child_environment(env, inherit_env) {
        if key.contains('\0') || value.contains('\0') {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "environment variable contains a NUL byte",
            ));
        }
        block.extend(key.encode_utf16());
        block.push(u16::from(b'='));
        block.extend(value.encode_utf16());
        block.push(0);
    }
    // An empty block is two NULs.
    if block.is_empty() {
        block.push(0);
    }
    block.push(0);
    Ok(block)
}

/// A `PROC_THREAD_ATTRIBUTE_LIST`; the values set must live as long as it does, since it holds their addresses.
struct AttributeList<'a> {
    buffer: Vec<usize>,
    values: std::marker::PhantomData<&'a ()>,
}

impl<'a> AttributeList<'a> {
    /// A list with room for `count` attributes.
    fn new(count: u32) -> io::Result<AttributeList<'a>> {
        let mut size = 0;
        // SAFETY: asks for the size only; this first call fails by design.
        unsafe { InitializeProcThreadAttributeList(std::ptr::null_mut(), count, 0, &mut size) };
        let mut buffer = vec![0usize; size.div_ceil(std::mem::size_of::<usize>())];
        // SAFETY: a buffer of at least the size asked for.
        if unsafe {
            InitializeProcThreadAttributeList(buffer.as_mut_ptr().cast(), count, 0, &mut size)
        } == FALSE
        {
            return Err(io::Error::last_os_error());
        }
        Ok(AttributeList {
            buffer,
            values: std::marker::PhantomData,
        })
    }

    fn pointer(&mut self) -> LPPROC_THREAD_ATTRIBUTE_LIST {
        self.buffer.as_mut_ptr().cast()
    }

    /// Set `attribute` to `value`.
    fn set<T>(&mut self, attribute: u32, value: &'a T) -> io::Result<()> {
        // SAFETY: `value` outlives the list (`'a`).
        unsafe {
            self.update(
                attribute,
                (value as *const T).cast(),
                std::mem::size_of::<T>(),
            )
        }
    }

    /// Attach the process to the pseudo-console `console`. This attribute's value is the console's handle itself, not
    /// a pointer to it.
    fn set_console(&mut self, console: HPCON) -> io::Result<()> {
        // SAFETY: the value is the handle, which the list holds as it is; nothing is pointed to.
        unsafe {
            self.update(
                PROC_THREAD_ATTRIBUTE_PSEUDOCONSOLE,
                console as *const std::ffi::c_void,
                std::mem::size_of::<HPCON>(),
            )
        }
    }

    /// `UpdateProcThreadAttribute` with `value` of `size` as the call takes it.
    ///
    /// # Safety
    /// What `value` points to, if anything, must outlive the list.
    unsafe fn update(
        &mut self,
        attribute: u32,
        value: *const std::ffi::c_void,
        size: usize,
    ) -> io::Result<()> {
        // SAFETY: an initialized list; the caller keeps a pointed-to value alive.
        let set = unsafe {
            UpdateProcThreadAttribute(
                self.pointer(),
                0,
                attribute as usize,
                value,
                size,
                std::ptr::null_mut(),
                std::ptr::null(),
            )
        };
        if set == FALSE {
            return Err(io::Error::last_os_error());
        }
        Ok(())
    }
}

impl Drop for AttributeList<'_> {
    fn drop(&mut self) {
        // SAFETY: a list `new` initialized.
        unsafe { DeleteProcThreadAttributeList(self.pointer()) };
    }
}

/// A security descriptor whose access list grants this process's user full access and nobody else any. A named pipe's
/// default one lets every user read, while a Unix pipe or socket in a private folder is the user's alone.
pub struct UserOnly(PSECURITY_DESCRIPTOR);

// SAFETY: the descriptor is read-only memory, made once and kept for the process's life (`this_user`).
unsafe impl Send for UserOnly {}
// SAFETY: as above; nothing writes it after it was made.
unsafe impl Sync for UserOnly {}

impl UserOnly {
    /// The descriptor admitting only the user `sid` (`S-1-5-21-…`).
    fn admitting(sid: &str) -> io::Result<UserOnly> {
        let sddl = wide(format!("D:P(A;;GA;;;{sid})"))?;
        let mut descriptor: PSECURITY_DESCRIPTOR = std::ptr::null_mut();
        // SAFETY: a NUL-terminated wide SDDL string; the call allocates the descriptor, freed on drop.
        if unsafe {
            ConvertStringSecurityDescriptorToSecurityDescriptorW(
                sddl.as_ptr(),
                SDDL_REVISION_1,
                &mut descriptor,
                std::ptr::null_mut(),
            )
        } == FALSE
        {
            return Err(io::Error::last_os_error());
        }
        Ok(UserOnly(descriptor))
    }

    /// Security attributes with this descriptor, for a handle that is not inherited.
    pub fn attributes(&self) -> SECURITY_ATTRIBUTES {
        SECURITY_ATTRIBUTES {
            nLength: std::mem::size_of::<SECURITY_ATTRIBUTES>() as u32,
            lpSecurityDescriptor: self.0,
            bInheritHandle: FALSE,
        }
    }
}

impl Drop for UserOnly {
    fn drop(&mut self) {
        // SAFETY: the descriptor `admitting` allocated, freed once.
        unsafe { LocalFree(self.0) };
    }
}

/// This process's user: its SID, as bytes and as text, and the descriptor admitting only it.
struct ThisUser {
    sid: Vec<u8>,
    text: String,
    access: UserOnly,
}

/// This process's user, made on first use. A failure is not kept: the next call tries again.
fn this_user() -> io::Result<&'static ThisUser> {
    static USER: OnceLock<ThisUser> = OnceLock::new();
    if let Some(user) = USER.get() {
        return Ok(user);
    }
    // SAFETY: the pseudo-handle of this process, valid without closing.
    let sid = process_user(unsafe { GetCurrentProcess() })?;
    let text = sid_text(&sid)?;
    let access = UserOnly::admitting(&text)?;
    // A thread that made it at the same time keeps the first; this copy is dropped.
    Ok(USER.get_or_init(|| ThisUser { sid, text, access }))
}

/// The `UserOnly` descriptor of this process's user.
pub fn user_only() -> io::Result<&'static UserOnly> {
    this_user().map(|user| &user.access)
}

/// This process's user, as a SID string (`S-1-5-21-…`).
pub fn user_sid() -> io::Result<&'static str> {
    this_user().map(|user| user.text.as_str())
}

/// Whether the process `pid` runs as this process's user.
pub fn same_user(pid: u32) -> bool {
    let Ok(user) = this_user() else {
        return false;
    };
    // SAFETY: a plain query; the handle is owned from here.
    let process = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid) };
    if process.is_null() {
        return false;
    }
    // SAFETY: the handle opened above.
    let process = unsafe { OwnedHandle::from_raw_handle(process as _) };
    // Two SIDs are equal byte for byte exactly when `EqualSid` says so.
    process_user(process.as_raw_handle() as HANDLE).is_ok_and(|sid| sid == user.sid)
}

/// The user of the process `process`, as a SID's bytes.
fn process_user(process: HANDLE) -> io::Result<Vec<u8>> {
    let mut token: HANDLE = std::ptr::null_mut();
    // SAFETY: a process handle with query access; the token is owned from here.
    if unsafe { OpenProcessToken(process, TOKEN_QUERY, &mut token) } == FALSE {
        return Err(io::Error::last_os_error());
    }
    // SAFETY: the token opened above.
    let token = unsafe { OwnedHandle::from_raw_handle(token as _) };
    // TOKEN_USER and the SID after it: a SID has at most 68 bytes.
    let mut buffer = [0usize; 16];
    let mut size = 0u32;
    // SAFETY: a buffer of the given size, aligned for TOKEN_USER.
    if unsafe {
        GetTokenInformation(
            token.as_raw_handle() as HANDLE,
            TokenUser,
            buffer.as_mut_ptr().cast(),
            std::mem::size_of_val(&buffer) as u32,
            &mut size,
        )
    } == FALSE
    {
        return Err(io::Error::last_os_error());
    }
    // SAFETY: the call wrote a TOKEN_USER at the buffer's start, whose SID lies in the buffer and is valid.
    unsafe {
        let sid = (*buffer.as_ptr().cast::<TOKEN_USER>()).User.Sid;
        Ok(std::slice::from_raw_parts(sid.cast::<u8>(), GetLengthSid(sid) as usize).to_vec())
    }
}

/// A SID's text (`S-1-5-21-…`).
fn sid_text(sid: &[u8]) -> io::Result<String> {
    let mut text: *mut u16 = std::ptr::null_mut();
    // SAFETY: a valid SID, which the call only reads; it allocates the string, freed below.
    if unsafe { ConvertSidToStringSidW(sid.as_ptr().cast_mut().cast(), &mut text) } == FALSE {
        return Err(io::Error::last_os_error());
    }
    // SAFETY: a NUL-terminated string the call allocated, freed once read.
    unsafe {
        let length = (0..).take_while(|&index| *text.add(index) != 0).count();
        let sid = String::from_utf16_lossy(std::slice::from_raw_parts(text, length));
        LocalFree(text.cast());
        Ok(sid)
    }
}

/// Which way a standard stream's pipe carries data.
pub enum Flow {
    ToChild,
    FromChild,
}

/// The size of a pipe's buffers, that of one read of `read_pipe`.
const PIPE_BUFFER: u32 = 64 * 1024;

/// A pipe for one standard stream: the daemon's end, opened for overlapped I/O, and the command's, inheritable. Its end
/// is inheritable from its creation until `spawn` (or `pty::windows::spawn`, once the console has its copy) closes it,
/// so a child the standard library starts meanwhile elsewhere in the daemon (`where bash.exe`) gets a copy too, until
/// it exits; commands get only their own (the handle list).
pub fn pipe(flow: Flow) -> io::Result<(File, OwnedHandle)> {
    static NEXT: AtomicU64 = AtomicU64::new(0);
    let name = wide(format!(
        r"\\.\pipe\pi-env-{}-{}-{:x}",
        std::process::id(),
        NEXT.fetch_add(1, Ordering::Relaxed),
        u128::from_le_bytes(super::random_bytes())
    ))?;
    // The command's access as libuv gives it.
    let (ours, theirs) = match flow {
        Flow::ToChild => (PIPE_ACCESS_OUTBOUND, GENERIC_READ | FILE_WRITE_ATTRIBUTES),
        Flow::FromChild => (PIPE_ACCESS_INBOUND, GENERIC_WRITE | FILE_READ_ATTRIBUTES),
    };
    // Only this user may open it, as only the daemon may open a Unix pipe: another user can't even race the daemon's
    // own open of the other end.
    let attributes = user_only()?.attributes();
    // SAFETY: a NUL-terminated wide name and security attributes that outlive the call; the handle is owned from here.
    let ours = unsafe {
        let handle = CreateNamedPipeW(
            name.as_ptr(),
            ours | FILE_FLAG_OVERLAPPED | FILE_FLAG_FIRST_PIPE_INSTANCE,
            PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_WAIT | PIPE_REJECT_REMOTE_CLIENTS,
            1,
            PIPE_BUFFER,
            PIPE_BUFFER,
            0,
            &attributes,
        );
        if handle == INVALID_HANDLE_VALUE {
            return Err(io::Error::last_os_error());
        }
        File::from_raw_handle(handle as _)
    };
    let theirs = open_inheritable(&name, theirs, 0)?;
    Ok((ours, theirs))
}

/// The null device as a command's stdin, inheritable.
fn null_device() -> io::Result<OwnedHandle> {
    open_inheritable(
        &wide("NUL")?,
        GENERIC_READ,
        FILE_SHARE_READ | FILE_SHARE_WRITE,
    )
}

/// Open the existing `name` (NUL-terminated) with `access` and `share`, as an inheritable handle.
fn open_inheritable(name: &[u16], access: u32, share: u32) -> io::Result<OwnedHandle> {
    let inheritable = SECURITY_ATTRIBUTES {
        nLength: std::mem::size_of::<SECURITY_ATTRIBUTES>() as u32,
        lpSecurityDescriptor: std::ptr::null_mut(),
        bInheritHandle: TRUE,
    };
    // SAFETY: a NUL-terminated wide name and valid security attributes; the handle is owned from here.
    unsafe {
        let handle = CreateFileW(
            name.as_ptr(),
            access,
            share,
            &inheritable,
            OPEN_EXISTING,
            0,
            std::ptr::null_mut(),
        );
        if handle == INVALID_HANDLE_VALUE {
            return Err(io::Error::last_os_error());
        }
        Ok(OwnedHandle::from_raw_handle(handle as _))
    }
}

/// Set a job's limit flags, clearing its other limits; false if that failed.
fn set_limits(job: HANDLE, flags: u32) -> bool {
    // SAFETY: a zeroed, correctly sized information struct for a job handle the caller holds.
    unsafe {
        let mut information: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
        information.BasicLimitInformation.LimitFlags = flags;
        SetInformationJobObject(
            job,
            JobObjectExtendedLimitInformation,
            (&information as *const JOBOBJECT_EXTENDED_LIMIT_INFORMATION).cast(),
            std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
        ) != FALSE
    }
}

/// Nothing to do: the daemon cannot catch `TerminateProcess`. When it ends, the job objects it holds kill what its
/// running commands started (see `Group`).
pub fn on_exit_signal(_on_signal: impl FnOnce(i32) + Send + 'static) {}

/// What ends a command: the program and, where one could be set up, its job object, which holds everything it starts,
/// also processes whose parent exited, since none may break away. Until released the job is killed with the daemon
/// (the job is closed with it).
pub struct Group {
    /// The program, held so that its pid, which its children name as their parent, names no other process meanwhile.
    program: OwnedHandle,
    /// `None` where no job could be set up (a parent job that forbids it, say): the program then runs without one,
    /// ending the group reaches only what the walk from the program finds, and the daemon's end does not reach it.
    job: Option<OwnedHandle>,
}

/// The group of a program just started, in a job of its own where one can be set up; `spawn` makes it before the
/// program runs.
pub fn group(program: &impl AsHandle) -> io::Result<Group> {
    // Before the job: a job dropped on a later failure would kill the program.
    let held = program.as_handle().try_clone_to_owned()?;
    Ok(Group {
        job: own_job(&held).ok(),
        program: held,
    })
}

/// The limits of a command's job besides `KILL_ON_JOB_CLOSE`, which it has until released. A crash ends the process
/// instead of waiting for an error report nobody sees, as in libuv's job. No breakaway, not even on request: Git
/// Bash's runtime starts every child with `CREATE_BREAKAWAY_FROM_JOB` where the job allows it, so nothing a bash command
/// starts would stay in the job. A program that asks to break away fails to start that child (access denied).
const JOB_LIMITS: u32 = JOB_OBJECT_LIMIT_DIE_ON_UNHANDLED_EXCEPTION;

/// A job object for `program` alone, which ends what is in it once its handle closes.
fn own_job(program: &OwnedHandle) -> io::Result<OwnedHandle> {
    // SAFETY: a plain Win32 call; the job handle is owned from here.
    let job = unsafe {
        let job = CreateJobObjectW(std::ptr::null(), std::ptr::null());
        if job.is_null() {
            return Err(io::Error::last_os_error());
        }
        OwnedHandle::from_raw_handle(job as _)
    };
    if !set_limits(
        job.as_raw_handle() as _,
        JOB_LIMITS | JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    )
        // SAFETY: both handles are valid for the duration of the call.
        || unsafe { AssignProcessToJobObject(job.as_raw_handle() as _, program.as_raw_handle() as _) }
            == FALSE
    {
        return Err(io::Error::last_os_error());
    }
    Ok(job)
}

impl Group {
    /// Kill the program if it still runs, its descendants, and what is left in its job. The walk from the program
    /// reaches descendants outside the job, which a packaged (MSIX) program's children are (they leave every job, unless
    /// `keeps_children_in_package`), while their parent runs; only a job holds those whose parent exited.
    pub fn end(&self) {
        // The program first, so that it starts no other child while the walk kills its children (a script's next
        // step); its held handle keeps its pid and creation time for the walk.
        // SAFETY: a valid process handle while `self` lives.
        unsafe { TerminateProcess(self.program.as_raw_handle() as HANDLE, 1) };
        // Before the job ends: the walk opens each process on its way, which fails for one the job killed.
        kill_descendants(&self.program);
        if let Some(job) = &self.job {
            // SAFETY: a valid job handle while `self` lives.
            unsafe { TerminateJobObject(job.as_raw_handle() as _, 1) };
        }
    }

    /// Let go of the group, leaving what is left in its job running, also once the daemon ends.
    pub fn release(self) {
        if let Some(job) = &self.job {
            // Without `KILL_ON_JOB_CLOSE`, closing the handle kills nothing.
            set_limits(job.as_raw_handle() as _, JOB_LIMITS);
        }
    }
}

/// Wait until `child` has exited; its open handle keeps its pid from naming another process.
pub fn wait_for_exit(child: &mut Child) -> io::Result<()> {
    child.wait().map(drop)
}

/// Kill the descendants of `root`, walking by parent pid through one snapshot of the processes, as `taskkill /T` does.
/// Pids are reused, so a process is skipped if it was created before the process its parent pid names (that pid named
/// another, exited process) or after the snapshot (its own pid did).
fn kill_descendants(root: &OwnedHandle) {
    let Some(root_time) = creation_time(root) else {
        return;
    };
    // SAFETY: a valid process handle.
    let root_pid = unsafe { GetProcessId(root.as_raw_handle() as HANDLE) };
    let snapshot_time = now();
    let processes = processes();
    // Held until the walk ends, so the pid of a killed process names no other process meanwhile.
    let mut killed: Vec<(u32, OwnedHandle)> = Vec::new();
    let mut parents = vec![(root_pid, root_time)];
    while let Some((parent, parent_time)) = parents.pop() {
        for &(pid, parent_pid) in &processes {
            if parent_pid != parent
                || pid == root_pid
                || killed.iter().any(|(seen, _)| *seen == pid)
            {
                continue;
            }
            // SAFETY: a plain process query; the handle is owned from here.
            let handle = unsafe {
                let handle = OpenProcess(
                    PROCESS_TERMINATE | PROCESS_QUERY_LIMITED_INFORMATION,
                    FALSE,
                    pid,
                );
                if handle.is_null() {
                    continue;
                }
                OwnedHandle::from_raw_handle(handle as _)
            };
            let Some(time) =
                creation_time(&handle).filter(|time| (parent_time..=snapshot_time).contains(time))
            else {
                continue;
            };
            // SAFETY: a valid process handle opened for termination.
            unsafe { TerminateProcess(handle.as_raw_handle() as HANDLE, 1) };
            parents.push((pid, time));
            killed.push((pid, handle));
        }
    }
}

/// The current time in the ticks of `creation_time`.
fn now() -> u64 {
    // FILETIME counts 100 ns ticks from 1601, 11,644,473,600 s before the Unix epoch.
    let since_epoch = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default();
    (since_epoch.as_nanos() / 100) as u64 + 116_444_736_000_000_000
}

/// When `process` was created, in 100 ns ticks since 1601 (FILETIME).
fn creation_time(process: &OwnedHandle) -> Option<u64> {
    // SAFETY: zeroed FILETIMEs for the call to fill, on a valid process handle.
    unsafe {
        let mut times: [FILETIME; 4] = std::mem::zeroed();
        let [creation, exit, kernel, user] = &mut times;
        if GetProcessTimes(
            process.as_raw_handle() as HANDLE,
            creation,
            exit,
            kernel,
            user,
        ) == FALSE
        {
            return None;
        }
        Some((u64::from(creation.dwHighDateTime) << 32) | u64::from(creation.dwLowDateTime))
    }
}

/// The pid and parent pid of every process, from one Toolhelp snapshot.
fn processes() -> Vec<(u32, u32)> {
    let mut processes = Vec::new();
    // SAFETY: a snapshot handle owned from here, and an entry with its size set, as the walk requires.
    unsafe {
        let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snapshot == INVALID_HANDLE_VALUE {
            return processes;
        }
        let snapshot = OwnedHandle::from_raw_handle(snapshot as _);
        let mut entry: PROCESSENTRY32W = std::mem::zeroed();
        entry.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
        let mut more = Process32FirstW(snapshot.as_raw_handle() as HANDLE, &mut entry) != FALSE;
        while more {
            processes.push((entry.th32ProcessID, entry.th32ParentProcessID));
            more = Process32NextW(snapshot.as_raw_handle() as HANDLE, &mut entry) != FALSE;
        }
    }
    processes
}

/// Exit codes are unsigned 32-bit values on Windows (an access violation is 3221225477).
pub fn exit_code(status: ExitStatus) -> i64 {
    i64::from(status.code().unwrap_or(1) as u32)
}

/// Windows listings keep the file system's order; nothing sorts by raw names.
pub fn raw_name(_name: &OsStr) -> Option<Vec<u8>> {
    None
}

/// The per-drive working directories of the `=C:` variables, which Node's `path.resolve` uses for drive-relative paths.
pub fn drive_cwds() -> Map<String, Value> {
    std::env::vars_os()
        .filter_map(|(key, value)| {
            let key = key.to_str()?;
            let bytes = key.as_bytes();
            (bytes.len() == 3
                && bytes[0] == b'='
                && bytes[1].is_ascii_alphabetic()
                && bytes[2] == b':')
                .then(|| {
                    (
                        key[1..].to_ascii_uppercase(),
                        Value::String(value.to_string_lossy().into_owned()),
                    )
                })
        })
        .collect()
}

/// libuv's `scandir` and `opendir` report a file as `ENOTDIR` (elsewhere `ERROR_DIRECTORY` is `ENOENT`).
pub fn read_dir(path: &str) -> io::Result<std::fs::ReadDir> {
    std::fs::read_dir(path).map_err(|error| {
        if error.raw_os_error() == Some(267) {
            synthetic("ENOTDIR")
        } else {
            error
        }
    })
}

/// Volume serial number and file index of `path`, as libuv's `stat` reports `dev` and `ino`: the creation time is not
/// enough, because NTFS gives a file created under a recently removed name the old one's creation time ("tunneling").
/// Opens a handle, like libuv; falls back to the metadata when the path cannot be opened.
pub fn path_identity(path: &str, metadata: &Metadata, follow: bool) -> (u64, u64) {
    let Ok(name) = wide(path) else {
        return identity(metadata);
    };
    let flags = FILE_FLAG_BACKUP_SEMANTICS
        | if follow {
            0
        } else {
            FILE_FLAG_OPEN_REPARSE_POINT
        };
    // SAFETY: a NUL-terminated wide path; the handle is closed below.
    let handle = unsafe {
        CreateFileW(
            name.as_ptr(),
            0,
            FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
            std::ptr::null(),
            OPEN_EXISTING,
            flags,
            std::ptr::null_mut(),
        )
    };
    if handle == INVALID_HANDLE_VALUE {
        return identity(metadata);
    }
    // SAFETY: a valid handle and a zeroed buffer for the call to fill.
    let mut information: BY_HANDLE_FILE_INFORMATION = unsafe { std::mem::zeroed() };
    let found = unsafe { GetFileInformationByHandle(handle, &mut information) } != 0;
    // SAFETY: the handle opened above.
    unsafe { CloseHandle(handle) };
    if !found {
        return identity(metadata);
    }
    (
        u64::from(information.dwVolumeSerialNumber),
        (u64::from(information.nFileIndexHigh) << 32) | u64::from(information.nFileIndexLow),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_child_pipe_admits_only_this_user() {
        use windows_sys::Win32::Security::Authorization::{GetSecurityInfo, SE_KERNEL_OBJECT};
        use windows_sys::Win32::Security::DACL_SECURITY_INFORMATION;
        let (ours, _theirs) = pipe(Flow::FromChild).unwrap();
        let mut descriptor: PSECURITY_DESCRIPTOR = std::ptr::null_mut();
        // SAFETY: a valid pipe handle; the call allocates the descriptor, freed below.
        unsafe {
            assert_eq!(
                GetSecurityInfo(
                    ours.as_raw_handle() as HANDLE,
                    SE_KERNEL_OBJECT,
                    DACL_SECURITY_INFORMATION,
                    std::ptr::null_mut(),
                    std::ptr::null_mut(),
                    std::ptr::null_mut(),
                    std::ptr::null_mut(),
                    &mut descriptor,
                ),
                0
            );
        }
        let sddl = dacl_text(descriptor);
        // SAFETY: the descriptor GetSecurityInfo allocated.
        unsafe { LocalFree(descriptor) };
        // Protected (no inherited entries), one entry: full access for this user, nobody else. Rendered the same way,
        // as SDDL names some users by an alias (`LA` for the built-in Administrator a CI runner may run as).
        let expected = wide(format!("D:P(A;;FA;;;{})", user_sid().unwrap())).unwrap();
        let mut made: PSECURITY_DESCRIPTOR = std::ptr::null_mut();
        // SAFETY: a NUL-terminated wide SDDL string; the descriptor is freed when `UserOnly` drops.
        let made = unsafe {
            assert_ne!(
                ConvertStringSecurityDescriptorToSecurityDescriptorW(
                    expected.as_ptr(),
                    SDDL_REVISION_1,
                    &mut made,
                    std::ptr::null_mut(),
                ),
                FALSE
            );
            UserOnly(made)
        };
        assert_eq!(sddl, dacl_text(made.0));
    }

    /// A descriptor's access list as SDDL.
    fn dacl_text(descriptor: PSECURITY_DESCRIPTOR) -> String {
        use windows_sys::Win32::Security::Authorization::ConvertSecurityDescriptorToStringSecurityDescriptorW;
        use windows_sys::Win32::Security::DACL_SECURITY_INFORMATION;
        let mut text: *mut u16 = std::ptr::null_mut();
        // SAFETY: a valid descriptor; the call allocates the string, freed once read.
        unsafe {
            assert_ne!(
                ConvertSecurityDescriptorToStringSecurityDescriptorW(
                    descriptor,
                    SDDL_REVISION_1,
                    DACL_SECURITY_INFORMATION,
                    &mut text,
                    std::ptr::null_mut(),
                ),
                FALSE
            );
            let length = (0..).take_while(|&index| *text.add(index) != 0).count();
            let sddl = String::from_utf16_lossy(std::slice::from_raw_parts(text, length));
            LocalFree(text.cast());
            sddl
        }
    }

    use std::io::Read;
    use std::sync::mpsc;
    use std::time::Duration;
    use windows_sys::Win32::System::JobObjects::{
        JOB_OBJECT_LIMIT_BREAKAWAY_OK, JOB_OBJECT_LIMIT_SILENT_BREAKAWAY_OK,
        QueryInformationJobObject,
    };
    use windows_sys::Win32::System::Pipes::CreatePipe;

    /// Start a command that runs for half a minute, with its group.
    fn long_running() -> (Child, Group) {
        let tmpdir = tmpdir();
        let launch = Launch {
            cwd: &tmpdir,
            env: &Map::new(),
            inherit_env: true,
        };
        let args = ["/c".to_string(), "ping -n 30 127.0.0.1 >nul".to_string()];
        spawn("cmd.exe", &args, &launch, Input::Null).unwrap()
    }

    #[test]
    fn a_command_inherits_only_its_own_standard_handles() {
        // An inheritable handle of the daemon, as its own connection to the client is: the write end of a pipe.
        let (mut read, write) = {
            let inheritable = SECURITY_ATTRIBUTES {
                nLength: std::mem::size_of::<SECURITY_ATTRIBUTES>() as u32,
                lpSecurityDescriptor: std::ptr::null_mut(),
                bInheritHandle: TRUE,
            };
            let (mut read, mut write) = (std::ptr::null_mut(), std::ptr::null_mut());
            // SAFETY: valid out pointers and security attributes; the handles are owned from here.
            unsafe {
                assert_ne!(CreatePipe(&mut read, &mut write, &inheritable, 0), FALSE);
                (
                    File::from_raw_handle(read as _),
                    OwnedHandle::from_raw_handle(write as _),
                )
            }
        };
        let (mut child, group) = long_running();
        drop(write);
        // The pipe ends at once, unless the running command holds a copy of its write end.
        let (sender, ended) = mpsc::channel();
        std::thread::spawn(move || {
            let _ = sender.send(read.read(&mut [0u8; 1]).map_err(|error| error.kind()));
        });
        let read = ended.recv_timeout(Duration::from_secs(5));
        group.end();
        child.wait().unwrap();
        assert!(
            matches!(read, Ok(Ok(0) | Err(io::ErrorKind::BrokenPipe))),
            "{read:?}"
        );
    }

    #[test]
    fn a_commands_job_lets_no_child_break_away() {
        // Checked on the job's flags: Git Bash, the reason for them (`JOB_LIMITS`), need not be where tests run.
        let (mut child, group) = long_running();
        // SAFETY: an all-zero information struct is valid.
        let mut information: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = unsafe { std::mem::zeroed() };
        // SAFETY: the command's job handle and a correctly sized information struct for the call to fill.
        let queried = unsafe {
            QueryInformationJobObject(
                group.job.as_ref().unwrap().as_raw_handle() as HANDLE,
                JobObjectExtendedLimitInformation,
                (&mut information as *mut JOBOBJECT_EXTENDED_LIMIT_INFORMATION).cast(),
                std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
                std::ptr::null_mut(),
            )
        };
        group.end();
        child.wait().unwrap();
        assert_ne!(queried, FALSE);
        let flags = information.BasicLimitInformation.LimitFlags;
        // With it, Git Bash would start every child out of the job.
        assert_eq!(flags & JOB_OBJECT_LIMIT_BREAKAWAY_OK, 0);
        // With it, every child would leave the job.
        assert_eq!(flags & JOB_OBJECT_LIMIT_SILENT_BREAKAWAY_OK, 0);
    }

    #[test]
    fn keeps_the_children_of_listed_packaged_apps_in_their_package() {
        for program in [
            "C:\\Users\\me\\AppData\\Local\\Microsoft\\WindowsApps\\pwsh.exe",
            "C:/Users/me/AppData/Local/Microsoft/WindowsApps/PWSH.EXE",
            "C:\\Users\\me\\AppData\\Local\\Microsoft\\WindowsApps\\Microsoft.PowerShellPreview_8wekyb3d8bbwe\\pwsh-preview.exe",
            "C:\\Program Files\\WindowsApps\\Microsoft.PowerShell_7.7.0.0_x64__8wekyb3d8bbwe\\pwsh.exe",
            "C:\\Users\\me\\AppData\\Local\\Microsoft\\WindowsApps\\winget.exe",
        ] {
            assert!(keeps_children_in_package(program), "{program}");
        }
        for program in [
            "C:\\Program Files\\PowerShell\\7\\pwsh.exe",
            "C:\\Users\\me\\AppData\\Local\\Microsoft\\WindowsApps\\python.exe",
            "C:\\Users\\me\\AppData\\Local\\Microsoft\\WindowsApps\\wt.exe",
            "C:\\tools\\winget.exe",
        ] {
            assert!(!keeps_children_in_package(program), "{program}");
        }
    }

    // #12704: the Cygwin runtime of Windows bash cuts quoted arguments after about 8 KB.
    #[test]
    fn passes_commands_to_windows_bash_in_an_environment_variable() {
        let transport = |path: &str| bash_config(path).transport;
        for path in [
            "C:\\Program Files\\Git\\bin\\bash.exe",
            "C:/msys64/usr/bin/BASH.EXE",
            "D:\\cygwin64\\bin\\bash",
        ] {
            assert!(matches!(transport(path), CommandTransport::Env), "{path}");
        }
        for path in [
            "C:\\Users\\me\\AppData\\Local\\Microsoft\\WindowsApps\\bash.exe",
            "C:\\Users\\me\\AppData\\Local\\Microsoft\\WindowsApps\\CanonicalGroupLimited.Ubuntu_79rhkp1fndgsc\\bash.exe",
            "C:\\Program Files\\Git\\usr\\bin\\dash.exe",
        ] {
            assert!(matches!(transport(path), CommandTransport::Argv), "{path}");
        }
        assert!(matches!(
            transport("C:\\Windows\\System32\\bash.exe"),
            CommandTransport::Stdin
        ));
        assert_eq!(
            bash_config("C:\\Program Files\\Git\\bin\\bash.exe").args,
            [
                "-c",
                ": \"${PI_BASH_COMMAND?pi: the command was not passed in PI_BASH_COMMAND}\"; eval -- \"unset PI_BASH_COMMAND; $PI_BASH_COMMAND\""
            ]
        );
    }

    #[test]
    fn quotes_arguments_like_libuv() {
        assert_eq!(quote_argument(""), "\"\"");
        assert_eq!(quote_argument("plain"), "plain");
        assert_eq!(quote_argument("a b"), "\"a b\"");
        assert_eq!(quote_argument("*.txt"), "*.txt");
        assert_eq!(quote_argument("say \"hi\""), "\"say \\\"hi\\\"\"");
        assert_eq!(
            quote_argument("C:\\dir with space\\"),
            "\"C:\\dir with space\\\\\""
        );
        assert_eq!(quote_argument("a\\\\b c"), "\"a\\\\b c\"");
    }

    #[test]
    fn escapes_a_batch_files_arguments_like_cross_spawn() {
        assert_eq!(cmd_argument("-y", 1), "^\"-y^\"");
        assert_eq!(cmd_argument("a b&c", 1), "^\"a^ b^&c^\"");
        assert_eq!(cmd_argument("%PATH%", 1), "^\"^%PATH^%^\"");
        assert_eq!(cmd_argument("say \"hi\"", 1), "^\"say^ \\^\"hi\\^\"^\"");
        assert_eq!(cmd_argument("C:\\dir\\", 1), "^\"C:\\dir\\\\^\"");
        assert_eq!(cmd_argument("a&b", 2), "^^^\"a^^^&b^^^\"");
    }

    #[test]
    fn runs_a_batch_file_through_cmd_and_a_program_directly() {
        let dir = std::env::temp_dir().join(format!("pi-env-batch-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("node_modules\\.bin")).unwrap();
        std::fs::write(dir.join("tool.cmd"), "@echo off\r\n").unwrap();
        std::fs::write(dir.join("node_modules\\.bin\\shim.cmd"), "@echo off\r\n").unwrap();
        let cwd = dir.to_string_lossy().into_owned();
        let env = Map::from_iter([("ComSpec".into(), Value::from("C:\\cmd.exe"))]);
        let argv = |words: &[&str]| {
            words
                .iter()
                .map(|word| word.to_string())
                .collect::<Vec<_>>()
        };
        let tool = process_command(&argv(&["tool", "a b"]), &cwd, &env).unwrap();
        assert_eq!(tool.program, "C:\\cmd.exe");
        assert_eq!(
            tool.line,
            format!("\"C:\\cmd.exe\" /d /s /c \"\"{cwd}\\tool.cmd\" ^\"a^ b^\"\"")
        );
        let shim = process_command(&argv(&["node_modules\\.bin\\shim", "&"]), &cwd, &env).unwrap();
        assert!(
            shim.line.ends_with("shim.cmd\" ^^^\"^^^&^^^\"\""),
            "{}",
            shim.line
        );
        let cmd = process_command(&argv(&["cmd", "/c", "a b"]), &cwd, &Map::new()).unwrap();
        assert!(
            cmd.program.to_lowercase().ends_with("\\cmd.exe"),
            "{}",
            cmd.program
        );
        assert_eq!(cmd.line, format!("\"{}\" /c \"a b\"", cmd.program));
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
