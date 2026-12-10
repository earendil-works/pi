//! The move from the old layout: before the platform's folders (docs/paths.md), every file of the agent was in
//! `~/.pi/env` (`%USERPROFILE%\.pi\env` on Windows), and its service ran `~/.pi/env/bin/pi-env agent --state
//! ~/.pi/env`. Every command but `paths` that uses the platform's folders first finishes the move when one is due:
//! it stops the old agent, moves its files, installs the running binary in the new `bin/` (the old one would look for
//! its files in `~/.pi/env`) and installs the recorded service again from there.
//!
//! The move holds a lock (`move.lock` in the new data directory) from start to end, so two commands never move at
//! once, and a marker (`moving.json`, with the recorded service) from before the first file moves until the service
//! runs from its new place: a move cut short, or one whose service manager failed, is finished by the next command.

use super::service;
use super::state::{ServiceRecord, State, private_dir, write_atomic};
use serde_json::{Value, json};
use std::fs::{self, OpenOptions};
use std::io;
use std::path::{Path, PathBuf};

/// A finished move: the service it installed again and started (none for an agent without one).
pub struct Moved {
    pub service: Option<ServiceRecord>,
}

/// The old layout's directory.
pub fn old_dir() -> PathBuf {
    PathBuf::from(crate::sys::home()).join(".pi").join("env")
}

/// Finish the move from `~/.pi/env` to `state`'s directories when one is due: `state` is the platform's (no
/// `--state`) and has a marker of a move cut short, or no `agent.json` while the old directory has one. Fails, leaving
/// the marker for the next command, when the old agent cannot be stopped, a file cannot be moved, or the service cannot
/// be installed again; notes for the owner go to stderr.
pub fn move_old_layout(state: &State) -> Result<Option<Moved>, String> {
    move_from(state, &old_dir())
}

/// The state that holds the enrollment now: the old directory while it still has the only `agent.json`.
pub fn enrolled_state(state: &State) -> State {
    let from = old_dir();
    if state.given.is_none()
        && !state.data_path("agent.json").exists()
        && from.join("agent.json").exists()
    {
        return State::in_one(from);
    }
    state.clone()
}

/// The marker of a move under way, in the new data directory.
const MARKER: &str = "moving.json";

fn move_from(state: &State, from: &Path) -> Result<Option<Moved>, String> {
    if state.given.is_some() || !due(state, from) {
        return Ok(None);
    }
    state.create()?;
    let lock_path = state.data_path("move.lock");
    let lock = OpenOptions::new()
        .create(true)
        .truncate(false)
        .write(true)
        .open(&lock_path)
        .and_then(|file| file.lock().map(|()| file))
        .map_err(|error| format!("{}: {error}", lock_path.display()))?;
    // Another command may have finished the move while this one waited for the lock.
    if !due(state, from) {
        return Ok(None);
    }
    let record = match marker(state)? {
        Some(record) => record,
        None => {
            let record = State::in_one(from.to_path_buf())
                .agent()
                .ok()
                .flatten()
                .and_then(|config| config.service);
            let marker = json!({
                "from": from.to_string_lossy(),
                "service": record.as_ref().map(|record| json!({ "kind": record.kind, "name": record.name })),
            });
            write_atomic(
                &state.data_path(MARKER),
                marker.to_string().as_bytes(),
                false,
            )
            .map_err(|error| format!("{}: {error}", state.data_path(MARKER).display()))?;
            record
        }
    };
    let stopped = service::stop_agent(&State::in_one(from.to_path_buf()), record.as_ref())?;
    // A move cut short after the service was installed again has an agent at the new places.
    let stopped = service::stop_agent(state, None)?.or(stopped);
    move_files(state, from)?;
    eprintln!(
        "Moved {} to {} and {}",
        from.display(),
        state.data_dir.display(),
        state.state_dir.display()
    );
    state.install_binary()?;
    let service = start_again(state, record, stopped, from)?;
    fs::remove_file(state.data_path(MARKER))
        .map_err(|error| format!("{}: {error}", state.data_path(MARKER).display()))?;
    // Only an empty directory goes: whatever else is in it stays the owner's.
    let _ = fs::remove_dir(from);
    drop(lock);
    Ok(Some(Moved { service }))
}

/// Whether a move is due: a marker of one under way, or an enrollment only in the old directory.
fn due(state: &State, from: &Path) -> bool {
    state.data_path(MARKER).exists()
        || (!state.data_path("agent.json").exists() && from.join("agent.json").exists())
}

/// The service the marker of a move under way records (`Some(None)`: none), or `None` without a marker. The marker is
/// this module's own file; one it cannot read fails the move rather than lose the service.
fn marker(state: &State) -> Result<Option<Option<ServiceRecord>>, String> {
    let path = state.data_path(MARKER);
    let text = match fs::read(&path) {
        Ok(text) => text,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(format!("{}: {error}", path.display())),
    };
    let value: Value =
        serde_json::from_slice(&text).map_err(|error| format!("{}: {error}", path.display()))?;
    let record = match (
        value["service"]["kind"].as_str(),
        value["service"]["name"].as_str(),
    ) {
        (Some(kind), Some(name)) => Some(ServiceRecord {
            kind: kind.into(),
            name: name.into(),
        }),
        _ => None,
    };
    Ok(Some(record))
}

/// The files of the old directory that go to the data directory; `agent.json` goes last.
const DATA: &[&str] = &["credentials.json", "forwards.json", "task.xml", "bin"];
/// The files that go to the state directory.
const STATE: &[&str] = &["status.json", "agent.log", "agent.log.1"];

/// Move each file of the old directory that is still there to its new place, and keep the credentials private.
fn move_files(state: &State, from: &Path) -> Result<(), String> {
    let moves = DATA
        .iter()
        .map(|name| (*name, &state.data_dir))
        .chain(STATE.iter().map(|name| (*name, &state.state_dir)))
        .chain([("agent.json", &state.data_dir)]);
    for (name, dir) in moves {
        let source = from.join(name);
        let target = dir.join(name);
        match move_entry(&source, &target) {
            Err(error) if error.kind() != io::ErrorKind::NotFound => {
                return Err(format!(
                    "moving {} to {}: {error}",
                    source.display(),
                    target.display()
                ));
            }
            _ => {}
        }
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let credentials = state.data_path("credentials.json");
        if credentials.exists() {
            fs::set_permissions(&credentials, fs::Permissions::from_mode(0o600))
                .map_err(|error| format!("{}: {error}", credentials.display()))?;
        }
    }
    Ok(())
}

/// Rename `source` to `target`, over what is there; across file systems copy it to a temporary name beside `target`,
/// rename that into place, then remove `source`, so `target` is never a part of the file.
fn move_entry(source: &Path, target: &Path) -> io::Result<()> {
    let metadata = fs::symlink_metadata(source)?;
    // A binary that just exited may still be held for a moment on Windows.
    let mut attempt = 0;
    let renamed = loop {
        match fs::rename(source, target) {
            Err(error)
                if cfg!(windows)
                    && attempt < 20
                    && error.kind() == io::ErrorKind::PermissionDenied =>
            {
                attempt += 1;
                std::thread::sleep(std::time::Duration::from_millis(250));
            }
            result => break result,
        }
    };
    match renamed {
        Err(error) if error.kind() == io::ErrorKind::CrossesDevices => {}
        // A directory left by a move cut short is not renamed over: its entries are.
        Err(_) if metadata.is_dir() && target.is_dir() => {}
        result => return result,
    }
    if !metadata.is_dir() {
        let mut staged = target.as_os_str().to_owned();
        staged.push(".moving");
        // `fs::copy` keeps the permission bits: the credentials stay private.
        fs::copy(source, &staged)?;
        fs::rename(&staged, target)?;
        return fs::remove_file(source);
    }
    private_dir(target)?;
    for entry in fs::read_dir(source)? {
        let entry = entry?;
        move_entry(&entry.path(), &target.join(entry.file_name()))?;
    }
    fs::remove_dir(source)
}

/// Install the recorded service again from the new places, which starts it, and return it; without a service, tell
/// how to start the agent from its new place when one ran or was recorded. A service manager that cannot be reached
/// fails the move (its marker stays): recording `none` instead would lose the service.
fn start_again(
    state: &State,
    record: Option<ServiceRecord>,
    stopped: Option<u32>,
    from: &Path,
) -> Result<Option<ServiceRecord>, String> {
    let record = match record {
        Some(record) if record.kind != service::NONE => record,
        record => {
            if record.is_some() || stopped.is_some() {
                eprintln!(
                    "Start the agent from its new place with: {} (a command that started it from {} needs the \
                     same change)",
                    service::start_command(state),
                    from.display()
                );
            }
            return Ok(None);
        }
    };
    let installed = service::install(state, Some(&record.name))?;
    for note in &installed.notes {
        eprintln!("{note}");
    }
    if installed.record.kind != record.kind {
        return Err(format!(
            "the {} service {} could not be installed again (no service manager answered): run this command again",
            record.kind, record.name
        ));
    }
    Ok(Some(installed.record))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temporary(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("pi-env-legacy-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// The platform layout under `root`, as `State::new(None)` makes it from the home.
    fn split(root: &Path) -> State {
        State {
            data_dir: root.join("data").join("Env"),
            state_dir: root.join("logs").join("Env"),
            given: None,
        }
    }

    /// An old directory enrolled without a service (`none`): nothing asks a service manager.
    fn old_layout(root: &Path) -> PathBuf {
        let old = root.join("old");
        fs::create_dir_all(old.join("bin")).unwrap();
        let config = json!({"gateway": "https://radius.example", "serverId": "s", "organizationId": "o",
            "principalId": "p", "service": {"kind": "none", "name": "pi-env"}});
        fs::write(old.join("agent.json"), config.to_string()).unwrap();
        write_atomic(&old.join("credentials.json"), b"{}", true).unwrap();
        fs::write(old.join("forwards.json"), "{}").unwrap();
        fs::write(old.join("status.json"), r#"{"relay": "stopped"}"#).unwrap();
        fs::write(old.join("agent.log"), "log").unwrap();
        fs::write(old.join("bin").join("pi-env"), "old binary").unwrap();
        old
    }

    #[test]
    fn moves_each_file_and_installs_the_running_binary() {
        let root = temporary("move");
        let old = old_layout(&root);
        let state = split(&root);

        let moved = move_from(&state, &old).unwrap().unwrap();
        assert_eq!(moved.service, None);
        assert!(!old.exists(), "the emptied old directory is removed");
        for name in ["agent.json", "credentials.json", "forwards.json"] {
            assert!(state.data_path(name).exists(), "{name}");
        }
        for name in ["status.json", "agent.log"] {
            assert!(state.state_path(name).exists(), "{name}");
        }
        assert!(!state.data_path(MARKER).exists());
        // The old binary would look for its files in the old directory: the running one replaces it.
        let installed = fs::read(state.binary()).unwrap();
        assert_eq!(
            installed,
            fs::read(std::env::current_exe().unwrap()).unwrap()
        );
        assert_eq!(state.agent().unwrap().unwrap().server_id, "s");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = |path: &Path| fs::metadata(path).unwrap().permissions().mode() & 0o777;
            assert_eq!(mode(&state.data_path("credentials.json")), 0o600);
            assert_eq!(mode(&state.data_dir), 0o700);
            assert_eq!(mode(&state.state_dir), 0o700);
        }
        // Moved once: the next command finds the enrollment in its new place.
        assert!(move_from(&state, &old).unwrap().is_none());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn leaves_a_new_enrollment_an_explicit_directory_and_a_missing_one_alone() {
        let root = temporary("alone");
        let old = root.join("old");
        fs::create_dir_all(&old).unwrap();
        fs::write(old.join("agent.json"), "{}").unwrap();
        let state = split(&root);
        fs::create_dir_all(&state.data_dir).unwrap();
        fs::write(state.data_path("agent.json"), "{}").unwrap();
        assert!(move_from(&state, &old).unwrap().is_none());
        assert!(
            move_from(&State::in_one(root.join("given")), &old)
                .unwrap()
                .is_none()
        );
        assert!(
            move_from(&split(&root.join("other")), &root.join("none"))
                .unwrap()
                .is_none()
        );
        assert!(old.join("agent.json").exists());
        assert!(
            !root.join("other").exists(),
            "nothing is made without a move"
        );
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn finishes_a_move_its_marker_names() {
        let root = temporary("resume");
        let old = old_layout(&root);
        let state = split(&root);
        // Cut short after every file moved, before the binary was installed and the service started.
        fs::create_dir_all(&state.data_dir).unwrap();
        fs::write(
            state.data_path(MARKER),
            json!({"service": null}).to_string(),
        )
        .unwrap();
        for name in ["agent.json", "credentials.json", "bin"] {
            fs::rename(old.join(name), state.data_path(name)).unwrap();
        }
        assert!(enrolled_state(&state).given.is_none());

        assert!(move_from(&state, &old).unwrap().is_some());
        assert!(!state.data_path(MARKER).exists());
        assert!(state.state_path("agent.log").exists());
        assert_ne!(fs::read(state.binary()).unwrap(), b"old binary");
        assert!(!old.exists());
        fs::remove_dir_all(root).unwrap();
    }
}
