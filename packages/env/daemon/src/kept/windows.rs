//! Kept terminals on Windows: the holder listens on a named pipe, `\\.\pipe\pi-env-<user>-<scope folder>-<id>`, whose
//! access list admits only the user, and both ends check that the other is a process of the user. The pipe is opened
//! for overlapped I/O, so one thread can read while another writes (a handle without it serializes them) and a
//! shutdown or timeout can cancel a blocked read.
//!
//! The scope folder holds only the metadata. It is in the user's temporary folder, inside the user's profile, which
//! only the user (and administrators) may enter: its own access list is not checked, unlike the Unix folder's mode.

use super::place;
use crate::errors::Failure;
use crate::sys::wide;
use std::fs;
use std::io::{self, Read, Write};
use std::os::windows::fs::MetadataExt;
use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
use std::path::Path;
use std::sync::{Arc, OnceLock};
use std::time::Duration;
use windows_sys::Win32::Foundation::{
    CloseHandle, ERROR_ACCESS_DENIED, ERROR_BROKEN_PIPE, ERROR_IO_PENDING, ERROR_OPERATION_ABORTED,
    ERROR_PIPE_BUSY, ERROR_PIPE_CONNECTED, ERROR_PIPE_NOT_CONNECTED, FALSE, GENERIC_READ,
    GENERIC_WRITE, HANDLE, INVALID_HANDLE_VALUE, LocalFree, TRUE, WAIT_OBJECT_0, WAIT_TIMEOUT,
};
use windows_sys::Win32::Security::Authorization::{
    ConvertSidToStringSidW, ConvertStringSecurityDescriptorToSecurityDescriptorW, SDDL_REVISION_1,
};
use windows_sys::Win32::Security::{
    GetTokenInformation, PSECURITY_DESCRIPTOR, SECURITY_ATTRIBUTES, TOKEN_QUERY, TOKEN_USER,
    TokenUser,
};
use windows_sys::Win32::Storage::FileSystem::{
    CreateFileW, FILE_ATTRIBUTE_REPARSE_POINT, FILE_FLAG_FIRST_PIPE_INSTANCE, FILE_FLAG_OVERLAPPED,
    FlushFileBuffers, OPEN_EXISTING, PIPE_ACCESS_DUPLEX, ReadFile, SECURITY_IDENTIFICATION,
    SECURITY_SQOS_PRESENT, WriteFile,
};
use windows_sys::Win32::System::Console::{
    GetStdHandle, STD_ERROR_HANDLE, STD_INPUT_HANDLE, STD_OUTPUT_HANDLE, SetStdHandle,
};
use windows_sys::Win32::System::IO::{CancelIoEx, GetOverlappedResult, OVERLAPPED};
use windows_sys::Win32::System::Pipes::{
    ConnectNamedPipe, CreateNamedPipeW, DisconnectNamedPipe, GetNamedPipeClientProcessId,
    GetNamedPipeServerProcessId, PIPE_READMODE_BYTE, PIPE_REJECT_REMOTE_CLIENTS, PIPE_TYPE_BYTE,
    PIPE_UNLIMITED_INSTANCES, PIPE_WAIT, WaitNamedPipeW,
};
use windows_sys::Win32::System::Threading::{
    CreateEventW, GetCurrentProcess, INFINITE, OpenProcess, OpenProcessToken,
    PROCESS_QUERY_LIMITED_INFORMATION, SetEvent, WaitForMultipleObjects, WaitForSingleObject,
};

/// A connection between the daemon (the pipe's client) and a holder (its server), as one thread uses it: each handle
/// has an event of its own for its overlapped operations.
pub struct Stream {
    connection: Arc<Connection>,
    done: OwnedHandle,
    read_timeout: Option<Duration>,
}

/// What the handles to one connection share.
struct Connection {
    pipe: OwnedHandle,
    /// Set by `shutdown`: every wait on the connection ends, and reads then report the end.
    shut: OwnedHandle,
}

impl Stream {
    fn new(pipe: OwnedHandle) -> io::Result<Stream> {
        Stream::of(Arc::new(Connection {
            pipe,
            shut: event()?,
        }))
    }

    fn of(connection: Arc<Connection>) -> io::Result<Stream> {
        Ok(Stream {
            connection,
            done: event()?,
            read_timeout: None,
        })
    }

    /// Another handle to the same connection, for a thread of its own.
    pub fn try_clone(&self) -> io::Result<Stream> {
        Stream::of(self.connection.clone())
    }

    /// End the connection here: reads and writes in other threads end. The other side sees the end once every handle
    /// to the connection is dropped.
    pub fn shutdown(&self) {
        // SAFETY: an event this connection owns.
        unsafe { SetEvent(self.connection.shut.as_raw_handle() as HANDLE) };
    }

    /// The holder's end of what it sends, after everything sent before: the daemon reads the end. A pipe cannot be
    /// closed one way, so it waits until the daemon has read everything, then disconnects it.
    pub fn finish_writing(&self) {
        let pipe = self.raw();
        // SAFETY: a valid pipe handle; both calls only wait and disconnect.
        unsafe {
            FlushFileBuffers(pipe);
            DisconnectNamedPipe(pipe);
        }
    }

    /// Reads fail with `TimedOut` after `timeout` without data.
    pub fn set_read_timeout(&mut self, timeout: Option<Duration>) -> io::Result<()> {
        self.read_timeout = timeout;
        Ok(())
    }

    fn raw(&self) -> HANDLE {
        self.connection.pipe.as_raw_handle() as HANDLE
    }

    /// Run one overlapped operation `start` begins, until it completes, `timeout` passes or the connection is shut
    /// down: the bytes it transferred. An operation cancelled after it completed still counts.
    fn transfer(
        &self,
        timeout: Option<Duration>,
        start: impl FnOnce(HANDLE, *mut OVERLAPPED) -> i32,
    ) -> io::Result<u32> {
        let shut = self.connection.shut.as_raw_handle() as HANDLE;
        // SAFETY: an event this connection owns.
        if unsafe { WaitForSingleObject(shut, 0) } == WAIT_OBJECT_0 {
            return Err(io::ErrorKind::ConnectionAborted.into());
        }
        // SAFETY: a zeroed OVERLAPPED is valid; only its event is set (ReadFile and WriteFile reset it).
        let mut overlapped: OVERLAPPED = unsafe { std::mem::zeroed() };
        overlapped.hEvent = self.done.as_raw_handle() as HANDLE;
        let pipe = self.raw();
        if start(pipe, &mut overlapped) == FALSE {
            let error = io::Error::last_os_error();
            if error.raw_os_error() != Some(ERROR_IO_PENDING as i32) {
                return Err(error);
            }
        }
        let waits = [overlapped.hEvent, shut];
        let limit = timeout.map_or(INFINITE, |timeout| {
            timeout.as_millis().min(u128::from(INFINITE - 1)) as u32
        });
        // SAFETY: two valid event handles.
        let waited = unsafe { WaitForMultipleObjects(2, waits.as_ptr(), FALSE, limit) };
        let mut transferred = 0u32;
        if waited == WAIT_OBJECT_0 {
            // SAFETY: the OVERLAPPED of an operation started on this pipe, which completed.
            if unsafe { GetOverlappedResult(pipe, &overlapped, &mut transferred, FALSE) } == FALSE {
                return Err(io::Error::last_os_error());
            }
            return Ok(transferred);
        }
        // SAFETY: cancels only this operation, then waits for it to finish before `overlapped` and the buffer go away.
        let completed = unsafe {
            CancelIoEx(pipe, &overlapped);
            GetOverlappedResult(pipe, &overlapped, &mut transferred, TRUE) != FALSE
        };
        if completed && transferred > 0 {
            return Ok(transferred);
        }
        Err(if waited == WAIT_TIMEOUT {
            io::ErrorKind::TimedOut.into()
        } else {
            io::ErrorKind::ConnectionAborted.into()
        })
    }
}

impl Read for Stream {
    fn read(&mut self, buffer: &mut [u8]) -> io::Result<usize> {
        let timeout = self.read_timeout;
        let length = buffer.len().min(u32::MAX as usize) as u32;
        let read = self.transfer(timeout, |pipe, overlapped| {
            // SAFETY: the buffer outlives the operation, which `transfer` completes or cancels before returning.
            unsafe {
                ReadFile(
                    pipe,
                    buffer.as_mut_ptr(),
                    length,
                    std::ptr::null_mut(),
                    overlapped,
                )
            }
        });
        match read {
            Ok(read) => Ok(read as usize),
            // The other side closed or disconnected, or this one shut down: the end, as a socket reports it.
            Err(error)
                if error.kind() == io::ErrorKind::ConnectionAborted
                    || matches!(
                        error.raw_os_error(),
                        Some(code) if code == ERROR_BROKEN_PIPE as i32 || code == ERROR_PIPE_NOT_CONNECTED as i32
                    ) =>
            {
                Ok(0)
            }
            Err(error) => Err(error),
        }
    }
}

impl Write for Stream {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        let length = bytes.len().min(u32::MAX as usize) as u32;
        let written = self.transfer(None, |pipe, overlapped| {
            // SAFETY: `bytes` outlives the operation, which `transfer` completes or cancels before returning.
            unsafe {
                WriteFile(
                    pipe,
                    bytes.as_ptr(),
                    length,
                    std::ptr::null_mut(),
                    overlapped,
                )
            }
        })?;
        Ok(written as usize)
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

/// How long a client waits for a free instance of a pipe whose instances are all connected.
const BUSY_WAIT_MS: u32 = 5000;

/// Connect to the holder of `id`; `PermissionDenied` when the pipe's server is not a process of the user.
pub fn connect(folder: &Path, id: &str) -> io::Result<Stream> {
    let name = wide(&pipe_name(folder, id))?;
    let pipe = loop {
        // SAFETY: a NUL-terminated wide name; no security attributes, so the handle is not inherited. Identification
        // only: the holder may not act as this process.
        let pipe = unsafe {
            CreateFileW(
                name.as_ptr(),
                GENERIC_READ | GENERIC_WRITE,
                0,
                std::ptr::null(),
                OPEN_EXISTING,
                FILE_FLAG_OVERLAPPED | SECURITY_SQOS_PRESENT | SECURITY_IDENTIFICATION,
                std::ptr::null_mut(),
            )
        };
        if pipe != INVALID_HANDLE_VALUE {
            // SAFETY: a handle the call created, owned from here.
            break unsafe { OwnedHandle::from_raw_handle(pipe as _) };
        }
        let error = io::Error::last_os_error();
        if error.raw_os_error() != Some(ERROR_PIPE_BUSY as i32) {
            return Err(error);
        }
        // Every instance is connected: the holder creates the next one at once.
        // SAFETY: a NUL-terminated wide name.
        if unsafe { WaitNamedPipeW(name.as_ptr(), BUSY_WAIT_MS) } == FALSE {
            return Err(io::Error::last_os_error());
        }
    };
    let mut server = 0u32;
    // SAFETY: a connected pipe handle; the call writes the server's process id.
    let known = unsafe { GetNamedPipeServerProcessId(pipe.as_raw_handle() as HANDLE, &mut server) };
    if known == FALSE || !same_user(server) {
        return Err(io::ErrorKind::PermissionDenied.into());
    }
    Stream::new(pipe)
}

/// Whether a failed connection means the holder is gone: no instance of its pipe exists. A holder keeps one instance
/// listening from its start until it exits.
pub fn is_gone(error: &io::Error) -> bool {
    error.kind() == io::ErrorKind::NotFound
}

/// The holder's pipe: one instance waiting for the next connection.
pub struct Listener {
    name: Vec<u16>,
    access: Access,
    waiting: Option<OwnedHandle>,
}

impl Listener {
    /// Create the pipe's first instance; `EADDRINUSE` if the pipe exists. Creates the scope folder (and the runtime
    /// folder) for the metadata if missing.
    pub fn bind(folder: &Path, id: &str, scope: &str) -> Result<Listener, Failure> {
        place::claim_folder(folder, scope)?;
        let name = pipe_name(folder, id);
        let failed = |error: io::Error| Failure::io(&error, "listen", &name);
        let access = Access::user_only().map_err(failed)?;
        let wide_name = wide(&name).map_err(failed)?;
        let first = instance(&wide_name, &access, true).map_err(|error| {
            if error.raw_os_error() == Some(ERROR_ACCESS_DENIED as i32) {
                Failure::new("EADDRINUSE", format!("The pipe {name} exists already"))
            } else {
                failed(error)
            }
        })?;
        Ok(Listener {
            name: wide_name,
            access,
            waiting: Some(first),
        })
    }

    /// A connection of one of the user's processes, after at most `timeout`; `None` without one. Another instance is
    /// waiting before it returns, so the pipe never looks gone to a client.
    pub fn accept(&mut self, timeout: Duration) -> Option<Stream> {
        let pipe = match self.waiting.take() {
            Some(pipe) => pipe,
            None => instance(&self.name, &self.access, false).ok()?,
        };
        match connected(&pipe, timeout) {
            Wait::Connected => {}
            Wait::TimedOut => {
                self.waiting = Some(pipe);
                return None;
            }
            // A client that went away before it was accepted: this instance takes no other client until it is
            // disconnected and waits again; a new one listens at once. Made before the old one closes, so the pipe
            // never looks gone.
            Wait::Abandoned => {
                self.waiting = instance(&self.name, &self.access, false).ok();
                return None;
            }
        }
        self.waiting = instance(&self.name, &self.access, false).ok();
        let mut client = 0u32;
        // SAFETY: a connected pipe handle; the call writes the client's process id.
        let known =
            unsafe { GetNamedPipeClientProcessId(pipe.as_raw_handle() as HANDLE, &mut client) };
        // The pipe admits only the user; this holds where its access list did not.
        if known == FALSE || !same_user(client) {
            return None;
        }
        Stream::new(pipe).ok()
    }

    /// Always: the pipe is no file, so nothing removes it while the holder runs.
    pub fn in_place(&self, _folder: &Path, _id: &str) -> bool {
        true
    }
}

/// How waiting for a client ended.
enum Wait {
    Connected,
    /// The wait was cancelled: the instance can wait again as it is.
    TimedOut,
    /// A client connected and went away (`ERROR_NO_DATA`), or the wait failed: the instance is of no further use.
    Abandoned,
}

/// Wait up to `timeout` for a client on `pipe`.
fn connected(pipe: &OwnedHandle, timeout: Duration) -> Wait {
    let Ok(done) = event() else {
        return Wait::Abandoned;
    };
    let raw = pipe.as_raw_handle() as HANDLE;
    // SAFETY: a zeroed OVERLAPPED is valid; only its event is set.
    let mut overlapped: OVERLAPPED = unsafe { std::mem::zeroed() };
    overlapped.hEvent = done.as_raw_handle() as HANDLE;
    // SAFETY: a pipe instance waiting for a client; the OVERLAPPED outlives the operation, which completes or is
    // cancelled below.
    if unsafe { ConnectNamedPipe(raw, &mut overlapped) } != FALSE {
        return Wait::Connected;
    }
    match io::Error::last_os_error().raw_os_error() {
        // A client connected between the instance's creation and the call.
        Some(code) if code == ERROR_PIPE_CONNECTED as i32 => return Wait::Connected,
        Some(code) if code == ERROR_IO_PENDING as i32 => {}
        _ => return Wait::Abandoned,
    }
    let limit = timeout.as_millis().min(u128::from(INFINITE - 1)) as u32;
    let mut transferred = 0u32;
    // SAFETY: the event and the OVERLAPPED of the operation started above.
    unsafe {
        if WaitForSingleObject(overlapped.hEvent, limit) == WAIT_OBJECT_0 {
            return match GetOverlappedResult(raw, &overlapped, &mut transferred, FALSE) {
                FALSE => Wait::Abandoned,
                _ => Wait::Connected,
            };
        }
        CancelIoEx(raw, &overlapped);
        match GetOverlappedResult(raw, &overlapped, &mut transferred, TRUE) {
            // A client connected just before the cancel.
            FALSE
                if io::Error::last_os_error().raw_os_error()
                    == Some(ERROR_OPERATION_ABORTED as i32) =>
            {
                Wait::TimedOut
            }
            FALSE => Wait::Abandoned,
            _ => Wait::Connected,
        }
    }
}

/// Size of a pipe instance's buffers each way.
const PIPE_BUFFER: u32 = 64 * 1024;

/// A new instance of the pipe `name`, for overlapped I/O, only for local clients the access list admits; `first`
/// fails if the pipe exists (`ERROR_ACCESS_DENIED`).
fn instance(name: &[u16], access: &Access, first: bool) -> io::Result<OwnedHandle> {
    let first = if first {
        FILE_FLAG_FIRST_PIPE_INSTANCE
    } else {
        0
    };
    let attributes = SECURITY_ATTRIBUTES {
        nLength: std::mem::size_of::<SECURITY_ATTRIBUTES>() as u32,
        lpSecurityDescriptor: access.0,
        bInheritHandle: FALSE,
    };
    // SAFETY: a NUL-terminated wide name and security attributes that outlive the call; the handle is owned from here.
    unsafe {
        let pipe = CreateNamedPipeW(
            name.as_ptr(),
            PIPE_ACCESS_DUPLEX | FILE_FLAG_OVERLAPPED | first,
            PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_WAIT | PIPE_REJECT_REMOTE_CLIENTS,
            PIPE_UNLIMITED_INSTANCES,
            PIPE_BUFFER,
            PIPE_BUFFER,
            0,
            &attributes,
        );
        if pipe == INVALID_HANDLE_VALUE {
            return Err(io::Error::last_os_error());
        }
        Ok(OwnedHandle::from_raw_handle(pipe as _))
    }
}

/// A security descriptor whose access list grants the user full access and nobody else any: a named pipe's default
/// one lets everybody read.
struct Access(PSECURITY_DESCRIPTOR);

// SAFETY: the descriptor is read-only memory, freed once, by `drop`, on whichever thread owns it.
unsafe impl Send for Access {}

impl Access {
    fn user_only() -> io::Result<Access> {
        let sddl = wide(&format!("D:P(A;;GA;;;{})", user_sid()?))?;
        let mut descriptor: PSECURITY_DESCRIPTOR = std::ptr::null_mut();
        // SAFETY: a NUL-terminated wide SDDL string; the call allocates the descriptor, freed by `drop`.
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
        Ok(Access(descriptor))
    }
}

impl Drop for Access {
    fn drop(&mut self) {
        // SAFETY: memory the conversion allocated with LocalAlloc.
        unsafe { LocalFree(self.0) };
    }
}

/// `\\.\pipe\pi-env-<user>-<scope folder>-<id>`: named pipes share one namespace on the machine.
fn pipe_name(folder: &Path, id: &str) -> String {
    let scope = folder
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_default();
    format!(r"\\.\pipe\pi-env-{}-{scope}-{id}", user_tag())
}

/// Nothing to remove: the pipe goes with the holder.
pub fn remove_address(_folder: &Path, _id: &str) {}

/// Nothing to check: a pipe's name may have up to 256 characters, and these have about 70.
pub fn check_address(_folder: &Path, _id: &str) -> Result<(), Failure> {
    Ok(())
}

/// What names this user in the runtime folder's and the pipes' names: the start of the SHA-256 of the user's SID.
pub fn user_tag() -> String {
    static TAG: OnceLock<String> = OnceLock::new();
    TAG.get_or_init(|| place::hash_prefix(&user_sid().unwrap_or_default()))
        .clone()
}

/// This process's user, as a SID string (`S-1-5-21-…`).
fn user_sid() -> io::Result<String> {
    // SAFETY: the pseudo-handle of this process, valid without closing.
    process_user(unsafe { GetCurrentProcess() })
}

/// Whether the process `pid` runs as this process's user.
fn same_user(pid: u32) -> bool {
    // SAFETY: a plain query; the handle is closed below.
    let process = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid) };
    if process.is_null() {
        return false;
    }
    let user = process_user(process);
    // SAFETY: the handle opened above.
    unsafe { CloseHandle(process) };
    match (user, user_sid()) {
        (Ok(theirs), Ok(ours)) => theirs == ours,
        _ => false,
    }
}

/// The user of the process `process`, as a SID string.
fn process_user(process: HANDLE) -> io::Result<String> {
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
    // SAFETY: the call wrote a TOKEN_USER at the buffer's start.
    let sid = unsafe { (*buffer.as_ptr().cast::<TOKEN_USER>()).User.Sid };
    let mut text: *mut u16 = std::ptr::null_mut();
    // SAFETY: a valid SID; the call allocates the string, freed below.
    if unsafe { ConvertSidToStringSidW(sid, &mut text) } == FALSE {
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

/// A manual-reset event, not set.
fn event() -> io::Result<OwnedHandle> {
    // SAFETY: an unnamed event; owned from here.
    unsafe {
        let event = CreateEventW(std::ptr::null(), TRUE, FALSE, std::ptr::null());
        if event.is_null() {
            return Err(io::Error::last_os_error());
        }
        Ok(OwnedHandle::from_raw_handle(event as _))
    }
}

/// Create a folder; it inherits the access list of the user's temporary folder, which only the user may enter.
pub fn create_folder(path: &Path) -> io::Result<()> {
    fs::create_dir(path)
}

/// Whether a folder's metadata (not following a link) shows a directory, not a link or junction (which could point
/// anywhere).
pub fn is_private(metadata: &fs::Metadata) -> bool {
    metadata.is_dir() && metadata.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT == 0
}

/// Why `is_private` refused a folder, for the error.
pub const PRIVATE: &str = "a directory, not a link";

/// Nothing to set up: a holder started without a console gets no console events.
pub fn prepare_holder() {}

/// Close stdin, stdout and stderr, the daemon's pipes, and leave none set.
pub fn detach_stdio() {
    for which in [STD_INPUT_HANDLE, STD_OUTPUT_HANDLE, STD_ERROR_HANDLE] {
        // SAFETY: this process's standard handles; each is closed once, after it is unset.
        unsafe {
            let handle = GetStdHandle(which);
            SetStdHandle(which, std::ptr::null_mut());
            if !handle.is_null() && handle != INVALID_HANDLE_VALUE {
                CloseHandle(handle);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_client_that_left_before_it_was_accepted_does_not_block_the_next() {
        let scope = format!("test-{}", place::new_id());
        let folder = place::scope_path(&scope);
        let id = place::new_id();
        let mut listener = Listener::bind(&folder, &id, &scope).unwrap();
        // Connected and gone before the holder accepted it: the instance needs a disconnect before it can wait again.
        drop(connect(&folder, &id).unwrap());
        assert!(listener.accept(Duration::from_millis(200)).is_none());
        let mut client = connect(&folder, &id).unwrap();
        let mut accepted = listener
            .accept(Duration::from_secs(5))
            .expect("the next client");
        client.write_all(b"ping").unwrap();
        let mut bytes = [0u8; 4];
        accepted.read_exact(&mut bytes).unwrap();
        assert_eq!(&bytes, b"ping");
        place::remove(&folder, &id);
    }
}
