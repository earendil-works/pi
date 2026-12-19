//! Terminal profiles: the shells and shell-like programs this machine has (`terminalProfiles`), each with the language
//! a command is written in, and how pi-env talks to it (its `api`), which no client sees. A client names one by its id
//! for commands (`exec` with `profile`) and for each terminal (`pty` with `profile`); its `api` decides how the program
//! starts: interactively in a terminal, or with one command and no person at it.
//!
//! What is found differs per system (`unix.rs`: bash and the user's `SHELL`; `windows.rs`: PowerShell, Command Prompt,
//! Git Bash, WSL distributions); both offer `discover_quick` and `default_interactive`, and Windows `discover_slow` for
//! what only a program started finds.

use crate::errors::Failure;
use crate::sys::{CommandTransport, SHELL_COMMAND_ENV_VAR, ShellConfig};
use serde_json::{Value, json};
use std::sync::{Arc, Condvar, Mutex};
use std::time::Duration;

#[cfg(unix)]
mod unix;
#[cfg(unix)]
pub use unix::{default_interactive, discover_quick};

#[cfg(windows)]
mod windows;
#[cfg(windows)]
pub use windows::{default_interactive, discover_quick, discover_slow};

/// How pi-env starts a profile's program and hands it a command.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Api {
    /// `<program> -c <command>`; in a terminal a login shell (`-` before its name) on Unix: sh, bash, zsh, fish, nu, ...
    Unix,
    /// PowerShell 7 (`pwsh`) and Windows PowerShell 5.1: `-NoProfile -NonInteractive -Command`, output in UTF-8.
    Powershell,
    /// Bash builds for Windows on the Cygwin runtime (Git Bash, MSYS2, Cygwin): the command in an environment
    /// variable, a login shell in a terminal (Windows only).
    Msys,
    /// A WSL distribution through `wsl.exe` (Windows only).
    Wsl,
    /// `cmd.exe`, the command line passed as it is (Windows only).
    Cmd,
}

impl Api {
    fn name(self) -> &'static str {
        match self {
            Api::Unix => "unix",
            Api::Powershell => "powershell",
            Api::Msys => "msys",
            Api::Wsl => "wsl",
            Api::Cmd => "cmd",
        }
    }

    fn parse(name: &str) -> Option<Api> {
        [Api::Unix, Api::Powershell, Api::Msys, Api::Wsl, Api::Cmd]
            .into_iter()
            .find(|api| api.name() == name)
    }
}

/// The program a profile starts and how to talk to it: the daemon's own, never sent to a client.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Program {
    pub api: Api,
    pub path: String,
    /// Arguments before those the api adds, such as a WSL distribution's `-d <name>`.
    pub args: Vec<String>,
}

/// One profile as `terminalProfiles` lists it.
#[derive(Clone, Debug)]
pub struct Profile {
    /// Stable across lists: the program's path, or `wsl:<distribution>`.
    pub id: String,
    /// What a person reads in a menu: `bash`, `PowerShell`, `Git Bash`, `Ubuntu (WSL)`; unique on the machine
    /// (`unique_names`).
    pub name: String,
    /// What a command is written in: `sh`, `bash`, `zsh`, `fish`, `nu`, `ksh`, `csh`, `pwsh` (PowerShell 7),
    /// `powershell` (Windows PowerShell 5.1), `cmd`, or another shell's program name.
    pub language: String,
    pub program: Program,
}

/// What a lookup found: the profiles, and which of them commands and terminals use when the client names none (both
/// chosen by the quick phase, so they never change when the slow probes add to the list).
#[derive(Clone)]
pub struct Discovered {
    pub profiles: Vec<Profile>,
    /// Index of the profile commands run in by default.
    pub execution: usize,
    /// Index of the profile a terminal opens by default.
    pub interactive: usize,
}

/// The profiles this process found and its answer to `terminalProfiles`, shared by every session of it (`pi-env agent`
/// serves many).
struct Found {
    discovered: Discovered,
    answer: Value,
}

/// What this process knows: the last list published and the last lookup started (a refresh starts a new one; an older
/// one's late result is dropped).
#[derive(Default)]
struct State {
    published: Option<Snapshot>,
    started: u64,
}

/// A list as one moment knows it: the list, whether its lookup is complete, and which lookup it is.
#[derive(Clone)]
struct Snapshot {
    found: Arc<Found>,
    complete: bool,
    lookup: u64,
}

static STATE: Mutex<State> = Mutex::new(State {
    published: None,
    started: 0,
});
static CHANGED: Condvar = Condvar::new();

/// How long a request waits for the slow probes (`terminalProfiles` with `complete`, an id not found yet): a little more
/// than the longest probe's bound.
const COMPLETE_WAIT: Duration = Duration::from_secs(15);

/// Starts the lookup on a thread of its own, so the first `terminalProfiles` finds the list ready.
pub fn warm() {
    let _ = std::thread::Builder::new().spawn(|| found(false));
}

/// The answer to `terminalProfiles`: `{ profiles, execution, interactive, complete }`, the two defaults profile ids. The
/// lookup runs once per process, in two phases (`discover_quick`, then on Windows `discover_slow` adding what it finds),
/// and its result is kept; `refresh` starts it again (a shell installed since). Without `complete`, it answers what is
/// known now, `complete: false` while the slow probes run; with it, once they ended (at most `COMPLETE_WAIT`).
pub fn list(refresh: bool, complete: bool) -> Value {
    let now = found(refresh);
    let known = if complete { wait_complete() } else { now };
    let mut answer = known.found.answer.clone();
    answer["complete"] = json!(known.complete);
    answer
}

/// The program commands run in when a request names no profile: the profile the quick phase chose (`execution`).
pub fn execution() -> Program {
    let discovered = &found(false).found.discovered;
    discovered.profiles[discovered.execution].program.clone()
}

/// What this process knows now and whether its lookup is complete, read together: looked up when nothing was yet or
/// `refresh` asks; a caller while the first lookup's quick phase runs waits for it.
fn found(refresh: bool) -> Snapshot {
    let lookup = {
        let mut state = STATE.lock().unwrap();
        if !refresh && state.started > 0 {
            let state = CHANGED
                .wait_while(state, |state| state.published.is_none())
                .unwrap();
            return state.published.clone().unwrap();
        }
        state.started += 1;
        state.started
    };
    look_up(lookup)
}

/// Looks the profiles up again for a request whose id lookup `searched` lacked, unless a lookup started after that one
/// already (another request's miss, a client's refresh): requests missing at once share one lookup.
fn look_again(searched: u64) {
    // Two statements: the lock is released before the lookup, whose publish takes it.
    let lookup = next_lookup(&mut STATE.lock().unwrap(), searched);
    if let Some(lookup) = lookup {
        look_up(lookup);
    }
}

/// The number of a new lookup after lookup `searched`, counted in `state`: none when one started after it already.
fn next_lookup(state: &mut State, searched: u64) -> Option<u64> {
    if state.started > searched {
        return None;
    }
    state.started += 1;
    Some(state.started)
}

/// Runs lookup `lookup`: its quick phase in the caller (file checks, milliseconds, never under the lock), on Windows its
/// slow probes on a thread of their own; what is known once the quick phase published.
fn look_up(lookup: u64) -> Snapshot {
    let discovered = discover_quick();
    // Only Windows has probes that start programs; elsewhere the quick phase is the whole lookup.
    #[cfg(unix)]
    return publish(lookup, discovered, true);
    #[cfg(windows)]
    {
        let quick = publish(lookup, discovered.clone(), false);
        let _ = std::thread::Builder::new().spawn(move || {
            let mut discovered = discovered;
            add_new(&mut discovered.profiles, discover_slow());
            publish(lookup, discovered, true);
        });
        quick
    }
}

/// Publishes `discovered` as lookup `lookup`'s result, unless a later lookup published already; the list now known.
fn publish(lookup: u64, mut discovered: Discovered, complete: bool) -> Snapshot {
    unique_names(&mut discovered.profiles);
    let answer = answer(&discovered);
    let fresh = Snapshot {
        found: Arc::new(Found { discovered, answer }),
        complete,
        lookup,
    };
    let mut state = STATE.lock().unwrap();
    if let Some(kept) = state.published.as_ref().filter(|kept| kept.lookup > lookup) {
        return kept.clone();
    }
    state.published = Some(fresh.clone());
    CHANGED.notify_all();
    fresh
}

/// The list once the current lookup is complete (the last one started published its slow probes), or as it is after
/// `COMPLETE_WAIT` (then not complete).
fn wait_complete() -> Snapshot {
    let state = STATE.lock().unwrap();
    let (state, _) = CHANGED
        .wait_timeout_while(state, COMPLETE_WAIT, |state| {
            !state
                .published
                .as_ref()
                .is_some_and(|kept| kept.complete && kept.lookup == state.started)
        })
        .unwrap();
    let kept = state.published.clone().unwrap();
    Snapshot {
        complete: kept.complete && kept.lookup == state.started,
        ..kept
    }
}

/// Adds the profiles of `extra` whose program and arguments no profile of `profiles` has.
// Only Windows has slow probes to add; the test runs everywhere.
#[cfg_attr(unix, allow(dead_code))]
fn add_new(profiles: &mut Vec<Profile>, extra: Vec<Profile>) {
    for profile in extra {
        let known = profiles.iter().any(|listed| {
            listed.id.eq_ignore_ascii_case(&profile.id)
                || (listed.program.args == profile.program.args
                    && listed
                        .program
                        .path
                        .eq_ignore_ascii_case(&profile.program.path))
        });
        if !known {
            profiles.push(profile);
        }
    }
}

/// Makes the names of `profiles` unique, so a person tells two apart by name alone: a name two programs share (bash in
/// `/bin` and Homebrew's, Git Bash installed twice) gets its program's folder after it.
fn unique_names(profiles: &mut [Profile]) {
    let shared: Vec<bool> = profiles
        .iter()
        .map(|profile| {
            profiles
                .iter()
                .filter(|other| other.name == profile.name)
                .count()
                > 1
        })
        .collect();
    for (profile, shared) in profiles.iter_mut().zip(shared) {
        if shared {
            let path = &profile.program.path;
            let folder = path
                .rsplit_once(['/', '\\'])
                .map_or(path.as_str(), |(folder, _)| folder);
            profile.name = format!("{} ({folder})", profile.name);
        }
    }
}

fn answer(discovered: &Discovered) -> Value {
    let Discovered {
        profiles,
        execution,
        interactive,
    } = discovered;
    json!({
        "execution": profiles[*execution].id,
        "interactive": profiles[*interactive].id,
        "profiles": profiles.iter().map(Profile::to_json).collect::<Vec<_>>(),
    })
}

impl Profile {
    /// What a client sees of a profile: its id, its name and its language. How it starts (`program`) is the daemon's
    /// alone.
    fn to_json(&self) -> Value {
        json!({ "id": self.id, "name": self.name, "language": self.language })
    }
}

/// The program of the request's `profile`, a profile id (wire input): `None` when absent. An id not listed yet, or whose
/// program is gone since the lookup, waits for the slow probes, then for one more lookup (a shell installed or removed
/// since the daemon started; requests missing at once share it), then is refused with `shell_unavailable`.
pub fn from_json(json: &Value) -> Result<Option<Program>, Failure> {
    let id = match &json["profile"] {
        Value::Null => return Ok(None),
        Value::String(id) if !id.is_empty() => id,
        _ => return Err(Failure::new("EINVAL", "profile must be a profile id")),
    };
    let find = |found: &Found| {
        found
            .discovered
            .profiles
            .iter()
            .find(|profile| profile.id == *id && crate::sys::path_exists(&profile.program.path))
            .map(|profile| profile.program.clone())
    };
    let now = found(false);
    let program = find(&now.found).or_else(|| {
        let searched = if now.complete { now } else { wait_complete() };
        find(&searched.found).or_else(|| {
            look_again(searched.lookup);
            find(&wait_complete().found)
        })
    });
    program.map(Some).ok_or_else(|| {
        Failure::new(
            "shell_unavailable",
            format!("No terminal profile {id} on this machine"),
        )
    })
}

/// `program` as the daemon hands it to a kept terminal's holder, a process of its own that does no lookup: the
/// request's field `program`, never a client's.
pub fn holder_json(program: &Program) -> Value {
    json!({ "api": program.api.name(), "path": program.path, "args": program.args })
}

/// The program a holder's request names (`holder_json`), from its daemon: `None` when absent.
pub fn from_holder_json(json: &Value) -> Result<Option<Program>, Failure> {
    let program = &json["program"];
    if program.is_null() {
        return Ok(None);
    }
    let invalid = || Failure::new("EINVAL", "the holder's program is malformed");
    let api = program["api"]
        .as_str()
        .and_then(Api::parse)
        .ok_or_else(invalid)?;
    let path = program["path"].as_str().ok_or_else(invalid)?.to_string();
    let args = program["args"]
        .as_array()
        .and_then(|items| {
            items
                .iter()
                .map(|item| item.as_str().map(str::to_string))
                .collect()
        })
        .ok_or_else(invalid)?;
    Ok(Some(Program { api, path, args }))
}

/// Ahead of every PowerShell command, for output a program reads: UTF-8 whatever the console's code page (as pi's
/// `powershell` tool does). Beyond pi's tool, and never changing an exit code: no progress bars (`Invoke-WebRequest`'s
/// would fill the output), and plain text, no color codes, in PowerShell 7.2+'s errors and formatting (`$PSStyle`,
/// absent before 7.2 and in Windows PowerShell).
const POWERSHELL_PREFIX: &str = "try { [Console]::OutputEncoding=[System.Text.Encoding]::UTF8 } catch {}\n\
$ProgressPreference = 'SilentlyContinue'\n\
if ($PSStyle) { $PSStyle.OutputRendering = 'PlainText' }\n";

/// After a Windows PowerShell 5.1 command, as pi's `powershell` tool adds it (#8842), so both PowerShells answer the exit
/// codes PowerShell 7 answers: 5.1 turns a program's redirected stderr into error records and sets `$?` to false, so
/// `git push 2>&1 | Select-Object -Last 3` exits 1 although git exited 0. Exit 0 when the last statement succeeded, or
/// when its only failure is such a record and the program exited 0; else 1, as `-Command` does. A program's own code is
/// not answered (`-Command`'s rule, PowerShell 7's too): a code read from `$LASTEXITCODE` may be an earlier program's. A
/// command's own `exit` leaves before this. The lone `;` keeps an unfinished last statement, such as `Get-ChildItem |`,
/// a parse error instead of continuing into the suffix.
const WINDOWS_POWERSHELL_EXIT: &str = "\n;\nif ($?) { exit 0 }\n\
if (($LASTEXITCODE -eq 0) -and (\"$($Error[0].FullyQualifiedErrorId)\" -like \"NativeCommandError*\")) { exit 0 }\n\
exit 1";

/// PowerShell's arguments before the command: no profile, no prompt, scripts allowed.
const POWERSHELL_ARGS: [&str; 4] = [
    "-NoProfile",
    "-NonInteractive",
    "-ExecutionPolicy",
    "Bypass",
];

/// The longest command line Windows starts a program with (`CreateProcessW`), in UTF-16 units, less a margin.
const COMMAND_LINE_MAX: usize = 32_000;

/// pwsh spends ~25 ms of every start on telemetry, and every command starts one.
const POWERSHELL_DEFAULTS: &[(&str, &str)] = &[("POWERSHELL_TELEMETRY_OPTOUT", "1")];

/// How `exec` runs `command` in `program`; `shell_unavailable` when the program is not there, `spawn_error` for a command
/// its shell can't take whole (a PowerShell one too long for a command line, a cmd one of several lines).
pub fn command(program: &Program, command: &str) -> Result<ShellConfig, Failure> {
    if !crate::sys::path_exists(&program.path) {
        return Err(Failure::new(
            "shell_unavailable",
            format!("Shell not found: {}", program.path),
        ));
    }
    let mut args = program.args.clone();
    let mut defaults: &'static [(&'static str, &'static str)] = &[];
    let transport = match program.api {
        Api::Unix => {
            args.extend(["-c".into(), command.into()]);
            CommandTransport::Argv
        }
        Api::Powershell => {
            // Windows PowerShell 5.1 needs its exit line (see it); a final backtick would continue the command's last line
            // into it: such a command goes unchanged.
            let suffix = if is_windows_powershell(&program.path) && !command.ends_with('`') {
                WINDOWS_POWERSHELL_EXIT
            } else {
                ""
            };
            let script = format!("{POWERSHELL_PREFIX}{command}{suffix}");
            args.extend(POWERSHELL_ARGS.map(String::from));
            args.push("-Command".into());
            // Only `-Command` answers the exit codes pi's tool pins: a script file or stdin answers others (a top-level
            // `return`, an unfinished statement), so a command too long for a command line is refused, as in pi's tool.
            if !fits_command_line(&program.path, &args, &script) {
                return Err(Failure::new(
                    "spawn_error",
                    format!(
                        "The command is too long for PowerShell ({} characters; a Windows command line takes about {COMMAND_LINE_MAX}): split it, or write it to a script file and run that",
                        command.chars().count()
                    ),
                ));
            }
            args.push(script);
            defaults = POWERSHELL_DEFAULTS;
            CommandTransport::Argv
        }
        Api::Msys => {
            args.extend(["-c".into(), env_command_runner()]);
            CommandTransport::Env(command.into())
        }
        Api::Wsl => {
            args.extend(["--exec", "bash", "-c", command].map(String::from));
            CommandTransport::Argv
        }
        // `/s` keeps the quotes around the command from being taken apart: cmd runs what is between them as written. It
        // runs one line: a line break would end the command there, the rest silently dropped.
        Api::Cmd => {
            let line = command.trim_end_matches(['\r', '\n']);
            if line.contains(['\r', '\n']) {
                return Err(Failure::new(
                    "spawn_error",
                    "cmd runs one command line: join the commands with & or && instead of line breaks",
                ));
            }
            CommandTransport::Verbatim(format!("/d /s /c \"{line}\""))
        }
    };
    Ok(ShellConfig {
        program: program.path.clone(),
        args,
        transport,
        defaults,
    })
}

/// Whether `path` is Windows PowerShell 5.1 (`powershell.exe`), not PowerShell 7 (`pwsh`).
fn is_windows_powershell(path: &str) -> bool {
    file_name(path).eq_ignore_ascii_case("powershell.exe")
}

/// Whether `program` with `args` and then `last` fits a Windows command line, each argument counted as libuv may quote
/// it at most (every `"` and `\\` escaped, quotes around it). The same bound everywhere: Linux takes one argument of
/// 128 KiB at most, so it holds there too.
fn fits_command_line(program: &str, args: &[String], last: &str) -> bool {
    let quoted = |text: &str| {
        text.encode_utf16().count() + text.chars().filter(|c| matches!(c, '"' | '\\')).count() + 3
    };
    let length = quoted(program) + args.iter().map(|arg| quoted(arg)).sum::<usize>() + quoted(last);
    length <= COMMAND_LINE_MAX
}

/// The last component of `path`, split at either separator.
fn file_name(path: &str) -> &str {
    path.rsplit(['/', '\\']).next().unwrap_or(path)
}

/// pi's `WINDOWS_ENV_COMMAND_RUNNER` for bash on the Cygwin runtime, which cuts quoted arguments after about 8 KB and
/// splits unquoted ones at newlines (#12704): the command comes in `SHELL_COMMAND_ENV_VAR`, which arrives whole or not
/// at all. The runner drops the variable before the command runs, so child processes do not inherit it, and fails if it
/// is missing. The `unset` shares the command's first line, so `$LINENO` and error line numbers match `bash -c`; `--`
/// keeps a command that starts with `-` from being read as an option of `eval`.
fn env_command_runner() -> String {
    let name = SHELL_COMMAND_ENV_VAR;
    format!(
        ": \"${{{name}?pi: the command was not passed in {name}}}\"; eval -- \"unset {name}; ${name}\""
    )
}

/// How a terminal starts a profile's program: the program, its arguments, its `argv[0]` (Unix) and variables set for it.
pub struct Start {
    pub program: String,
    pub args: Vec<String>,
    /// `-<name>`, which makes a Unix shell a login shell, as `login` starts it.
    #[cfg_attr(windows, allow(dead_code))]
    pub arg0: Option<String>,
    /// Added to the terminal's environment.
    #[cfg_attr(unix, allow(dead_code))]
    pub env: &'static [(&'static str, &'static str)],
}

/// How a terminal starts `program`, matching what a person gets on Unix: a login shell that reads its startup files.
pub fn interactive(program: &Program) -> Start {
    let mut start = Start {
        program: program.path.clone(),
        args: program.args.clone(),
        arg0: None,
        env: &[],
    };
    if cfg!(unix) {
        start.arg0 = Some(format!("-{}", file_name(&program.path)));
    } else if program.api == Api::Msys {
        // A login shell reads /etc/profile, which would change to the home folder without CHERE_INVOKING.
        start.args.extend(["--login".into(), "-i".into()]);
        start.env = &[("CHERE_INVOKING", "1")];
    }
    start
}

#[cfg(test)]
mod tests {
    use super::*;

    fn program(api: Api, path: &str) -> Program {
        Program {
            api,
            path: path.into(),
            args: Vec::new(),
        }
    }

    #[test]
    fn a_profile_is_named_by_its_id_and_the_list_shows_no_api() {
        let listed = list(false, true);
        let first = &listed["profiles"][0];
        let mut fields: Vec<&String> = first.as_object().unwrap().keys().collect();
        fields.sort();
        assert_eq!(fields, ["id", "language", "name"]);
        let id = first["id"].as_str().unwrap();
        assert!(from_json(&json!({ "profile": id })).unwrap().is_some());
        assert!(from_json(&json!({})).unwrap().is_none());
    }

    #[test]
    fn a_profile_the_machine_lacks_is_an_unavailable_shell_and_a_malformed_one_invalid() {
        let unknown = from_json(&json!({ "profile": "/no/such/shell" })).unwrap_err();
        assert_eq!(unknown.code, "shell_unavailable");
        let malformed =
            from_json(&json!({ "profile": { "api": "unix", "path": "/bin/sh" } })).unwrap_err();
        assert_eq!(malformed.code, "EINVAL");
    }

    #[test]
    fn names_two_programs_share_get_their_folders() {
        let profile = |name: &str, path: &str| Profile {
            id: path.into(),
            name: name.into(),
            language: "bash".into(),
            program: program(Api::Unix, path),
        };
        let mut profiles = vec![
            profile("bash", "/bin/bash"),
            profile("bash", "/opt/homebrew/bin/bash"),
            profile("zsh", "/bin/zsh"),
        ];
        unique_names(&mut profiles);
        let names: Vec<&str> = profiles
            .iter()
            .map(|profile| profile.name.as_str())
            .collect();
        assert_eq!(names, ["bash (/bin)", "bash (/opt/homebrew/bin)", "zsh"]);
    }

    #[test]
    fn requests_missing_an_id_at_once_share_one_lookup() {
        let mut state = State {
            started: 3,
            ..State::default()
        };
        // The first miss of lookup 3 starts lookup 4; another miss of lookup 3 finds it started and waits for it.
        assert_eq!(next_lookup(&mut state, 3), Some(4));
        assert_eq!(next_lookup(&mut state, 3), None);
        // A miss of lookup 4 itself (a shell installed since) looks again.
        assert_eq!(next_lookup(&mut state, 4), Some(5));
    }

    #[test]
    fn a_holder_gets_the_program_itself() {
        let program = program(Api::Msys, "C:/Git/bin/bash.exe");
        let json = json!({ "program": holder_json(&program) });
        assert_eq!(from_holder_json(&json).unwrap(), Some(program));
    }

    #[test]
    fn a_missing_program_is_an_unavailable_shell() {
        let missing = program(Api::Unix, "/no/such/shell");
        let failure = command(&missing, "true").err().unwrap();
        assert_eq!(failure.code, "shell_unavailable");
    }

    #[test]
    fn each_api_hands_the_command_over_its_own_way() {
        let existing = std::env::current_exe()
            .unwrap()
            .to_string_lossy()
            .into_owned();
        let unix = command(&program(Api::Unix, &existing), "echo hi").unwrap();
        assert_eq!(unix.args, ["-c", "echo hi"]);
        let powershell = command(&program(Api::Powershell, &existing), "Get-Date").unwrap();
        assert_eq!(powershell.args[..4], POWERSHELL_ARGS);
        assert_eq!(powershell.args[4], "-Command");
        assert_eq!(powershell.args[5], format!("{POWERSHELL_PREFIX}Get-Date"));
        assert_eq!(powershell.defaults, POWERSHELL_DEFAULTS);
        // #12704: the Cygwin runtime of Windows bash cuts quoted arguments after about 8 KB: an environment variable.
        let msys = command(&program(Api::Msys, &existing), "echo hi").unwrap();
        assert!(matches!(msys.transport, CommandTransport::Env(command) if command == "echo hi"));
        assert_eq!(
            msys.args,
            [
                "-c",
                ": \"${PI_BASH_COMMAND?pi: the command was not passed in PI_BASH_COMMAND}\"; eval -- \"unset PI_BASH_COMMAND; $PI_BASH_COMMAND\""
            ]
        );
    }

    #[test]
    fn only_windows_powershell_gets_the_exit_line_and_never_after_a_backtick() {
        assert!(is_windows_powershell(
            r"C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe"
        ));
        assert!(!is_windows_powershell(
            r"C:\Program Files\PowerShell\7\pwsh.exe"
        ));
        let existing = std::env::current_exe()
            .unwrap()
            .to_string_lossy()
            .into_owned();
        let config = command(&program(Api::Powershell, &existing), "Get-Date `").unwrap();
        assert_eq!(config.args[5], format!("{POWERSHELL_PREFIX}Get-Date `"));
    }

    #[test]
    fn a_command_its_shell_cant_take_whole_is_refused() {
        let existing = std::env::current_exe()
            .unwrap()
            .to_string_lossy()
            .into_owned();
        let long = format!("$x = '{}'", "a".repeat(40_000));
        let refused = command(&program(Api::Powershell, &existing), &long)
            .err()
            .unwrap();
        assert_eq!(refused.code, "spawn_error");
        let lines = command(&program(Api::Cmd, &existing), "echo a\r\necho b")
            .err()
            .unwrap();
        assert_eq!(lines.code, "spawn_error");
        let one = command(&program(Api::Cmd, &existing), "echo a & echo b\r\n").unwrap();
        assert!(
            matches!(one.transport, CommandTransport::Verbatim(line) if line == "/d /s /c \"echo a & echo b\"")
        );
    }

    #[test]
    fn the_slow_probes_add_only_what_the_quick_phase_lacks() {
        let profile = |id: &str, path: &str| Profile {
            id: id.into(),
            name: id.into(),
            language: "bash".into(),
            program: program(Api::Msys, path),
        };
        let mut profiles = vec![profile("C:\\Git\\bin\\bash.exe", "C:\\Git\\bin\\bash.exe")];
        add_new(
            &mut profiles,
            vec![
                profile("c:\\git\\bin\\bash.exe", "c:\\git\\bin\\bash.exe"),
                profile("D:\\Git\\bin\\bash.exe", "D:\\Git\\bin\\bash.exe"),
            ],
        );
        let ids: Vec<&str> = profiles.iter().map(|profile| profile.id.as_str()).collect();
        assert_eq!(ids, ["C:\\Git\\bin\\bash.exe", "D:\\Git\\bin\\bash.exe"]);
    }

    #[test]
    fn a_complete_list_says_so_and_the_quick_one_answers_at_once() {
        let quick = list(false, false);
        assert!(quick["complete"].is_boolean());
        let complete = list(false, true);
        assert_eq!(complete["complete"], true);
        assert_eq!(
            complete["execution"], quick["execution"],
            "the default doesn't change"
        );
    }

    #[cfg(unix)]
    #[test]
    fn a_unix_terminal_starts_a_login_shell() {
        let start = interactive(&program(Api::Unix, "/bin/zsh"));
        assert_eq!(start.arg0.as_deref(), Some("-zsh"));
        assert!(start.args.is_empty());
    }

    #[cfg(windows)]
    #[test]
    fn a_bash_build_for_windows_starts_as_a_login_shell_in_its_folder() {
        let start = interactive(&program(Api::Msys, r"C:\Program Files\Git\bin\bash.exe"));
        assert_eq!(start.args, ["--login", "-i"]);
        assert_eq!(start.env, &[("CHERE_INVOKING", "1")]);
        let start = interactive(&program(
            Api::Powershell,
            r"C:\Program Files\PowerShell\7\pwsh.exe",
        ));
        assert!(start.args.is_empty() && start.env.is_empty());
    }
}
