//! Where kept terminals live: the user's private runtime folder, a folder per scope in it, and each holder's metadata
//! file there (and on Unix its socket, `unix.rs`); the folders are checked before use (`private_folder`).

use super::{PRIVATE, create_folder, is_private, remove_address, temp_folder, user_tag};
use crate::errors::Failure;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

/// Characters of a terminal id: lowercase base32 (256 is a multiple of 32, so every character is equally likely).
const ID_ALPHABET: &[u8] = b"abcdefghijklmnopqrstuvwxyz234567";
const ID_LENGTH: usize = 12;
/// Hex characters of a hash in a name (a scope folder's, a Windows user's): short, since a socket path is at most 103
/// bytes on macOS, whose `TMPDIR` takes about 49 of them. The scope itself is checked by the holder, so a collision does
/// not mix scopes.
const HASH_LENGTH: usize = 12;

/// The longest path a holder binds below the runtime folder: `/<scope hash>/<id>.bind` (its socket's `.sock` is as
/// long).
const LONGEST_BELOW: usize = 1 + HASH_LENGTH + 1 + ID_LENGTH + ".bind".len();

/// In the temporary folder (`temp_folder`: `TMPDIR`, or on macOS the per-user one when that is too long; on Windows
/// `TEMP`, which is the user's own), never `XDG_RUNTIME_DIR`: systemd-logind removes that when the user's last session
/// ends (an SSH connection dropping), and the next connection would not find the holders.
fn runtime_folder() -> PathBuf {
    let name = format!("pi-env-{}", user_tag());
    temp_folder(1 + name.len() + LONGEST_BELOW).join(name)
}

/// The path alone, for the holder's arguments. Check both folders before using them (`scope_folder`).
pub fn scope_path(scope: &str) -> PathBuf {
    runtime_folder().join(hash_prefix(scope))
}

/// The private folder of `scope`'s kept terminals, or `None` if missing. A holder creates it and the runtime
/// folder just before it listens. Another holder may remove the empty folder before we see it.
pub fn scope_folder(scope: &str, create: bool) -> Result<Option<PathBuf>, Failure> {
    let root = runtime_folder();
    if !private_folder(&root, create)? {
        return Ok(None);
    }
    let folder = root.join(hash_prefix(scope));
    Ok(private_folder(&folder, create)?.then_some(folder))
}

/// Whether the folder exists (created first with `create`); `EACCES` unless it is private (`is_private`).
fn private_folder(path: &Path, create: bool) -> Result<bool, Failure> {
    let display = path.to_string_lossy();
    if create {
        match create_folder(path) {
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
    if !is_private(&metadata) {
        return Err(Failure::new(
            "EACCES",
            format!(
                "Refusing the kept terminals' folder {display}: it must be {}",
                PRIVATE
            ),
        )
        .path(&display));
    }
    Ok(true)
}

/// Create `scope`'s folder (and the runtime folder) and check that it is `folder`, the one the holder was given.
pub fn claim_folder(folder: &Path, scope: &str) -> Result<(), Failure> {
    loop {
        // The last holder can remove the empty folder right after it was created: create it again.
        let Some(checked) = scope_folder(scope, true)? else {
            continue;
        };
        if checked != folder {
            return Err(Failure::new(
                "EINVAL",
                "wrong folder for the terminal's scope",
            ));
        }
        return Ok(());
    }
}

/// The start of `text`'s SHA-256 in hex: a scope folder's name, a Windows user's tag.
pub fn hash_prefix(text: &str) -> String {
    let digest = aws_lc_rs::digest::digest(&aws_lc_rs::digest::SHA256, text.as_bytes());
    digest.as_ref()[..HASH_LENGTH / 2]
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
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

/// The holder's metadata file (docs/protocol.md).
pub fn metadata(folder: &Path, id: &str) -> PathBuf {
    folder.join(format!("{id}.json"))
}

/// Where the metadata is written before it is renamed into place.
pub fn metadata_draft(folder: &Path, id: &str) -> PathBuf {
    folder.join(format!("{id}.temp"))
}

/// Remove a terminal's files.
pub fn remove(folder: &Path, id: &str) {
    remove_address(folder, id);
    for path in [metadata(folder, id), metadata_draft(folder, id)] {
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
    fn scope_folders_keep_their_names() {
        // A changed name would hide the holders a daemon of the previous release started.
        assert_eq!(hash_prefix("a"), "ca978112ca1b");
    }
}
