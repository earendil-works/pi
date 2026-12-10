//! The user service that keeps `pi-env agent` running: a systemd user unit on Linux, a LaunchAgent on macOS, a
//! scheduled task at logon on Windows, a Termux:Boot script on Android; `none` where none of these exists, with
//! instructions to start the agent another way. Windows and Termux are not validated yet (docs/agent.md).

use super::state::{ServiceRecord, State};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

/// The service `install` set up, and what the owner should know about it.
pub struct Installed {
    pub record: ServiceRecord,
    pub notes: Vec<String>,
    /// systemd: whether lingering is on, so the agent runs without a login; `None` elsewhere.
    pub linger: Option<bool>,
}

/// The kinds `install` reports.
pub const NONE: &str = "none";
#[cfg(target_os = "linux")]
const SYSTEMD: &str = "systemd-user";
#[cfg(target_os = "macos")]
const LAUNCHD: &str = "launchd";
#[cfg(windows)]
const SCHTASKS: &str = "schtasks";
#[cfg(target_os = "android")]
const TERMUX: &str = "termux";

/// Install and start the service running `<data>/bin/pi-env agent` (with `--state DIR` when one was given), replacing
/// one of the same name.
/// `name` is its label, unit, task or script name (default `dev.pi.env` for launchd, else `pi-env`).
pub fn install(state: &State, name: Option<&str>) -> Result<Installed, String> {
    platform::install(state, name)
}

/// Stop the service, so its binary can be replaced; it is started again by `install`. `none` has no service to stop
/// (`stop_agent` stops its process). Fails when the service still reports running.
pub fn stop(state: &State, record: &ServiceRecord) -> Result<(), String> {
    if record.kind == NONE {
        return Ok(());
    }
    platform::stop(state, record)?;
    // Service managers may take a moment to report the stop.
    let deadline = Instant::now() + STOP_TIMEOUT;
    while platform::status(state, record) == "running" {
        if Instant::now() >= deadline {
            return Err(format!(
                "the service {} did not stop: stop it, then run this command again",
                record.name
            ));
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    Ok(())
}

/// How long a stopping agent or service may take.
const STOP_TIMEOUT: Duration = Duration::from_secs(5);

/// Stop and remove the service.
pub fn uninstall(state: &State, record: &ServiceRecord) -> Result<(), String> {
    match record.kind.as_str() {
        NONE => stop_process(state),
        _ => platform::uninstall(state, record),
    }
}

/// `running`, `stopped`, `not_installed` or `unknown`.
pub fn status(state: &State, record: &ServiceRecord) -> &'static str {
    match record.kind.as_str() {
        NONE => process_status(state),
        _ => platform::status(state, record),
    }
}

/// `running`, `stopped` or `unknown`, by the agent process `status.json` names.
fn process_status(state: &State) -> &'static str {
    match agent_process(state) {
        AgentProcess::Running(_) => "running",
        AgentProcess::Unknown(_) => "unknown",
        AgentProcess::None => "stopped",
    }
}

/// The agent process a state's `status.json` names, as far as the system lets it be told.
pub enum AgentProcess {
    /// None runs: no pid, one that reported its stop, or one that is gone or now belongs to another program.
    None,
    /// The agent runs as this pid: the process runs the executable the agent reported (an agent too old to report one:
    /// the state's installed binary).
    Running(u32),
    /// A process runs as this pid whose program cannot be told apart from the agent's: its executable cannot be read,
    /// or an agent too old to report its executable may have been started from another `pi-env` binary.
    Unknown(u32),
}

/// The agent process running with this state. A pid of `status.json` is trusted only when the process at it runs the
/// agent's executable: after the agent exited the pid may belong to any program.
pub fn agent_process(state: &State) -> AgentProcess {
    let Some(status) = state.status() else {
        return AgentProcess::None;
    };
    let Some(pid) = status["pid"].as_u64().map(|pid| pid as u32) else {
        return AgentProcess::None;
    };
    if status["relay"] == "stopped" || pid == std::process::id() || !crate::sys::process_alive(pid)
    {
        return AgentProcess::None;
    }
    let reported = status["executable"].as_str().map(PathBuf::from);
    match crate::sys::process_executable(pid) {
        None => AgentProcess::Unknown(pid),
        Some(actual) if same_file(&actual, reported.as_deref().unwrap_or(&state.binary())) => {
            AgentProcess::Running(pid)
        }
        Some(actual)
            if reported.is_none()
                && actual
                    .file_name()
                    .is_some_and(|name| name.to_string_lossy().starts_with("pi-env")) =>
        {
            AgentProcess::Unknown(pid)
        }
        Some(_) => AgentProcess::None,
    }
}

/// Whether two paths name one file; paths that cannot be resolved compare as they are.
fn same_file(a: &Path, b: &Path) -> bool {
    match (a.canonicalize(), b.canonicalize()) {
        (Ok(a), Ok(b)) => a == b,
        _ => a == b,
    }
}

/// Stop the service (if `record` names one) and the agent process running with this state, and wait up to 5 seconds
/// for it to exit; returns the pid of the agent that ran. Fails, leaving the agent as it is, when the process
/// `status.json` names cannot be told apart from the agent, and when the service or the agent did not stop.
pub fn stop_agent(state: &State, record: Option<&ServiceRecord>) -> Result<Option<u32>, String> {
    let running = match agent_process(state) {
        AgentProcess::Unknown(pid) => return Err(unknown_process(state, pid)),
        AgentProcess::Running(pid) => Some(pid),
        AgentProcess::None => None,
    };
    if let Some(record) = record {
        stop(state, record)?;
    }
    stop_process(state)?;
    Ok(running)
}

/// Stop the agent process running with this state (SIGTERM; Windows: end it) and wait up to 5 seconds for it to exit.
fn stop_process(state: &State) -> Result<(), String> {
    let pid = match agent_process(state) {
        AgentProcess::None => return Ok(()),
        AgentProcess::Unknown(pid) => return Err(unknown_process(state, pid)),
        AgentProcess::Running(pid) => pid,
    };
    crate::sys::terminate(pid);
    let deadline = Instant::now() + STOP_TIMEOUT;
    while crate::sys::process_alive(pid) {
        if Instant::now() >= deadline {
            return Err(format!(
                "the agent (pid {pid}) did not stop: stop it, then run this command again"
            ));
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    Ok(())
}

fn unknown_process(state: &State, pid: u32) -> String {
    format!(
        "process {pid}, which {} names, may be an agent of this state, and its program cannot be told: \
         stop it, or remove that file if it is no agent, then run this command again",
        state.state_path("status.json").display()
    )
}

/// Instructions for `install --no-service`.
pub fn skipped_notes(state: &State) -> Vec<String> {
    vec![format!(
        "The service was skipped (--no-service). Start the agent with: {}",
        start_command(state)
    )]
}

/// The command that starts the agent in the background from a shell, outliving it (POSIX: `nohup`).
pub fn start_command(state: &State) -> String {
    let command = agent_command(state);
    if cfg!(windows) {
        return command;
    }
    format!("nohup {command} >/dev/null 2>&1 &")
}

/// The command line that starts the agent as the service would, for a shell: through `env` with the variables a
/// service is given (`variables`).
fn agent_command(state: &State) -> String {
    let mut words: Vec<String> = variables(state)
        .iter()
        .map(|(name, value)| quote(&format!("{name}={value}")))
        .collect();
    if !words.is_empty() {
        words.insert(0, "env".into());
    }
    words.push(quote(&state.binary().to_string_lossy()));
    words.extend(state.agent_args().iter().map(|arg| quote(arg)));
    words.join(" ")
}

/// The variables that placed the agent's directories (`paths::this_machine_variables`), which a service starts
/// without; none with `--state DIR`.
fn variables(state: &State) -> Vec<(&'static str, String)> {
    match state.given {
        Some(_) => Vec::new(),
        None => crate::paths::this_machine_variables(),
    }
}

/// A word for the shell: as it is when plain, else quoted (single quotes on POSIX, double quotes on Windows).
fn quote(text: &str) -> String {
    let plain = if cfg!(windows) {
        "\\/._-+:@"
    } else {
        "/._-+:@="
    };
    if !text.is_empty()
        && text
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || plain.as_bytes().contains(&byte))
    {
        return text.to_string();
    }
    if cfg!(windows) {
        return format!("\"{text}\"");
    }
    format!("'{}'", text.replace('\'', "'\\''"))
}

/// Run a command; its stdout, or an error with its stderr. (Termux needs no service manager.)
#[cfg(not(target_os = "android"))]
fn run(program: &str, args: &[&str]) -> Result<String, String> {
    let output = Command::new(program)
        .args(args)
        .stdin(Stdio::null())
        .output()
        .map_err(|error| format!("{program}: {error}"))?;
    if output.status.success() {
        Ok(String::from_utf8_lossy(&output.stdout).into_owned())
    } else {
        Err(format!(
            "{program} {}: {}{}",
            args.join(" "),
            String::from_utf8_lossy(&output.stderr).trim(),
            String::from_utf8_lossy(&output.stdout).trim()
        ))
    }
}

fn write(path: &Path, text: &[u8]) -> Result<(), String> {
    super::state::write_atomic(path, text, false)
        .map_err(|error| format!("{}: {error}", path.display()))
}

#[cfg(target_os = "macos")]
mod platform {
    //! A LaunchAgent in `~/Library/LaunchAgents`, loaded into the user's GUI domain (or the user domain without a
    //! GUI session, as over SSH).

    use super::*;

    const DEFAULT_LABEL: &str = "dev.pi.env";

    pub fn install(state: &State, name: Option<&str>) -> Result<Installed, String> {
        let label = name.unwrap_or(DEFAULT_LABEL).to_string();
        let plist = plist_path(&label);
        let arguments: String = std::iter::once(state.binary().to_string_lossy().into_owned())
            .chain(state.agent_args())
            .map(|argument| format!("\t\t<string>{}</string>\n", escape(&argument)))
            .collect();
        let text = format!(
            "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n\
             <!DOCTYPE plist PUBLIC \"-//Apple//DTD PLIST 1.0//EN\" \"http://www.apple.com/DTDs/PropertyList-1.0.dtd\">\n\
             <plist version=\"1.0\">\n<dict>\n\
             \t<key>Label</key>\n\t<string>{}</string>\n\
             \t<key>ProgramArguments</key>\n\t<array>\n{arguments}\t</array>\n\
             \t<key>RunAtLoad</key>\n\t<true/>\n\
             \t<key>KeepAlive</key>\n\t<true/>\n\
             \t<key>ThrottleInterval</key>\n\t<integer>5</integer>\n\
             </dict>\n</plist>\n",
            escape(&label)
        );
        write(&plist, text.as_bytes())?;
        let record = ServiceRecord {
            kind: LAUNCHD.into(),
            name: label,
        };
        bootout(&record.name);
        bootstrap(&plist)?;
        Ok(Installed {
            record,
            notes: Vec::new(),
            linger: None,
        })
    }

    pub fn stop(_state: &State, record: &ServiceRecord) -> Result<(), String> {
        bootout(&record.name);
        Ok(())
    }

    pub fn uninstall(_state: &State, record: &ServiceRecord) -> Result<(), String> {
        bootout(&record.name);
        match std::fs::remove_file(plist_path(&record.name)) {
            Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(error.to_string()),
            _ => Ok(()),
        }
    }

    pub fn status(_state: &State, record: &ServiceRecord) -> &'static str {
        for domain in domains() {
            if let Ok(output) = run(
                "launchctl",
                &["print", &format!("{domain}/{}", record.name)],
            ) {
                return if output.contains("state = running") {
                    "running"
                } else {
                    "stopped"
                };
            }
        }
        "not_installed"
    }

    fn plist_path(label: &str) -> PathBuf {
        PathBuf::from(crate::sys::home())
            .join("Library/LaunchAgents")
            .join(format!("{label}.plist"))
    }

    fn domains() -> [String; 2] {
        // SAFETY: getuid cannot fail.
        let uid = unsafe { libc::getuid() };
        [format!("gui/{uid}"), format!("user/{uid}")]
    }

    fn bootout(label: &str) {
        for domain in domains() {
            let _ = run("launchctl", &["bootout", &format!("{domain}/{label}")]);
        }
    }

    /// Load the agent into the GUI domain, else the user domain; a job just booted out may take a moment to go.
    fn bootstrap(plist: &Path) -> Result<(), String> {
        let plist = plist.to_string_lossy();
        let mut last = String::new();
        for _ in 0..20 {
            for domain in domains() {
                match run("launchctl", &["bootstrap", &domain, &plist]) {
                    Ok(_) => return Ok(()),
                    Err(error) => last = error,
                }
            }
            std::thread::sleep(Duration::from_millis(250));
        }
        Err(last)
    }

    fn escape(text: &str) -> String {
        text.replace('&', "&amp;")
            .replace('<', "&lt;")
            .replace('>', "&gt;")
    }
}

#[cfg(target_os = "linux")]
mod platform {
    //! A systemd user unit; without systemd, kind `none` and instructions.

    use super::*;

    const DEFAULT_NAME: &str = "pi-env";

    /// How to start the agent without a user systemd.
    fn manual_notes(state: &State) -> Vec<String> {
        let command = agent_command(state);
        vec![
            format!(
                "No user service manager found. Start the agent with: nohup {command} >/dev/null 2>&1 &"
            ),
            format!(
                "To start it at boot, add to your crontab (crontab -e): @reboot {command} >/dev/null 2>&1"
            ),
        ]
    }

    pub fn install(state: &State, name: Option<&str>) -> Result<Installed, String> {
        let name = name.unwrap_or(DEFAULT_NAME).to_string();
        if run("systemctl", &["--user", "show-environment"]).is_err() {
            return Ok(Installed {
                record: ServiceRecord {
                    kind: NONE.into(),
                    name,
                },
                notes: manual_notes(state),
                linger: None,
            });
        }
        let command: Vec<String> = std::iter::once(state.binary().to_string_lossy().into_owned())
            .chain(state.agent_args())
            .map(|word| systemd_quote(&word))
            .collect();
        let environment: String = variables(state)
            .iter()
            .map(|(name, value)| {
                format!(
                    "Environment={}\n",
                    systemd_quote(&format!("{name}={value}"))
                )
            })
            .collect();
        let text = format!(
            "[Unit]\nDescription=pi-env agent (Radius)\nAfter=network-online.target\nWants=network-online.target\n\n\
             [Service]\n{environment}ExecStart={}\nRestart=always\nRestartSec=2\n\n\
             [Install]\nWantedBy=default.target\n",
            command.join(" ")
        );
        write(&unit_path(&name), text.as_bytes())?;
        let unit = format!("{name}.service");
        run("systemctl", &["--user", "daemon-reload"])?;
        run("systemctl", &["--user", "enable", &unit])?;
        run("systemctl", &["--user", "restart", &unit])?;
        let mut notes = Vec::new();
        let user = std::env::var("USER").unwrap_or_default();
        let linger = run("loginctl", &["enable-linger", &user]);
        if let Err(error) = &linger {
            notes.push(format!(
                "Could not enable lingering ({error}): the agent runs only while you are logged in. \
                 Ask an administrator to run: loginctl enable-linger {user}"
            ));
        }
        Ok(Installed {
            record: ServiceRecord {
                kind: SYSTEMD.into(),
                name,
            },
            notes,
            linger: Some(linger.is_ok()),
        })
    }

    pub fn stop(_state: &State, record: &ServiceRecord) -> Result<(), String> {
        let _ = run(
            "systemctl",
            &["--user", "stop", &format!("{}.service", record.name)],
        );
        Ok(())
    }

    pub fn uninstall(_state: &State, record: &ServiceRecord) -> Result<(), String> {
        let unit = format!("{}.service", record.name);
        let _ = run("systemctl", &["--user", "disable", "--now", &unit]);
        match std::fs::remove_file(unit_path(&record.name)) {
            Err(error) if error.kind() != std::io::ErrorKind::NotFound => {
                return Err(error.to_string());
            }
            _ => {}
        }
        let _ = run("systemctl", &["--user", "daemon-reload"]);
        Ok(())
    }

    pub fn status(_state: &State, record: &ServiceRecord) -> &'static str {
        let unit = format!("{}.service", record.name);
        match run("systemctl", &["--user", "is-active", &unit]) {
            Ok(_) => "running",
            Err(_) if unit_path(&record.name).exists() => "stopped",
            Err(_) => "not_installed",
        }
    }

    fn unit_path(name: &str) -> PathBuf {
        let config = std::env::var("XDG_CONFIG_HOME")
            .ok()
            .filter(|value| !value.is_empty())
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from(crate::sys::home()).join(".config"));
        config.join("systemd/user").join(format!("{name}.service"))
    }

    fn systemd_quote(text: &str) -> String {
        format!(
            "\"{}\"",
            text.replace('\\', "\\\\")
                .replace('"', "\\\"")
                .replace('%', "%%")
        )
    }
}

#[cfg(target_os = "android")]
mod platform {
    //! Termux: a Termux:Boot script that starts the agent at boot, and a start now.

    use super::*;
    use std::os::unix::process::CommandExt;

    const DEFAULT_NAME: &str = "pi-env";

    pub fn install(state: &State, name: Option<&str>) -> Result<Installed, String> {
        let name = name.unwrap_or(DEFAULT_NAME).to_string();
        let script = script_path(&name);
        let text = format!(
            "#!/data/data/com.termux/files/usr/bin/sh\n\
             # Starts the pi-env agent at boot (needs the Termux:Boot app).\n\
             termux-wake-lock 2>/dev/null\n\
             nohup {} >/dev/null 2>&1 &\n",
            agent_command(state)
        );
        write(&script, text.as_bytes())?;
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o755));
        }
        stop_process(state)?;
        let mut command = Command::new(state.binary());
        command
            .args(state.agent_args())
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        // SAFETY: only setsid between fork and exec: the agent outlives the installer's session.
        unsafe {
            command.pre_exec(|| {
                libc::setsid();
                Ok(())
            });
        }
        command
            .spawn()
            .map_err(|error| format!("starting the agent: {error}"))?;
        Ok(Installed {
            record: ServiceRecord {
                kind: TERMUX.into(),
                name,
            },
            notes: vec![
                "Install the Termux:Boot app and open it once, so the agent starts at boot.".into(),
            ],
            linger: None,
        })
    }

    /// The agent has no manager to stop it: its process is stopped.
    pub fn stop(state: &State, _record: &ServiceRecord) -> Result<(), String> {
        stop_process(state)
    }

    pub fn uninstall(state: &State, record: &ServiceRecord) -> Result<(), String> {
        stop_process(state)?;
        match std::fs::remove_file(script_path(&record.name)) {
            Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(error.to_string()),
            _ => Ok(()),
        }
    }

    pub fn status(state: &State, record: &ServiceRecord) -> &'static str {
        match process_status(state) {
            "stopped" if !script_path(&record.name).exists() => "not_installed",
            status => status,
        }
    }

    fn script_path(name: &str) -> PathBuf {
        PathBuf::from(crate::sys::home())
            .join(".termux/boot")
            .join(name)
    }
}

#[cfg(windows)]
mod platform {
    //! A scheduled task that starts the agent at logon of the current user and restarts it after failures.

    use super::*;

    const DEFAULT_NAME: &str = "pi-env";

    pub fn install(state: &State, name: Option<&str>) -> Result<Installed, String> {
        let name = name.unwrap_or(DEFAULT_NAME).to_string();
        let arguments: Vec<String> = state.agent_args().iter().map(|arg| quote(arg)).collect();
        let user = format!(
            "{}\\{}",
            std::env::var("USERDOMAIN").unwrap_or_default(),
            std::env::var("USERNAME").unwrap_or_default()
        );
        let xml = format!(
            "<?xml version=\"1.0\" encoding=\"UTF-16\"?>\r\n\
             <Task version=\"1.2\" xmlns=\"http://schemas.microsoft.com/windows/2004/02/mit/task\">\r\n\
             <RegistrationInfo><Description>pi-env agent (Radius)</Description></RegistrationInfo>\r\n\
             <Triggers><LogonTrigger><Enabled>true</Enabled><UserId>{user}</UserId></LogonTrigger></Triggers>\r\n\
             <Principals><Principal id=\"Author\"><UserId>{user}</UserId><LogonType>InteractiveToken</LogonType>\
             <RunLevel>LeastPrivilege</RunLevel></Principal></Principals>\r\n\
             <Settings><MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>\
             <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>\
             <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>\
             <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>\
             <RestartOnFailure><Interval>PT1M</Interval><Count>999</Count></RestartOnFailure>\
             <StartWhenAvailable>true</StartWhenAvailable><Hidden>true</Hidden></Settings>\r\n\
             <Actions Context=\"Author\"><Exec><Command>{}</Command><Arguments>{}</Arguments>\
             </Exec></Actions>\r\n</Task>\r\n",
            escape(&state.binary().to_string_lossy()),
            escape(&arguments.join(" ")),
            user = escape(&user),
        );
        // schtasks reads task XML as UTF-16 with a byte order mark.
        let mut bytes = vec![0xff, 0xfe];
        for unit in xml.encode_utf16() {
            bytes.extend_from_slice(&unit.to_le_bytes());
        }
        let file = state.data_path("task.xml");
        write(&file, &bytes)?;
        let file = file.to_string_lossy();
        let _ = run("schtasks", &["/End", "/TN", &name]);
        run("schtasks", &["/Create", "/TN", &name, "/XML", &file, "/F"])?;
        run("schtasks", &["/Run", "/TN", &name])?;
        Ok(Installed {
            record: ServiceRecord {
                kind: SCHTASKS.into(),
                name,
            },
            notes: Vec::new(),
            linger: None,
        })
    }

    pub fn stop(_state: &State, record: &ServiceRecord) -> Result<(), String> {
        let _ = run("schtasks", &["/End", "/TN", &record.name]);
        Ok(())
    }

    pub fn uninstall(state: &State, record: &ServiceRecord) -> Result<(), String> {
        let _ = run("schtasks", &["/End", "/TN", &record.name]);
        let _ = std::fs::remove_file(state.data_path("task.xml"));
        run("schtasks", &["/Delete", "/TN", &record.name, "/F"]).map(|_| ())
    }

    pub fn status(_state: &State, record: &ServiceRecord) -> &'static str {
        match run("schtasks", &["/Query", "/TN", &record.name, "/FO", "LIST"]) {
            Ok(output) if output.contains("Running") => "running",
            Ok(_) => "stopped",
            Err(_) => "not_installed",
        }
    }

    fn escape(text: &str) -> String {
        text.replace('&', "&amp;")
            .replace('<', "&lt;")
            .replace('>', "&gt;")
            .replace('"', "&quot;")
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn signals_only_a_process_that_runs_the_executable_the_agent_reported() {
        let dir = std::env::temp_dir().join(format!("pi-env-service-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let state = State::in_one(dir.clone());
        state.create().unwrap();
        // `sleep` stands in for a process that got the pid of an agent that exited.
        let mut child = Command::new("sleep").arg("30").spawn().unwrap();
        let pid = child.id();
        let report = |executable: Option<&str>| {
            let mut status = json!({ "relay": "connected", "pid": pid });
            if let Some(executable) = executable {
                status["executable"] = json!(executable);
            }
            state.write_status(&status).unwrap();
        };

        report(Some("/nonexistent/pi-env"));
        assert!(matches!(agent_process(&state), AgentProcess::None));
        // An agent too old to report its executable ran the state's binary, which `sleep` is not.
        report(None);
        assert!(matches!(agent_process(&state), AgentProcess::None));
        assert_eq!(stop_agent(&state, None).unwrap(), None);
        assert!(
            child.try_wait().unwrap().is_none(),
            "the other program runs on"
        );

        let executable = crate::sys::process_executable(pid).unwrap();
        report(Some(executable.to_str().unwrap()));
        assert!(matches!(agent_process(&state), AgentProcess::Running(found) if found == pid));
        // Reaped as it exits, as the agent's own parent would: an unreaped process still counts as alive.
        let waiter = std::thread::spawn(move || child.wait());
        assert_eq!(stop_agent(&state, None).unwrap(), Some(pid));
        assert!(!waiter.join().unwrap().unwrap().success());
        std::fs::remove_dir_all(dir).unwrap();
    }
}
