//! Where kept terminals live: the user's private runtime folder, a folder per scope in it, and each holder's socket and
//! metadata file there; and the checks around them (folder ownership, socket path length, the peer's user).

use crate::errors::Failure;
use crate::sys;
use std::fs::{self, DirBuilder};
use std::io;
use std::os::fd::AsRawFd;
use std::os::unix::fs::{DirBuilderExt, MetadataExt};
use std::os::unix::net::UnixStream;
use std::path::{Path, PathBuf};

/// Characters of a terminal id: lowercase base32 (256 is a multiple of 32, so every character is equally likely).
const ID_ALPHABET: &[u8] = b"abcdefghijklmnopqrstuvwxyz234567";
const ID_LENGTH: usize = 12;
/// Hex characters of a scope folder's name: short, since a socket path is at most 103 bytes on macOS, whose `TMPDIR`
/// takes about 49 of them. The scope itself is checked by the holder, so a collision does not mix scopes.
const SCOPE_NAME_LENGTH: usize = 12;

/// This process's user.
pub fn uid() -> u32 {
    // SAFETY: getuid cannot fail.
    unsafe { libc::getuid() }
}

/// Never `XDG_RUNTIME_DIR`: systemd-logind removes it when the user's last session ends (an SSH connection
/// dropping), and the next connection would not find the holders.
fn runtime_folder() -> PathBuf {
    PathBuf::from(sys::tmpdir()).join(format!("pi-env-{}", uid()))
}

/// The path alone, for the holder's arguments. Check both folders before using them (`scope_folder`).
pub fn scope_path(scope: &str) -> PathBuf {
    runtime_folder().join(scope_name(scope))
}

/// The private folder of `scope`'s kept terminals, or `None` if missing. A holder creates it and the runtime
/// folder (mode 0700) just before binding. Another holder may remove the empty folder before we see it.
pub fn scope_folder(scope: &str, create: bool) -> Result<Option<PathBuf>, Failure> {
    let root = runtime_folder();
    if !private_folder(&root, create)? {
        return Ok(None);
    }
    let folder = root.join(scope_name(scope));
    Ok(private_folder(&folder, create)?.then_some(folder))
}

/// The scope folder's name: the start of the scope's SHA-256 in hex.
fn scope_name(scope: &str) -> String {
    let digest = aws_lc_rs::digest::digest(&aws_lc_rs::digest::SHA256, scope.as_bytes());
    let hex: String = digest
        .as_ref()
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect();
    hex[..SCOPE_NAME_LENGTH].to_string()
}

/// Whether the folder exists (created first with `create`); `EACCES` unless it is a directory (not a link) of this user
/// that nobody else may enter.
fn private_folder(path: &Path, create: bool) -> Result<bool, Failure> {
    let display = path.to_string_lossy();
    if create {
        match DirBuilder::new().mode(0o700).create(path) {
            Ok(()) => {}
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {}
            Err(error) => return Err(Failure::io(&error, "mkdir", &display)),
        }
    }
    let metadata = match fs::symlink_metadata(path) {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(false),
        Err(error) => return Err(Failure::io(&error, "lstat", &display)),
    };
    if !metadata.is_dir() || metadata.uid() != uid() || metadata.mode() & 0o077 != 0 {
        return Err(Failure::new(
            "EACCES",
            format!(
                "Refusing the kept terminals' folder {display}: it must be a directory owned by this user with mode 0700"
            ),
        )
        .path(&display));
    }
    Ok(true)
}

/// A new random terminal id.
pub fn new_id() -> String {
    crate::agent::random_bytes(ID_LENGTH)
        .iter()
        .map(|byte| ID_ALPHABET[*byte as usize % ID_ALPHABET.len()] as char)
        .collect()
}

/// Whether `id` can name a terminal (and so no path outside its folder).
pub fn valid_id(id: &str) -> bool {
    id.len() == ID_LENGTH && id.bytes().all(|byte| ID_ALPHABET.contains(&byte))
}

/// The holder's socket.
pub fn socket(folder: &Path, id: &str) -> PathBuf {
    folder.join(format!("{id}.sock"))
}

/// The holder's metadata file (docs/protocol.md).
pub fn metadata(folder: &Path, id: &str) -> PathBuf {
    folder.join(format!("{id}.json"))
}

/// Where the holder binds its socket before renaming it into place, so a socket at `socket()` always listens.
pub fn socket_draft(folder: &Path, id: &str) -> PathBuf {
    folder.join(format!("{id}.bind"))
}

/// Where the metadata is written before it is renamed into place.
pub fn metadata_draft(folder: &Path, id: &str) -> PathBuf {
    folder.join(format!("{id}.temp"))
}

/// Remove a terminal's files.
pub fn remove(folder: &Path, id: &str) {
    for path in [
        socket(folder, id),
        metadata(folder, id),
        socket_draft(folder, id),
        metadata_draft(folder, id),
    ] {
        let _ = fs::remove_file(path);
    }
    // Only the last holder succeeds. A new holder retries if this wins the race with its bind.
    let _ = fs::remove_dir(folder);
}

/// The ids of the terminals with files in `folder`, sorted.
pub fn ids(folder: &Path) -> Vec<String> {
    let mut ids: Vec<String> = fs::read_dir(folder)
        .map(|entries| {
            entries
                .filter_map(|entry| {
                    let name = entry.ok()?.file_name().into_string().ok()?;
                    let (id, extension) = name.split_once('.')?;
                    (matches!(extension, "sock" | "json") && valid_id(id)).then(|| id.to_string())
                })
                .collect()
        })
        .unwrap_or_default();
    ids.sort();
    ids.dedup();
    ids
}

/// `ENAMETOOLONG` when `path` does not fit a socket address (`sun_path` with its terminating NUL).
pub fn check_socket_path(path: &Path) -> Result<(), Failure> {
    // SAFETY: an all-zero sockaddr_un is valid; only the size of its path field is read.
    let limit = unsafe { std::mem::zeroed::<libc::sockaddr_un>() }
        .sun_path
        .len();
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

/// The user of the process at the other end of a Unix socket.
#[cfg(any(target_os = "linux", target_os = "android"))]
pub fn peer_uid(stream: &UnixStream) -> io::Result<u32> {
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
pub fn peer_uid(stream: &UnixStream) -> io::Result<u32> {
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
    fn ids_are_short_and_name_no_path() {
        let id = new_id();
        assert!(valid_id(&id), "{id}");
        assert!(!valid_id("../aaaaaaaaaa"));
        assert!(!valid_id("aaaaaaaaaaa"));
        assert_ne!(new_id(), id);
    }

    #[test]
    fn scope_names_are_stable_hex() {
        assert_eq!(scope_name("a"), scope_name("a"));
        assert_ne!(scope_name("a"), scope_name("b"));
        assert_eq!(scope_name("a").len(), SCOPE_NAME_LENGTH);
    }
}
