//! Terminal profiles on Windows: PowerShell (7, else Windows PowerShell), Command Prompt, Git Bash and every WSL
//! distribution; each program once. Finding more (the other PowerShells, MSYS2, Cygwin, a bash on `PATH`, OpenSSH's
//! `DefaultShell`) is written but switched off (`MORE_SHELLS`).

use super::{Api, Discovered, Profile, Program, file_name};
use crate::sys::{self, path_exists};
use serde_json::{Map, Value};
use std::io::Read;
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};
use windows_sys::Win32::Foundation::ERROR_SUCCESS;
use windows_sys::Win32::System::Registry::{HKEY_LOCAL_MACHINE, RRF_RT_REG_SZ, RegGetValueW};
use windows_sys::Win32::System::Threading::CREATE_NO_WINDOW;

/// Whether the profiles list more than PowerShell, Command Prompt, Git Bash and WSL: the other PowerShells (Windows
/// PowerShell beside 7, the Store's alias, a preview), MSYS2, Cygwin, a bash on `PATH` and OpenSSH's `DefaultShell`. Off
/// for now, to keep the choice simple; a later version may turn it on, or offer it as a setting.
const MORE_SHELLS: bool = false;

/// The profiles of this machine that file checks find, in milliseconds: PowerShell (7, else Windows PowerShell), Git
/// Bash in the folders Git for Windows installs to, and `cmd.exe`. Commands run in that PowerShell, else `cmd.exe`;
/// terminals open `default_interactive`'s, the same one unless `MORE_SHELLS` finds OpenSSH's `DefaultShell`.
pub fn discover_quick() -> Discovered {
    let none = Map::new();
    let mut found = Found::default();
    let powershell = powershell(&none);
    let cmd = program_of(command_prompt(&none));
    for program in powershell.iter().chain([&cmd]) {
        found.add_program(program);
    }
    if let Some(bash) = git_bash_folders()
        .into_iter()
        .find(|bash| path_exists(bash))
    {
        found.add(&bash, "Git Bash", "bash", Api::Msys);
    }
    if MORE_SHELLS {
        add_more(&mut found, &none);
    }
    let execution = found.index(powershell.as_ref().unwrap_or(&cmd));
    let interactive = found.index(&default_interactive(&none));
    Discovered {
        profiles: found.profiles,
        execution,
        interactive,
    }
}

/// The shells `MORE_SHELLS` adds: the other PowerShells, MSYS2, Cygwin, a bash on `PATH` and OpenSSH's `DefaultShell`.
fn add_more(found: &mut Found, env: &Map<String, Value>) {
    for pwsh in pwsh_candidates(env) {
        let lower = pwsh.to_lowercase();
        let name = if lower.contains("preview") {
            "PowerShell Preview"
        } else if lower.contains(r"\windowsapps\") {
            "PowerShell (Store)"
        } else {
            "PowerShell"
        };
        found.add(&pwsh, name, "pwsh", Api::Powershell);
    }
    found.add_program(&program_of(windows_powershell(env)));
    for (bash, name) in [
        (r"C:\msys64\usr\bin\bash.exe", "MSYS2"),
        (r"C:\cygwin64\bin\bash.exe", "Cygwin"),
        (r"C:\cygwin\bin\bash.exe", "Cygwin"),
    ] {
        found.add(bash, name, "bash", Api::Msys);
    }
    for bash in on_path(env, "bash.exe") {
        if !sys::is_legacy_wsl_bash(&bash) && sys::is_windows_bash(&bash) {
            found.add(&bash, "Bash", "bash", Api::Msys);
        }
    }
    if let Some(shell) = openssh_default_shell() {
        found.add_program(&program_of(shell));
    }
}

/// The profiles only a program started finds, each asked on a thread of its own, at most `ASK_LIMIT` each: Git Bash of
/// the `git` on `PATH` (installed anywhere; listed only where the quick phase found none) and every WSL distribution.
pub fn discover_slow() -> Vec<Profile> {
    std::thread::scope(|scope| {
        let git_bash = scope.spawn(|| {
            let mut found = Found::default();
            // One Git Bash: the `git` on `PATH` is asked only where Git isn't in its usual folders.
            let usual = git_bash_folders().iter().any(|bash| path_exists(bash));
            if !usual && let Some(bash) = git_bash_of_git() {
                found.add(&bash, "Git Bash", "bash", Api::Msys);
            }
            found.profiles
        });
        let wsl = scope.spawn(|| {
            let wsl = format!(r"{}\System32\wsl.exe", system_root(&Map::new()));
            if !path_exists(&wsl) {
                return Vec::new();
            }
            wsl_distributions(&wsl)
                .into_iter()
                .map(|distribution| Profile {
                    id: format!("wsl:{distribution}"),
                    name: format!("{distribution} (WSL)"),
                    language: "bash".into(),
                    program: Program {
                        api: Api::Wsl,
                        path: wsl.clone(),
                        args: vec!["-d".into(), distribution],
                    },
                })
                .collect()
        });
        let mut profiles = git_bash.join().unwrap_or_default();
        profiles.extend(wsl.join().unwrap_or_default());
        profiles
    })
}

/// The profile a terminal opens without one: with `MORE_SHELLS`, OpenSSH's `DefaultShell` if set, as `ssh` to this
/// machine starts it; else `powershell`'s, else `cmd.exe`. `env` is the request's: its variables, else the daemon's.
pub fn default_interactive(env: &Map<String, Value>) -> Program {
    MORE_SHELLS
        .then(openssh_default_shell)
        .flatten()
        .map(program_of)
        .or_else(|| powershell(env))
        .unwrap_or_else(|| program_of(command_prompt(env)))
}

/// The one PowerShell the profiles list and commands run in, the newest: PowerShell 7 where it is installed (the first
/// of `pwsh_candidates` there), else the Windows PowerShell Windows ships.
fn powershell(env: &Map<String, Value>) -> Option<Program> {
    pwsh_candidates(env)
        .into_iter()
        .chain([windows_powershell(env)])
        .find(|path| path_exists(path))
        .map(program_of)
}

/// Windows PowerShell 5.1, where Windows installs it.
fn windows_powershell(env: &Map<String, Value>) -> String {
    format!(
        r"{}\System32\WindowsPowerShell\v1.0\powershell.exe",
        system_root(env)
    )
}

/// `cmd.exe`: `ComSpec`, else the system's.
fn command_prompt(env: &Map<String, Value>) -> String {
    variable(env, "ComSpec").unwrap_or_else(|| format!(r"{}\System32\cmd.exe", system_root(env)))
}

fn system_root(env: &Map<String, Value>) -> String {
    variable(env, "SystemRoot").unwrap_or_else(|| r"C:\Windows".into())
}

/// The program at `path` as a profile starts it, its api told by its file name: PowerShell, `cmd.exe`, `wsl.exe` (the
/// default distribution), a bash build; any other program takes its command after `-c`.
fn program_of(path: String) -> Program {
    let api = kind(&path).map_or(Api::Unix, |(_, _, api)| api);
    Program {
        api,
        path,
        args: Vec::new(),
    }
}

/// A program's menu name, language and api by its file name; `None` for one Pi doesn't know.
fn kind(path: &str) -> Option<(&'static str, &'static str, Api)> {
    Some(match file_name(path).to_lowercase().as_str() {
        "pwsh.exe" | "pwsh-preview.exe" => ("PowerShell", "pwsh", Api::Powershell),
        "powershell.exe" => ("Windows PowerShell", "powershell", Api::Powershell),
        "cmd.exe" => ("Command Prompt", "cmd", Api::Cmd),
        "wsl.exe" => ("WSL", "bash", Api::Wsl),
        "bash.exe" if sys::is_windows_bash(path) && !sys::is_legacy_wsl_bash(path) => {
            ("Bash", "bash", Api::Msys)
        }
        _ => return None,
    })
}

/// PowerShell 7 where it is usually found: on `PATH`, in each version's folder under `ProgramFiles\PowerShell` (`7`,
/// `7-preview`), and the Microsoft Store's alias.
fn pwsh_candidates(env: &Map<String, Value>) -> Vec<String> {
    let mut candidates = on_path(env, "pwsh.exe");
    if let Some(program_files) = variable(env, "ProgramFiles") {
        let mut versions: Vec<PathBuf> =
            std::fs::read_dir(Path::new(&program_files).join("PowerShell"))
                .into_iter()
                .flatten()
                .filter_map(|entry| entry.ok().map(|entry| entry.path().join("pwsh.exe")))
                .collect();
        versions.sort();
        candidates.extend(
            versions
                .iter()
                .map(|path| path.to_string_lossy().into_owned()),
        );
    }
    if let Some(local) = variable(env, "LOCALAPPDATA") {
        candidates.push(format!(r"{local}\Microsoft\WindowsApps\pwsh.exe"));
    }
    candidates
}

/// Git Bash where Git for Windows installs it: for all users (`ProgramFiles`, `ProgramFiles(x86)`), then for one.
fn git_bash_folders() -> Vec<String> {
    let mut folders: Vec<String> = ["ProgramFiles", "ProgramFiles(x86)"]
        .into_iter()
        .filter_map(|variable| std::env::var(variable).ok())
        .map(|directory| format!(r"{directory}\Git\bin\bash.exe"))
        .collect();
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        folders.push(format!(r"{local}\Programs\Git\bin\bash.exe"));
    }
    folders
}

/// Git Bash of the `git` on `PATH`, installed anywhere: `git var GIT_SHELL_PATH` (Git 2.47+) names
/// `<root>\usr\bin\sh.exe`, and `<root>\bin\bash.exe` is the launcher that sets up `MSYSTEM` and `PATH`, without which
/// bash finds no tools.
fn git_bash_of_git() -> Option<String> {
    let git = on_path(&Map::new(), "git.exe").into_iter().next()?;
    let shell = ask(&git, &["var", "GIT_SHELL_PATH"], &[])?;
    let shell = String::from_utf8_lossy(&shell).trim().replace('/', "\\");
    let suffix = r"\usr\bin\sh.exe";
    shell
        .to_lowercase()
        .ends_with(suffix)
        .then(|| format!(r"{}\bin\bash.exe", &shell[..shell.len() - suffix.len()]))
}

/// The installed WSL distributions, Docker Desktop's own left out (they hold its engine, not a shell for people).
fn wsl_distributions(wsl: &str) -> Vec<String> {
    let Some(bytes) = ask(wsl, &["--list", "--quiet"], &[("WSL_UTF8", "1")]) else {
        return Vec::new();
    };
    // Older WSL ignores WSL_UTF8 and writes UTF-16.
    let text = if bytes.len() >= 2 && bytes[1] == 0 {
        let units: Vec<u16> = bytes
            .as_chunks::<2>()
            .0
            .iter()
            .map(|pair| u16::from_le_bytes(*pair))
            .collect();
        String::from_utf16_lossy(&units)
    } else {
        String::from_utf8_lossy(&bytes).into_owned()
    };
    text.lines()
        .map(|line| {
            line.trim_matches(|character: char| {
                character.is_whitespace() || character == '\u{feff}'
            })
        })
        .filter(|name| !name.is_empty() && !name.starts_with("docker-desktop"))
        .map(str::to_string)
        .collect()
}

/// How long `discover_slow` waits for each program it asks, its output included.
const ASK_LIMIT: Duration = Duration::from_secs(5);

/// What `program` writes to stdout when it exits with 0 and its output ends within `ASK_LIMIT`; else `None`, the program
/// killed. A child of it that keeps the output open past the limit is left to its reader thread, which ends with it.
fn ask(program: &str, args: &[&str], env: &[(&str, &str)]) -> Option<Vec<u8>> {
    ask_within(program, args, env, ASK_LIMIT)
}

/// `ask` with `limit` in place of `ASK_LIMIT`.
fn ask_within(
    program: &str,
    args: &[&str],
    env: &[(&str, &str)],
    limit: Duration,
) -> Option<Vec<u8>> {
    let mut child = Command::new(program)
        .args(args)
        .envs(env.iter().copied())
        .creation_flags(CREATE_NO_WINDOW)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    let mut stdout = child.stdout.take()?;
    let (sender, read) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let mut bytes = Vec::new();
        let _ = sender.send(stdout.read_to_end(&mut bytes).map(|_| bytes));
    });
    let deadline = Instant::now() + limit;
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break Some(status),
            Ok(None) if Instant::now() < deadline => std::thread::sleep(Duration::from_millis(20)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                break None;
            }
        }
    };
    // A probe that failed answers nothing: no wait for output a child of it may still hold open.
    status.filter(|status| status.success())?;
    read.recv_timeout(deadline.saturating_duration_since(Instant::now()))
        .ok()?
        .ok()
}

/// Files named `name` in the full paths of `PATH` (from `env`, else the daemon's), in order. A relative directory is
/// skipped: it names another folder from each working directory, so the program found might not be the one started.
fn on_path(env: &Map<String, Value>, name: &str) -> Vec<String> {
    sys::path_directories(env)
        .into_iter()
        .filter(|directory| directory.is_absolute())
        .map(|directory| directory.join(name))
        .filter(|path| path.is_file())
        .map(|path| path.to_string_lossy().into_owned())
        .collect()
}

/// An environment variable as the program gets it (`sys::variable`), an empty one as unset.
fn variable(env: &Map<String, Value>, name: &str) -> Option<String> {
    sys::variable(env, name).filter(|value| !value.is_empty())
}

/// `HKLM\SOFTWARE\OpenSSH\DefaultShell`, the shell Windows' OpenSSH server starts for interactive sessions, if it is
/// set and exists.
fn openssh_default_shell() -> Option<String> {
    let (key, name) = (
        sys::wide(r"SOFTWARE\OpenSSH").ok()?,
        sys::wide("DefaultShell").ok()?,
    );
    let mut buffer = vec![0u16; 1024];
    let mut size = (buffer.len() * 2) as u32;
    // SAFETY: NUL-terminated names and a buffer of `size` bytes; the call writes a NUL-terminated string.
    let read = unsafe {
        RegGetValueW(
            HKEY_LOCAL_MACHINE,
            key.as_ptr(),
            name.as_ptr(),
            RRF_RT_REG_SZ,
            std::ptr::null_mut(),
            buffer.as_mut_ptr().cast(),
            &mut size,
        )
    };
    if read != ERROR_SUCCESS {
        return None;
    }
    let length = (size as usize / 2).saturating_sub(1);
    Some(String::from_utf16_lossy(&buffer[..length]))
        .filter(|shell| !shell.is_empty() && path_exists(shell))
}

/// The profiles found so far; Windows' paths compare without case.
#[derive(Default)]
struct Found {
    profiles: Vec<Profile>,
}

impl Found {
    /// Lists the program at `path` with `name`, `language` and `api` unless it is missing or listed already.
    fn add(&mut self, path: &str, name: &str, language: &str, api: Api) {
        if !path_exists(path) || self.find(path).is_some() {
            return;
        }
        self.push(path, name, language, api);
    }

    /// Lists `program` unless it is missing or listed already, named and typed by its file name.
    fn add_program(&mut self, program: &Program) {
        if path_exists(&program.path) && self.find(&program.path).is_none() {
            self.index(program);
        }
    }

    fn push(&mut self, path: &str, name: &str, language: &str, api: Api) {
        self.profiles.push(Profile {
            id: path.into(),
            name: name.into(),
            language: language.into(),
            program: Program {
                api,
                path: path.into(),
                args: Vec::new(),
            },
        });
    }

    /// The listed profile that starts the program at `path` with no arguments of its own (WSL distributions have some).
    fn find(&self, path: &str) -> Option<usize> {
        self.profiles.iter().position(|profile| {
            profile.program.args.is_empty() && profile.program.path.eq_ignore_ascii_case(path)
        })
    }

    /// The index of `program`'s profile, listed now if it is not yet (even when it is missing: a default is listed
    /// always).
    fn index(&mut self, program: &Program) -> usize {
        if let Some(index) = self.find(&program.path) {
            return index;
        }
        let stem = file_name(&program.path)
            .trim_end_matches(".exe")
            .to_string();
        let (name, language) = kind(&program.path)
            .map_or((stem.clone(), stem), |(name, language, _)| {
                (name.to_string(), language.to_string())
            });
        self.push(&program.path, &name, &language, program.api);
        self.profiles.len() - 1
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_probe_ends_at_its_limit_also_when_a_child_keeps_its_output_open() {
        // cmd exits at once; the ping it started in the background holds the output for about seven seconds.
        let started = Instant::now();
        let answer = ask_within(
            "cmd.exe",
            &["/d", "/c", "start /b ping -n 8 127.0.0.1 & exit 0"],
            &[],
            Duration::from_secs(1),
        );
        assert!(answer.is_none());
        assert!(
            started.elapsed() < Duration::from_secs(3),
            "{:?}",
            started.elapsed()
        );
    }

    #[test]
    fn one_powershell_and_cmd_are_listed_and_the_defaults_are_that_powershell() {
        let Discovered {
            profiles,
            execution,
            interactive,
        } = discover_quick();
        let powershells = profiles
            .iter()
            .filter(|profile| profile.program.api == Api::Powershell)
            .count();
        assert_eq!(powershells, 1, "{profiles:?}");
        assert_eq!(profiles[execution].program.api, Api::Powershell);
        assert_eq!(interactive, execution);
        assert!(
            profiles.iter().all(|profile| matches!(
                profile.name.as_str(),
                "PowerShell" | "Windows PowerShell" | "Command Prompt" | "Git Bash"
            )),
            "{profiles:?}"
        );
        assert!(
            profiles
                .iter()
                .any(|profile| profile.program.api == Api::Cmd),
            "{profiles:?}"
        );
        assert!(path_exists(&profiles[execution].program.path));
        assert!(path_exists(&profiles[interactive].program.path));
        let mut ids: Vec<String> = profiles
            .iter()
            .map(|profile| profile.id.to_lowercase())
            .collect();
        ids.sort();
        let count = ids.len();
        ids.dedup();
        assert_eq!(ids.len(), count, "{profiles:?}");
    }

    // #8842 as pi's powershell tool pins it, for Windows PowerShell 5.1, which the profiles list only where PowerShell 7
    // is missing (`MORE_SHELLS` off): it answers PowerShell 7's exit codes. `test/terminal-profiles.test.ts` runs the
    // whole table on the PowerShell listed.
    #[test]
    fn windows_powershell_answers_powershell_7s_exit_codes() {
        let program = program_of(windows_powershell(&Map::new()));
        let stderr_exit_0 = r#"cmd /c "echo progress 1>&2 & exit 0""#;
        let cases = [
            (format!("{stderr_exit_0} 2>&1 | Select-Object -Last 3"), 0),
            (format!("{stderr_exit_0} 2>&1"), 0),
            (r#"cmd /c "echo progress 1>&2 & exit 7""#.to_string(), 1),
            ("Write-Error failed".to_string(), 1),
            ("exit 5".to_string(), 5),
            ("return $(cmd /c exit 3)".to_string(), 1),
            ("Write-Output done `".to_string(), 1),
        ];
        for (command, expected) in cases {
            let config = super::super::command(&program, &command).unwrap();
            let status = Command::new(&config.program)
                .args(&config.args)
                .creation_flags(CREATE_NO_WINDOW)
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status()
                .unwrap();
            assert_eq!(
                (command.as_str(), status.code()),
                (command.as_str(), Some(expected))
            );
        }
    }

    #[test]
    fn a_terminal_without_a_profile_opens_the_listed_default() {
        let Discovered {
            profiles,
            interactive,
            ..
        } = discover_quick();
        // PowerShell 7 outside `PATH` (Program Files, the Store) counts here too.
        let none = Map::new();
        assert_eq!(
            default_interactive(&none).path,
            profiles[interactive].program.path
        );
    }

    #[test]
    fn programs_are_told_apart_by_their_file_name() {
        assert_eq!(
            kind(r"C:\Windows\System32\cmd.exe").map(|(_, language, _)| language),
            Some("cmd")
        );
        assert_eq!(
            kind(r"C:\Program Files\Git\bin\bash.exe").map(|(_, _, api)| api),
            Some(Api::Msys)
        );
        assert_eq!(kind(r"C:\Windows\System32\bash.exe"), None);
        assert_eq!(kind(r"C:\tools\nu.exe"), None);
    }
}
