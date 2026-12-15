//! Where kept terminals live: the user's private runtime folder, a folder per scope in it, and each holder's metadata
//! file there (and on Unix its socket, `unix.rs`); the folders are checked before use (`os::private_folder`).

use super::os;
use crate::errors::Failure;
use crate::sys;
use std::fs;
use std::path::{Path, PathBuf};

/// Characters of a terminal id: lowercase base32 (256 is a multiple of 32, so every character is equally likely).
const ID_ALPHABET: &[u8] = b"abcdefghijklmnopqrstuvwxyz234567";
const ID_LENGTH: usize = 12;
/// Hex characters of a scope folder's name: short, since a socket path is at most 103 bytes on macOS, whose `TMPDIR`
/// takes about 49 of them. The scope itself is checked by the holder, so a collision does not mix scopes.
const SCOPE_NAME_LENGTH: usize = 12;

/// In the temporary folder (`TMPDIR`; on Windows `TEMP`, which is the user's own), never `XDG_RUNTIME_DIR`:
/// systemd-logind removes that when the user's last session ends (an SSH connection dropping), and the next connection
/// would not find the holders.
fn runtime_folder() -> PathBuf {
    PathBuf::from(sys::tmpdir()).join(format!("pi-env-{}", os::user_tag()))
}

/// The path alone, for the holder's arguments. Check both folders before using them (`scope_folder`).
pub fn scope_path(scope: &str) -> PathBuf {
    runtime_folder().join(scope_name(scope))
}

/// The private folder of `scope`'s kept terminals, or `None` if missing. A holder creates it and the runtime
/// folder just before it listens. Another holder may remove the empty folder before we see it.
pub fn scope_folder(scope: &str, create: bool) -> Result<Option<PathBuf>, Failure> {
    let root = runtime_folder();
    if !os::private_folder(&root, create)? {
        return Ok(None);
    }
    let folder = root.join(scope_name(scope));
    Ok(os::private_folder(&folder, create)?.then_some(folder))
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
    os::remove_address(folder, id);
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
    fn scope_names_are_stable_hex() {
        assert_eq!(scope_name("a"), scope_name("a"));
        assert_ne!(scope_name("a"), scope_name("b"));
        assert_eq!(scope_name("a").len(), SCOPE_NAME_LENGTH);
    }
}
