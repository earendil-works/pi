//! Windows, following libuv (`src/win/error.c`, `src/win/process.c`, `src/win/fs.c`) and Node's `child_process`.

use super::{
    CommandTransport, OpenMode, SHELL_COMMAND_ENV_VAR, ShellConfig, path_exists, synthetic,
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
use std::os::windows::io::{AsHandle, AsRawHandle, FromRawHandle, OwnedHandle};
use std::os::windows::process::{ChildExt, CommandExt};
use std::path::Path;
use std::process::{Child, Command, ExitStatus, Stdio};
use std::sync::OnceLock;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::UNIX_EPOCH;
use windows_sys::Win32::Foundation::{
    CloseHandle, ERROR_IO_PENDING, FALSE, FILETIME, HANDLE, INVALID_HANDLE_VALUE, TRUE,
    WAIT_OBJECT_0, WAIT_TIMEOUT,
};
use windows_sys::Win32::Storage::FileSystem::{
    BY_HANDLE_FILE_INFORMATION, CREATE_ALWAYS, CreateFileW, FILE_APPEND_DATA,
    FILE_ATTRIBUTE_NORMAL, FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT,
    FILE_GENERIC_READ, FILE_GENERIC_WRITE, FILE_SHARE_DELETE, FILE_SHARE_READ, FILE_SHARE_WRITE,
    FILE_WRITE_DATA, GetFileInformationByHandle, MOVEFILE_REPLACE_EXISTING, MoveFileExW,
    OPEN_ALWAYS, OPEN_EXISTING, ReadFile, WriteFile,
};
use windows_sys::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW, TH32CS_SNAPPROCESS,
};
use windows_sys::Win32::System::IO::{CancelIoEx, GetOverlappedResult, OVERLAPPED};
use windows_sys::Win32::System::JobObjects::{
    AssignProcessToJobObject, CreateJobObjectW, JOB_OBJECT_LIMIT_BREAKAWAY_OK,
    JOB_OBJECT_LIMIT_DIE_ON_UNHANDLED_EXCEPTION, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    JOB_OBJECT_LIMIT_SILENT_BREAKAWAY_OK, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
    JobObjectExtendedLimitInformation, SetInformationJobObject, TerminateJobObject,
};
use windows_sys::Win32::System::Threading::{
    CREATE_NO_WINDOW, CREATE_SUSPENDED, CreateEventW, GetProcessId, GetProcessTimes, OpenProcess,
    PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_TERMINATE, ResumeThread, TerminateProcess,
    WaitForSingleObject,
};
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
fn wide(text: &str) -> io::Result<Vec<u16>> {
    if text.contains('\0') {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "path contains a NUL byte",
        ));
    }
    Ok(OsStr::new(text)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect())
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

/// The writing end, as `Pipe`.
pub trait WritePipe: AsRawHandle {}
impl<T: AsRawHandle> WritePipe for T {}

/// How long one wait for an overlapped operation lasts before `stop` is looked at again.
const STOP_POLL_MS: u32 = 100;

/// Overlapped operations on one pipe handle, each completed or cancelled by the thread that started it, so nothing is
/// left pending on a buffer that goes away.
struct Overlapped {
    handle: HANDLE,
    event: OwnedHandle,
}

impl Overlapped {
    fn new(pipe: &impl AsRawHandle) -> io::Result<Overlapped> {
        // SAFETY: a manual-reset, unnamed event; ReadFile and WriteFile reset it when they start.
        let event = unsafe { CreateEventW(std::ptr::null(), TRUE, FALSE, std::ptr::null()) };
        if event.is_null() {
            return Err(io::Error::last_os_error());
        }
        Ok(Overlapped {
            handle: pipe.as_raw_handle() as HANDLE,
            // SAFETY: the event created above, owned from here on.
            event: unsafe { OwnedHandle::from_raw_handle(event as _) },
        })
    }

    /// Run one operation `start` begins with the `OVERLAPPED` it is given; the bytes it transferred, or `None` once
    /// `stop` was set while it waited, after cancelling it.
    fn run(
        &self,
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
                return self.result(&overlapped, FALSE).map(Some);
            }
            if waited == WAIT_TIMEOUT && !stop.load(Ordering::SeqCst) {
                continue;
            }
            let failure = (waited != WAIT_TIMEOUT).then(io::Error::last_os_error);
            // SAFETY: cancels only this operation, then waits for it to finish before `overlapped` and the caller's
            // buffer go away.
            unsafe { CancelIoEx(self.handle, &overlapped) };
            let _ = self.result(&overlapped, TRUE);
            return failure.map_or(Ok(None), Err);
        }
    }

    fn result(&self, overlapped: &OVERLAPPED, wait: BOOL) -> io::Result<u32> {
        let mut transferred = 0u32;
        // SAFETY: the OVERLAPPED of an operation started on this handle.
        if unsafe { GetOverlappedResult(self.handle, overlapped, &mut transferred, wait) } == FALSE
        {
            return Err(io::Error::last_os_error());
        }
        Ok(transferred)
    }
}

/// Read `pipe` until it ends, `on_data` returns false, or `stop` is set (looked at every 100 ms, also while no output
/// arrives); the pipe closes when this returns.
pub fn read_pipe(pipe: impl Pipe, stop: &AtomicBool, mut on_data: impl FnMut(&[u8]) -> bool) {
    let Ok(io) = Overlapped::new(&pipe) else {
        return;
    };
    let mut buffer = vec![0u8; 64 * 1024];
    while !stop.load(Ordering::SeqCst) {
        let read = io.run(stop, |overlapped| {
            // SAFETY: the buffer outlives the operation, which `run` completes or cancels before returning.
            unsafe {
                ReadFile(
                    io.handle,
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

/// Write all of `bytes`, waiting while the program does not read; false once the pipe is closed or `stop` is set
/// (looked at every 100 ms, also while the write waits).
pub fn write_pipe(pipe: &mut impl WritePipe, mut bytes: &[u8], stop: &AtomicBool) -> bool {
    let Ok(io) = Overlapped::new(pipe) else {
        return false;
    };
    while !bytes.is_empty() {
        if stop.load(Ordering::SeqCst) {
            return false;
        }
        let length = bytes.len().min(u32::MAX as usize) as u32;
        let written = io.run(stop, |overlapped| {
            // SAFETY: `bytes` outlives the operation, which `run` completes or cancels before returning.
            unsafe {
                WriteFile(
                    io.handle,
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

/// libuv's `search_path` for an argv command: a name with a directory is tried as given, otherwise the working
/// directory and then each `PATH` entry; a name without an extension also tries `.com` and `.exe`. Node refuses
/// batch files without a shell.
pub fn resolve_program(
    program: &str,
    cwd: &str,
    env: &Map<String, Value>,
) -> Result<String, Failure> {
    let not_found = || Failure::new("spawn_error", format!("spawn {program} ENOENT"));
    let has_extension = Path::new(program).extension().is_some();
    let candidates = |base: &Path| -> Vec<std::path::PathBuf> {
        let mut names = Vec::new();
        if has_extension {
            names.push(base.to_path_buf());
        }
        for extension in ["com", "exe"] {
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
        let path_variable = env
            .iter()
            .find(|(key, _)| key.eq_ignore_ascii_case("PATH"))
            .and_then(|(_, value)| value.as_str().map(str::to_string))
            .or_else(|| std::env::var("PATH").ok())
            .unwrap_or_default();
        std::iter::once(std::path::PathBuf::from(cwd))
            .chain(std::env::split_paths(&path_variable))
            .flat_map(|directory| candidates(&directory.join(program)))
            .find(|path| path.is_file())
    };
    let found = found.ok_or_else(not_found)?;
    let lower = found.to_string_lossy().to_lowercase();
    if lower.ends_with(".bat") || lower.ends_with(".cmd") {
        return Err(Failure::new(
            "spawn_error",
            format!("spawn {program} EINVAL"),
        ));
    }
    Ok(found.to_string_lossy().into_owned())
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

/// Arguments quoted as libuv quotes them, Node's environment, and a hidden console.
pub fn configure(
    command: &mut Command,
    args: &[String],
    env: &Map<String, Value>,
    inherit_env: bool,
) {
    for argument in args {
        command.raw_arg(quote_argument(argument));
    }
    command.env_clear();
    for (key, value) in child_environment(env, inherit_env) {
        command.env(key, value);
    }
    command.creation_flags(CREATE_NO_WINDOW);
}

/// Start a command `configure` prepared, with its group (`Group`). The program starts suspended and runs once it is in
/// its job: a child it started before the assignment would stay outside the job.
pub fn start(command: &mut Command) -> io::Result<(Child, Group)> {
    command.creation_flags(CREATE_NO_WINDOW | CREATE_SUSPENDED);
    let child = command.spawn()?;
    let fail = |mut child: Child, error: io::Error| {
        let _ = child.kill();
        let _ = child.wait();
        Err(error)
    };
    let group = match group(&child) {
        Ok(group) => group,
        Err(error) => return fail(child, error),
    };
    // SAFETY: the handle of the child's main thread, open while `child` lives.
    if unsafe { ResumeThread(child.main_thread_handle().as_raw_handle() as HANDLE) } == u32::MAX {
        return fail(child, io::Error::last_os_error());
    }
    Ok((child, group))
}

/// libuv puts every child it starts into one job that ends its processes when the daemon exits.
fn job() -> Option<isize> {
    static JOB: OnceLock<Option<isize>> = OnceLock::new();
    *JOB.get_or_init(|| {
        // SAFETY: a plain Win32 call.
        let job = unsafe { CreateJobObjectW(std::ptr::null(), std::ptr::null()) };
        if job.is_null() {
            return None;
        }
        set_limits(
            job,
            JOB_OBJECT_LIMIT_BREAKAWAY_OK
                | JOB_OBJECT_LIMIT_SILENT_BREAKAWAY_OK
                | JOB_OBJECT_LIMIT_DIE_ON_UNHANDLED_EXCEPTION
                | JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
        );
        Some(job as isize)
    })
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

/// Put a child into the daemon's job, as libuv does; one that cannot join stays outside it.
fn join_daemon_job(child: &Child) {
    if let Some(job) = job() {
        // SAFETY: both handles are valid for the duration of the call.
        unsafe {
            AssignProcessToJobObject(job as _, child.as_raw_handle() as _);
        }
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
    /// `None` where no job could be set up (a parent job that forbids it, say): the program is then in the daemon's job,
    /// and ending the group reaches only what the walk from the program finds.
    job: Option<OwnedHandle>,
}

/// The group of a program just started; `start` makes it before the program runs. The program goes into a job of its
/// own, or the daemon's if that fails.
///
/// Not in both: a job inside the daemon's would keep what the command leaves in the background after it settled
/// (`server &`) in the daemon's job, which ends it with the daemon. Its own job ends it with the daemon while it runs.
pub fn group(child: &Child) -> io::Result<Group> {
    // Before the job: a job dropped on a later failure would kill the program.
    let program = child.as_handle().try_clone_to_owned()?;
    let job = own_job(child).ok();
    if job.is_none() {
        join_daemon_job(child);
    }
    Ok(Group { program, job })
}

/// A job object for `child` alone, which ends what is in it once its handle closes.
fn own_job(child: &Child) -> io::Result<OwnedHandle> {
    // SAFETY: a plain Win32 call; the job handle is owned from here.
    let job = unsafe {
        let job = CreateJobObjectW(std::ptr::null(), std::ptr::null());
        if job.is_null() {
            return Err(io::Error::last_os_error());
        }
        OwnedHandle::from_raw_handle(job as _)
    };
    // No breakaway: a child started after the assignment stays in this job. A crash ends the process instead of
    // waiting for an error report nobody sees, as in the daemon's job.
    let limits = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_DIE_ON_UNHANDLED_EXCEPTION;
    if !set_limits(job.as_raw_handle() as _, limits)
        // SAFETY: both handles are valid for the duration of the call.
        || unsafe { AssignProcessToJobObject(job.as_raw_handle() as _, child.as_raw_handle() as _) }
            == FALSE
    {
        return Err(io::Error::last_os_error());
    }
    Ok(job)
}

impl Group {
    /// Kill the program's descendants, the program too if it still runs, and what is left in its job. The walk from the
    /// program reaches descendants outside the job, which a packaged (MSIX) program's children are (they leave every
    /// job, as those of the Store's `pwsh.exe` do); it misses those whose parent already exited, which only a job holds.
    pub fn end(&self) {
        // Before the job ends: the walk opens each process on its way, which fails for one the job killed.
        kill_descendants(&self.program);
        // SAFETY: handles valid while `self` lives.
        unsafe {
            match &self.job {
                Some(job) => TerminateJobObject(job.as_raw_handle() as _, 1),
                None => TerminateProcess(self.program.as_raw_handle() as HANDLE, 1),
            };
        }
    }

    /// Let go of the group, leaving what is left in its job running, also once the daemon ends.
    pub fn release(self) {
        if let Some(job) = &self.job {
            // Without `KILL_ON_JOB_CLOSE`, closing the handle kills nothing.
            set_limits(
                job.as_raw_handle() as _,
                JOB_OBJECT_LIMIT_DIE_ON_UNHANDLED_EXCEPTION,
            );
        }
    }
}

/// Wait until `child` has exited; its open handle keeps its pid from naming another process.
pub fn wait_for_exit(child: &mut Child) -> io::Result<()> {
    child.wait().map(drop)
}

/// Kill the descendants of `root`, walking by parent pid through one snapshot of the processes, as `taskkill /T` does.
/// A process created before the one its parent pid names is skipped: that pid named another process, which exited.
fn kill_descendants(root: &OwnedHandle) {
    let Some(root_time) = creation_time(root) else {
        return;
    };
    // SAFETY: a valid process handle.
    let root_pid = unsafe { GetProcessId(root.as_raw_handle() as HANDLE) };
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
            let Some(time) = creation_time(&handle).filter(|time| *time >= parent_time) else {
                continue;
            };
            // SAFETY: a valid process handle opened for termination.
            unsafe { TerminateProcess(handle.as_raw_handle() as HANDLE, 1) };
            parents.push((pid, time));
            killed.push((pid, handle));
        }
    }
}

/// When `process` was created, in 100 ns ticks.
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
    use windows_sys::Win32::System::JobObjects::IsProcessInJob;

    #[test]
    fn a_command_in_a_job_of_its_own_stays_out_of_the_daemons() {
        // In the daemon's job, what a command leaves in the background after it settled would end with the daemon.
        let mut command = Command::new("cmd.exe");
        command
            .args(["/c", "ping -n 30 127.0.0.1 >nul"])
            .stdin(Stdio::null())
            .stdout(Stdio::null());
        let (mut child, group) = start(&mut command).unwrap();
        let mut inside = TRUE;
        // SAFETY: a valid process handle and the daemon's job handle.
        unsafe {
            IsProcessInJob(
                child.as_raw_handle() as HANDLE,
                job().unwrap() as HANDLE,
                &mut inside,
            )
        };
        group.end();
        child.wait().unwrap();
        assert_eq!(inside, FALSE);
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
}
