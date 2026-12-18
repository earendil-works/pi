//! Terminal profiles on Linux, macOS and Android: bash, which commands run in, and the user's `SHELL`, which terminals
//! open; each shell once however many paths lead to it. Finding more (the shells `/etc/shells` lists, known shells on
//! `PATH`) is written but switched off (`MORE_SHELLS`).

use super::{Api, Discovered, Profile, Program, file_name};
use crate::sys::path_exists;
use serde_json::{Map, Value};
use std::os::unix::fs::PermissionsExt;
use std::path::PathBuf;

/// Whether the profiles list more than the two defaults: every shell `/etc/shells` lists and known shells on `PATH`.
/// Off for now, to keep the choice simple (bash and the user's shell, as before profiles); a later version may turn it
/// on, or offer it as a setting.
const MORE_SHELLS: bool = false;

/// The profiles of this machine, all from file checks: commands run in `/bin/bash`, else the first `bash` on `PATH`, else
/// `/bin/sh`; terminals open the user's shell.
pub fn discover_quick() -> Discovered {
    let mut found = Found::default();
    let execution = path_exists("/bin/bash")
        .then(|| "/bin/bash".to_string())
        .or_else(|| on_path("bash"))
        .unwrap_or_else(|| "/bin/sh".into());
    let execution = found.index(&execution);
    let interactive = default_interactive(&Map::new()).path;
    let interactive = found.index(&interactive);
    if MORE_SHELLS {
        add_more(&mut found);
    }
    Discovered {
        profiles: found.profiles,
        execution,
        interactive,
    }
}

/// The shells `MORE_SHELLS` adds: those `/etc/shells` lists, and known shells on `PATH` that the list lacks (Homebrew's,
/// a user's own).
fn add_more(found: &mut Found) {
    let listed = std::fs::read_to_string("/etc/shells").unwrap_or_default();
    for line in listed.lines() {
        let path = line.split('#').next().unwrap_or_default().trim();
        if path.starts_with('/') {
            found.add(path);
        }
    }
    for name in ON_PATH {
        if !found.has(name)
            && let Some(path) = on_path(name)
        {
            found.add(&path);
        }
    }
}

/// Shells looked for on `PATH` when no listed one has their name.
const ON_PATH: [&str; 5] = ["bash", "zsh", "fish", "nu", "pwsh"];

/// The profile a terminal opens without one: `SHELL` (from `env`, else the daemon's environment) if it is a full path
/// that exists, else `/bin/sh`. A relative one would name another program in each terminal's folder.
pub fn default_interactive(env: &Map<String, Value>) -> Program {
    let path = env
        .get("SHELL")
        .and_then(Value::as_str)
        .map(str::to_string)
        .or_else(|| std::env::var("SHELL").ok())
        .filter(|shell| shell.starts_with('/') && path_exists(shell))
        .unwrap_or_else(|| "/bin/sh".into());
    let api = kind(file_name(&path)).map_or(Api::Unix, |(_, api)| api);
    Program {
        api,
        path,
        args: Vec::new(),
    }
}

/// A shell's language and api by its program's name; `None` for a program that is no shell Pi knows.
fn kind(name: &str) -> Option<(&'static str, Api)> {
    let language = match name {
        "sh" | "dash" | "ash" => "sh",
        "bash" => "bash",
        "zsh" => "zsh",
        "fish" => "fish",
        "nu" => "nu",
        "ksh" | "ksh93" | "mksh" | "oksh" | "pdksh" => "ksh",
        "csh" | "tcsh" => "csh",
        "pwsh" | "pwsh-preview" => return Some(("pwsh", Api::Powershell)),
        _ => return None,
    };
    Some((language, Api::Unix))
}

/// The profiles found so far, and the shell each starts, by which one shell reached by several paths (`/bin/bash` and
/// `/usr/bin/bash` on merged-usr systems) is listed once.
#[derive(Default)]
struct Found {
    profiles: Vec<Profile>,
    shells: Vec<Shell>,
}

/// What a path starts: the program it leads to, and the name it is started by. Both count: bash started as `sh` (Fedora's
/// `/bin/sh`) is a POSIX shell, not bash.
#[derive(Debug, PartialEq, Eq, PartialOrd, Ord)]
struct Shell {
    real: PathBuf,
    name: String,
}

impl Shell {
    fn of(path: &str) -> Shell {
        Shell {
            real: std::fs::canonicalize(path).unwrap_or_else(|_| PathBuf::from(path)),
            name: file_name(path).into(),
        }
    }
}

impl Found {
    /// Lists the program at `path` unless it is missing, is no shell Pi knows (`/etc/shells` also lists `nologin`,
    /// `screen`, `tmux`), or is listed already.
    fn add(&mut self, path: &str) {
        if !path_exists(path) || self.find(path).is_some() {
            return;
        }
        let name = file_name(path);
        if let Some((language, api)) = kind(name) {
            self.push(path, name.to_string(), language.to_string(), api);
        }
    }

    fn push(&mut self, path: &str, name: String, language: String, api: Api) {
        self.shells.push(Shell::of(path));
        self.profiles.push(Profile {
            id: path.into(),
            name,
            language,
            program: Program {
                api,
                path: path.into(),
                args: Vec::new(),
            },
        });
    }

    /// The listed profile that starts the shell `path` starts.
    fn find(&self, path: &str) -> Option<usize> {
        let shell = Shell::of(path);
        self.shells.iter().position(|listed| *listed == shell)
    }

    /// Whether a listed program has the name `name`.
    fn has(&self, name: &str) -> bool {
        self.profiles
            .iter()
            .any(|profile| file_name(&profile.program.path) == name)
    }

    /// The index of `path`'s profile, listed now if it is not yet (even when it is missing: a default is listed always).
    fn index(&mut self, path: &str) -> usize {
        if let Some(index) = self.find(path) {
            return index;
        }
        let name = file_name(path);
        let (language, api) = kind(name)
            .map_or((name.to_string(), Api::Unix), |(language, api)| {
                (language.to_string(), api)
            });
        self.push(path, name.to_string(), language, api);
        self.profiles.len() - 1
    }
}

/// The first executable file named `name` in the full paths of the daemon's `PATH`. A relative directory is skipped: it
/// names another folder from each working directory, so the program found here might not be the one a command starts.
fn on_path(name: &str) -> Option<String> {
    first_on(&std::env::var_os("PATH")?, name)
}

/// The first executable file named `name` in the full paths of `path`, a `PATH` value.
fn first_on(path: &std::ffi::OsStr, name: &str) -> Option<String> {
    std::env::split_paths(path)
        .filter(|directory| directory.is_absolute())
        .map(|directory| directory.join(name))
        .find(|candidate| {
            candidate.metadata().is_ok_and(|metadata| {
                metadata.is_file() && metadata.permissions().mode() & 0o111 != 0
            })
        })
        .map(|found| found.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_defaults_are_listed_and_point_at_existing_shells() {
        let Discovered {
            profiles,
            execution,
            interactive,
        } = discover_quick();
        let execution = &profiles[execution];
        assert!(path_exists(&execution.program.path), "{execution:?}");
        assert!(matches!(execution.language.as_str(), "bash" | "sh"));
        assert!(path_exists(&profiles[interactive].program.path));
    }

    #[test]
    fn only_bash_and_the_users_shell_are_listed() {
        let Discovered {
            profiles,
            execution,
            interactive,
        } = discover_quick();
        let defaults = if execution == interactive { 1 } else { 2 };
        assert_eq!(profiles.len(), defaults, "{profiles:?}");
    }

    #[test]
    fn each_shell_is_listed_once() {
        let profiles = discover_quick().profiles;
        let mut shells: Vec<Shell> = profiles
            .iter()
            .map(|profile| Shell::of(&profile.program.path))
            .collect();
        shells.sort();
        let count = shells.len();
        shells.dedup();
        assert_eq!(shells.len(), count, "{profiles:?}");
    }

    #[test]
    fn a_relative_folder_on_path_is_skipped() {
        // A `bin/sh` that the relative entry finds from the test's own working directory (the crate's).
        let relative = PathBuf::from("target/pi-env-relative-test/bin");
        std::fs::create_dir_all(&relative).unwrap();
        std::fs::copy("/bin/sh", relative.join("sh")).unwrap();
        let path = std::env::join_paths([relative.clone(), PathBuf::from("/bin")]).unwrap();
        assert_eq!(first_on(&path, "sh").as_deref(), Some("/bin/sh"));
        let _ = std::fs::remove_dir_all(relative.parent().unwrap());
    }

    #[test]
    fn more_shells_are_found_when_switched_on() {
        let mut found = Found::default();
        add_more(&mut found);
        assert!(found.has("sh"), "{:?}", found.profiles);
    }

    #[test]
    fn a_shell_started_by_another_name_is_listed_apart() {
        let mut found = Found::default();
        found.add("/bin/sh");
        if let Some(bash) = on_path("bash") {
            found.add(&bash);
            assert_eq!(found.profiles.len(), 2, "{:?}", found.profiles);
        }
    }

    #[test]
    fn shells_are_told_apart_by_their_program_name() {
        assert_eq!(kind("dash"), Some(("sh", Api::Unix)));
        assert_eq!(kind("tcsh"), Some(("csh", Api::Unix)));
        assert_eq!(kind("pwsh"), Some(("pwsh", Api::Powershell)));
        assert_eq!(kind("nologin"), None);
    }

    #[test]
    fn a_terminal_without_a_shell_of_its_own_opens_the_users() {
        let env: Map<String, Value> = [("SHELL".to_string(), Value::from("/bin/sh"))]
            .into_iter()
            .collect();
        assert_eq!(default_interactive(&env).path, "/bin/sh");
        let env: Map<String, Value> = [("SHELL".to_string(), Value::from("/no/such/shell"))]
            .into_iter()
            .collect();
        assert_ne!(default_interactive(&env).path, "/no/such/shell");
    }
}
