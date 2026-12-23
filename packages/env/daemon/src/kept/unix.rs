//! Kept terminals on Unix: the holder listens on a Unix socket in its scope folder, which only the user may enter
//! (mode 0700, owned by the user), and accepts only connections of the user's processes (`SO_PEERCRED`,
//! `getpeereid`).

use super::place;
use crate::errors::Failure;
use std::fs::{self, DirBuilder};
use std::io::{self, Read, Write};
use std::net::Shutdown;
use std::os::fd::AsRawFd;
use std::os::unix::fs::{DirBuilderExt, MetadataExt, PermissionsExt};
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::{Path, PathBuf};
use std::time::Duration;

/// A connection between the daemon and a holder.
pub struct Stream(UnixStream);

impl Stream {
    /// Another handle to the same connection, for a thread of its own.
    pub fn try_clone(&self) -> io::Result<Stream> {
        self.0.try_clone().map(Stream)
    }

    /// End the connection both ways: reads in other threads end, and so do the other side's.
    pub fn shutdown(&self) {
        let _ = self.0.shutdown(Shutdown::Both);
    }

    /// The holder's end of what it sends, after everything sent before: the daemon reads the end.
    pub fn finish_writing(&self) {
        let _ = self.0.shutdown(Shutdown::Write);
    }

    /// Reads fail with `WouldBlock` or `TimedOut` after `timeout` without data.
    pub fn set_read_timeout(&mut self, timeout: Option<Duration>) -> io::Result<()> {
        self.0.set_read_timeout(timeout)
    }
}

impl Read for Stream {
    fn read(&mut self, buffer: &mut [u8]) -> io::Result<usize> {
        self.0.read(buffer)
    }
}

impl Write for Stream {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        self.0.write(bytes)
    }

    fn flush(&mut self) -> io::Result<()> {
        self.0.flush()
    }
}

/// Connect to the holder of `id`.
pub fn connect(folder: &Path, id: &str) -> io::Result<Stream> {
    UnixStream::connect(socket(folder, id)).map(Stream)
}

/// Whether a refused connection means the holder is gone: its socket file is missing or nobody listens on it (a
/// holder renames its socket into place only once it listens).
pub fn is_gone(error: &io::Error) -> bool {
    matches!(
        error.kind(),
        io::ErrorKind::NotFound | io::ErrorKind::ConnectionRefused
    )
}

/// The holder's listening socket and the inode it was bound as, to tell when the file was removed or replaced.
pub struct Listener {
    socket: UnixListener,
    inode: u64,
}

impl Listener {
    /// Bind the socket under a draft name and rename it into place, so a socket file at its path always listens: a
    /// client refused there may remove it as stale. Creates the scope folder (and the runtime folder) if missing.
    pub fn bind(folder: &Path, id: &str, scope: &str) -> Result<Listener, Failure> {
        let draft = folder.join(format!("{id}.bind"));
        let path = socket(folder, id);
        check_address(folder, id)?;
        let display = path.to_string_lossy().into_owned();
        // The last holder can remove the empty folder between mkdir and bind. Once bound, even the draft keeps it.
        let socket = loop {
            place::claim_folder(folder, scope)?;
            let _ = fs::remove_file(&draft);
            match UnixListener::bind(&draft) {
                Ok(socket) => break socket,
                Err(error) if error.kind() == io::ErrorKind::NotFound => continue,
                Err(error) => return Err(Failure::io(&error, "bind", &display)),
            }
        };
        let placed = fs::set_permissions(&draft, fs::Permissions::from_mode(0o600))
            .and_then(|()| fs::rename(&draft, &path))
            .and_then(|()| fs::metadata(&path))
            .and_then(|metadata| socket.set_nonblocking(true).map(|()| metadata.ino()));
        match placed {
            Ok(inode) => Ok(Listener { socket, inode }),
            Err(error) => {
                let _ = fs::remove_file(&draft);
                Err(Failure::io(&error, "bind", &display))
            }
        }
    }

    /// A connection of one of the user's processes, after at most `timeout`; `None` without one. An error when the
    /// socket can't take one now (out of descriptors, say).
    pub fn accept(&mut self, timeout: Duration) -> io::Result<Option<Stream>> {
        let mut poll = libc::pollfd {
            fd: self.socket.as_raw_fd(),
            events: libc::POLLIN,
            revents: 0,
        };
        // SAFETY: one valid pollfd.
        let ready = unsafe { libc::poll(&mut poll, 1, timeout.as_millis() as i32) };
        if ready < 0 {
            let error = io::Error::last_os_error();
            return if error.kind() == io::ErrorKind::Interrupted {
                Ok(None)
            } else {
                Err(error)
            };
        }
        if ready == 0 {
            return Ok(None);
        }
        let stream = match self.socket.accept() {
            Ok((stream, _)) => stream,
            // The client left before it was accepted.
            Err(error)
                if matches!(
                    error.kind(),
                    io::ErrorKind::WouldBlock
                        | io::ErrorKind::ConnectionAborted
                        | io::ErrorKind::Interrupted
                ) =>
            {
                return Ok(None);
            }
            Err(error) => return Err(error),
        };
        // Only the holder's user may attach; the folder is private too, this holds where it was not.
        if peer_uid(&stream).ok() != Some(uid()) {
            return Ok(None);
        }
        stream.set_nonblocking(false)?;
        Ok(Some(Stream(stream)))
    }

    /// Whether the socket file is still the one bound (a cleaner of temporary files may have removed it).
    pub fn in_place(&self, folder: &Path, id: &str) -> bool {
        fs::symlink_metadata(socket(folder, id)).is_ok_and(|metadata| metadata.ino() == self.inode)
    }
}

/// Remove the holder's socket and its draft.
pub fn remove_address(folder: &Path, id: &str) {
    let _ = fs::remove_file(socket(folder, id));
    let _ = fs::remove_file(folder.join(format!("{id}.bind")));
}

/// The temporary folder the runtime folder is in, whose socket paths take at most `longest` more bytes: `TMPDIR`'s
/// when they fit a socket address; on macOS, where `TMPDIR` may name a long folder (a Nix shell's), else the per-user
/// temporary folder, short and private whatever the environment says. Pi Roam's own sockets follow the same rule
/// (its plugins' `socketFolder`). Elsewhere `TMPDIR`'s also when too long: `check_address` then refuses naming the path.
pub fn temp_folder(longest: usize) -> PathBuf {
    fitting(PathBuf::from(crate::sys::tmpdir()), longest, short_temp)
}

/// `usual` when paths `longest` bytes below it fit a socket address, else `short()`'s folder (`usual` without one).
fn fitting(usual: PathBuf, longest: usize, short: impl FnOnce() -> Option<PathBuf>) -> PathBuf {
    if usual.as_os_str().len() + longest < address_limit() {
        return usual;
    }
    short().unwrap_or(usual)
}

#[cfg(target_os = "macos")]
fn short_temp() -> Option<PathBuf> {
    crate::sys::user_temp().map(PathBuf::from)
}

#[cfg(not(target_os = "macos"))]
fn short_temp() -> Option<PathBuf> {
    None
}

/// The size of a socket address's path (`sun_path`), its terminating NUL included.
fn address_limit() -> usize {
    // SAFETY: an all-zero sockaddr_un is valid; only the size of its path field is read.
    unsafe { std::mem::zeroed::<libc::sockaddr_un>() }
        .sun_path
        .len()
}

/// `ENAMETOOLONG` when the holder's socket path does not fit a socket address (`sun_path` with its terminating NUL).
pub fn check_address(folder: &Path, id: &str) -> Result<(), Failure> {
    let path = socket(folder, id);
    let limit = address_limit();
    if path.as_os_str().len() >= limit {
        let display = path.to_string_lossy();
        return Err(Failure::new(
            "ENAMETOOLONG",
            format!("The socket path {display} is longer than this system allows ({} bytes); set a shorter TMPDIR", limit - 1),
        )
        .path(&display));
    }
    Ok(())
}

fn socket(folder: &Path, id: &str) -> PathBuf {
    folder.join(format!("{id}.sock"))
}

/// What names this user in the runtime folder's name: the user id.
pub fn user_tag() -> String {
    uid().to_string()
}

fn uid() -> u32 {
    // SAFETY: getuid cannot fail.
    unsafe { libc::getuid() }
}

/// Create a folder only the user may enter.
pub fn create_folder(path: &Path) -> io::Result<()> {
    DirBuilder::new().mode(0o700).create(path)
}

/// Whether a folder's metadata (not following a link) shows a directory of this user that nobody else may enter.
pub fn is_private(metadata: &fs::Metadata) -> bool {
    metadata.is_dir() && metadata.uid() == uid() && metadata.mode() & 0o077 == 0
}

/// Why `is_private` refused a folder, for the error.
pub const PRIVATE: &str = "a directory owned by this user with mode 0700";

/// Set up the holder's process before it starts the program. Without a terminal of its own the holder gets no hangup
/// anyway; this keeps one sent to it by mistake from ending every kept program.
pub fn prepare_holder() {
    // SAFETY: plain signal disposition; the program's own start resets it.
    unsafe {
        libc::signal(libc::SIGHUP, libc::SIG_IGN);
    }
}

/// Point stdin, stdout and stderr at `/dev/null`.
pub fn detach_stdio() {
    if let Ok(null) = fs::OpenOptions::new()
        .read(true)
        .write(true)
        .open("/dev/null")
    {
        for fd in 0..3 {
            // SAFETY: dup2 onto the standard descriptors, which this process owns.
            unsafe {
                libc::dup2(null.as_raw_fd(), fd);
            }
        }
    }
}

/// The user of the process at the other end of a Unix socket.
#[cfg(any(target_os = "linux", target_os = "android"))]
fn peer_uid(stream: &UnixStream) -> io::Result<u32> {
    // SAFETY: an all-zero ucred for getsockopt to fill, with its size.
    let mut credentials: libc::ucred = unsafe { std::mem::zeroed() };
    let mut length = std::mem::size_of::<libc::ucred>() as libc::socklen_t;
    // SAFETY: SO_PEERCRED writes one ucred into the buffer of `length` bytes.
    let result = unsafe {
        libc::getsockopt(
            stream.as_raw_fd(),
            libc::SOL_SOCKET,
            libc::SO_PEERCRED,
            (&raw mut credentials).cast(),
            &mut length,
        )
    };
    if result != 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(credentials.uid)
}

/// The user of the process at the other end of a Unix socket.
#[cfg(not(any(target_os = "linux", target_os = "android")))]
fn peer_uid(stream: &UnixStream) -> io::Result<u32> {
    let mut user: libc::uid_t = 0;
    let mut group: libc::gid_t = 0;
    // SAFETY: getpeereid writes the peer's user and group.
    if unsafe { libc::getpeereid(stream.as_raw_fd(), &mut user, &mut group) } != 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(user)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_runtime_folder_stays_in_a_temporary_folder_whose_paths_fit() {
        let short = || Some(PathBuf::from("/short"));
        let usual = PathBuf::from("/var/folders/ab/cdefghijklmnopqrstuvwxyz0123/T");
        assert_eq!(fitting(usual.clone(), 40, short), usual);
        // A Nix shell's TMPDIR: the holders' paths would not fit, so they go to the short folder.
        let long = PathBuf::from(format!("{}/nix-shell.AbCdEf", usual.display()));
        let longest = address_limit() - long.as_os_str().len();
        assert_eq!(
            fitting(long.clone(), longest, short),
            PathBuf::from("/short")
        );
        assert_eq!(
            fitting(long.clone(), longest - 1, short),
            long,
            "one byte less fits"
        );
        assert_eq!(
            fitting(long.clone(), longest, || None),
            long,
            "no short folder: the usual one"
        );
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn the_per_user_temporary_folder_is_a_short_private_path() {
        let folder = crate::sys::user_temp().expect("macOS says its per-user temporary folder");
        assert!(
            folder.starts_with('/') && !folder.ends_with('/'),
            "{folder}"
        );
        let metadata = fs::metadata(&folder).unwrap();
        assert!(is_private(&metadata), "{folder}");
    }
}
