//! The user service that keeps `pi-env agent` running: a systemd user unit on Linux, a LaunchAgent on macOS, a
//! scheduled task at logon on Windows, a Termux:Boot script on Android; `none` where none of these exists, with
//! instructions to start the agent another way. Windows and Termux are not validated yet (docs/agent.md).

use super::state::{ServiceRecord, State};
use std::path::Path;
use std::process::{Command, Stdio};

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

/// Install and start the service running `<data>/bin/pi-env agent` (`agent_args`), replacing one of the same name.
/// `name` is its label, unit, task or script name (default `dev.pi.env` for launchd, else `pi-env`).
pub fn install(state: &State, name: Option<&str>) -> Result<Installed, String> {
    platform::install(state, name)
}

/// The name `install` gives the service without `--service-name`: `dev.pi.env` for launchd, else `pi-env`.
pub fn default_name() -> &'static str {
    platform::DEFAULT_NAME
}

/// Stop the service, so its binary can be replaced; it is started again by `install`.
pub fn stop(state: &State, record: &ServiceRecord) {
    match record.kind.as_str() {
        NONE => stop_process(state),
        _ => platform::stop(state, record),
    }
}

/// Stop and remove the service.
pub fn uninstall(state: &State, record: &ServiceRecord) -> Result<(), String> {
    match record.kind.as_str() {
        NONE => {
            stop_process(state);
            Ok(())
        }
        _ => platform::uninstall(state, record),
    }
}

/// `running`, `stopped`, `not_installed` or `unknown`.
pub fn status(state: &State, record: &ServiceRecord) -> &'static str {
    match record.kind.as_str() {
        NONE => {
            if agent_pid(state).is_some_and(alive) {
                "running"
            } else {
                "stopped"
            }
        }
        _ => platform::status(state, record),
    }
}

/// The pid of an agent running with this state, as it reported in `status.json`.
pub fn running_agent(state: &State) -> Option<u32> {
    let status = state.status()?;
    if status["relay"] == "stopped" {
        return None;
    }
    agent_pid(state).filter(|pid| *pid != std::process::id() && alive(*pid))
}

/// Stop the service (if `record` names one) and any agent still running with this state, and wait up to 5 seconds
/// for it to exit; returns the pid of the agent that ran.
pub fn stop_agent(state: &State, record: Option<&ServiceRecord>) -> Option<u32> {
    let running = running_agent(state);
    if let Some(record) = record {
        stop(state, record);
    }
    if running.is_some_and(alive) {
        stop_process(state);
    }
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
    while running.is_some_and(alive) && std::time::Instant::now() < deadline {
        std::thread::sleep(std::time::Duration::from_millis(50));
    }
    running
}

/// Instructions for `install --no-service`.
pub fn skipped_notes(state: &State) -> Vec<String> {
    let command = agent_command(state);
    if cfg!(windows) {
        return vec![format!(
            "The service was skipped (--no-service). Start the agent with: {command}"
        )];
    }
    vec![format!(
        "The service was skipped (--no-service). Start the agent with: nohup {command} >/dev/null 2>&1 &"
    )]
}

/// The command line that starts the agent as the service does.
fn agent_command(state: &State) -> String {
    let args: Vec<String> = agent_args(state).iter().map(|arg| quote(arg)).collect();
    format!(
        "{} {}",
        quote(&state.binary().to_string_lossy()),
        args.join(" ")
    )
}

/// The arguments the service runs the binary with: `agent`, and `--state DIR` when every file is in one directory.
fn agent_args(state: &State) -> Vec<String> {
    if state.one {
        vec![
            "agent".into(),
            "--state".into(),
            state.dir.to_string_lossy().into_owned(),
        ]
    } else {
        vec!["agent".into()]
    }
}

fn quote(text: &str) -> String {
    if cfg!(windows) {
        return format!("\"{text}\"");
    }
    if text
        .bytes()
        .all(|byte| byte.is_ascii_alphanumeric() || b"/._-+:@".contains(&byte))
    {
        return text.to_string();
    }
    format!("'{}'", text.replace('\'', "'\\''"))
}

/// The pid the running agent reported in `status.json`.
fn agent_pid(state: &State) -> Option<u32> {
    state
        .status()
        .and_then(|status| status["pid"].as_u64())
        .map(|pid| pid as u32)
}

#[cfg(unix)]
fn alive(pid: u32) -> bool {
    // SAFETY: signal 0 only checks that the process exists.
    unsafe { libc::kill(pid as i32, 0) == 0 }
}

#[cfg(windows)]
fn alive(_pid: u32) -> bool {
    false
}

/// Stop an agent started without a service manager, by the pid it reported.
fn stop_process(state: &State) {
    #[cfg(unix)]
    if let Some(pid) = agent_pid(state).filter(|pid| alive(*pid) && *pid != std::process::id()) {
        // SAFETY: plain signal delivery to the agent's own process.
        unsafe {
            libc::kill(pid as i32, libc::SIGTERM);
        }
    }
    #[cfg(windows)]
    let _ = state;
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
    //! GUI session, as over SSH). With the Pi Roam app installed it starts the app's executable, which execs the agent:
    //! macOS's privacy system counts a job as the program launchd started, so the agent has the app's permissions.

    use super::*;
    use std::path::PathBuf;
    use std::time::Duration;

    pub const DEFAULT_NAME: &str = "dev.pi.env";

    /// The app's names: the release's, then the dev build's.
    const APPS: [&str; 2] = ["Pi Roam", "Pi Roam Dev"];

    pub fn install(state: &State, name: Option<&str>) -> Result<Installed, String> {
        let label = name.unwrap_or(DEFAULT_NAME).to_string();
        let plist = plist_path(&label);
        let folders = [
            PathBuf::from(crate::sys::home()).join("Applications"),
            "/Applications".into(),
        ];
        let launcher = app(&folders)
            .map(|app| vec![app.to_string_lossy().into_owned(), "--pi-env-agent".into()]);
        let arguments: Vec<String> = launcher
            .into_iter()
            .flatten()
            .chain([state.binary().to_string_lossy().into_owned()])
            .chain(agent_args(state))
            .collect();
        let text = plist_text(&label, &arguments);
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

    /// The LaunchAgent `label` running `arguments`. `ProcessType` is `Interactive` because the agent runs what its owner
    /// asks for and waits on: without it launchd throttles the job, and every command, build and server the agent starts
    /// with it, to background priority and I/O.
    fn plist_text(label: &str, arguments: &[String]) -> String {
        let arguments: String = arguments
            .iter()
            .map(|argument| format!("\t\t<string>{}</string>\n", escape(argument)))
            .collect();
        format!(
            "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n\
             <!DOCTYPE plist PUBLIC \"-//Apple//DTD PLIST 1.0//EN\" \"http://www.apple.com/DTDs/PropertyList-1.0.dtd\">\n\
             <plist version=\"1.0\">\n<dict>\n\
             \t<key>Label</key>\n\t<string>{}</string>\n\
             \t<key>ProgramArguments</key>\n\t<array>\n{arguments}\t</array>\n\
             \t<key>RunAtLoad</key>\n\t<true/>\n\
             \t<key>KeepAlive</key>\n\t<true/>\n\
             \t<key>ThrottleInterval</key>\n\t<integer>5</integer>\n\
             \t<key>ProcessType</key>\n\t<string>Interactive</string>\n\
             </dict>\n</plist>\n",
            escape(label)
        )
    }

    /// The executable of the first app in `folders` that runs the agent: its Info.plist says `PiEnvAgent`. An older
    /// app would open its window instead.
    fn app(folders: &[PathBuf]) -> Option<PathBuf> {
        folders
            .iter()
            .flat_map(|folder| APPS.map(|name| (folder.join(format!("{name}.app/Contents")), name)))
            .find(|(contents, _)| {
                let info = contents.join("Info.plist");
                info.exists()
                    && run(
                        "/usr/bin/plutil",
                        &[
                            "-extract",
                            "PiEnvAgent",
                            "raw",
                            "-o",
                            "-",
                            &info.to_string_lossy(),
                        ],
                    )
                    .is_ok_and(|value| value.trim() == "true")
            })
            .map(|(contents, name)| contents.join("MacOS").join(name))
            .filter(|executable| executable.is_file())
    }

    pub fn stop(_state: &State, record: &ServiceRecord) {
        bootout(&record.name);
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

    #[cfg(test)]
    mod tests {
        use super::*;

        fn add_app(folder: &Path, name: &str, keys: &str) -> PathBuf {
            let contents = folder.join(format!("{name}.app/Contents"));
            std::fs::create_dir_all(contents.join("MacOS")).unwrap();
            std::fs::write(
                contents.join("Info.plist"),
                format!("<plist version=\"1.0\"><dict>{keys}</dict></plist>"),
            )
            .unwrap();
            let executable = contents.join("MacOS").join(name);
            std::fs::write(&executable, "").unwrap();
            executable
        }

        #[test]
        fn the_launch_agent_runs_the_arguments_as_interactive_work() {
            let text = plist_text("dev.pi.test", &["/a & b/pi-env".into(), "agent".into()]);
            assert!(text.contains("\t<key>Label</key>\n\t<string>dev.pi.test</string>\n"));
            assert!(text.contains(
                "\t<array>\n\t\t<string>/a &amp; b/pi-env</string>\n\t\t<string>agent</string>\n\t</array>\n"
            ));
            assert!(text.contains("\t<key>ProcessType</key>\n\t<string>Interactive</string>\n"));
        }

        #[test]
        fn finds_the_app_that_runs_the_agent() {
            let root = std::env::temp_dir().join(format!("pi-env-apps-{}", std::process::id()));
            let folders = [root.join("home"), root.join("system")];
            let runs = "<key>PiEnvAgent</key><true/>";
            assert_eq!(app(&folders), None);
            // An older app has no such key.
            add_app(&folders[0], "Pi Roam", "");
            assert_eq!(app(&folders), None);
            let dev = add_app(&folders[1], "Pi Roam Dev", runs);
            assert_eq!(app(&folders), Some(dev));
            let release = add_app(&folders[1], "Pi Roam", runs);
            assert_eq!(app(&folders), Some(release.clone()));
            std::fs::remove_file(release).unwrap();
            assert_eq!(app(&folders), None);
            std::fs::remove_dir_all(root).unwrap();
        }
    }
}

#[cfg(target_os = "linux")]
mod platform {
    //! A systemd user unit; without systemd, kind `none` and instructions.

    use super::*;
    use std::path::PathBuf;

    pub const DEFAULT_NAME: &str = "pi-env";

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
            .chain(agent_args(state))
            .map(|word| systemd_quote(&word))
            .collect();
        let text = format!(
            "[Unit]\nDescription=pi-env agent (Radius)\nAfter=network-online.target\nWants=network-online.target\n\n\
             [Service]\nExecStart={}\nRestart=always\nRestartSec=2\n\n\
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

    pub fn stop(_state: &State, record: &ServiceRecord) {
        let _ = run(
            "systemctl",
            &["--user", "stop", &format!("{}.service", record.name)],
        );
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
    use std::path::PathBuf;

    pub const DEFAULT_NAME: &str = "pi-env";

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
        stop_process(state);
        let mut command = Command::new(state.binary());
        command
            .args(agent_args(state))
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

    pub fn stop(state: &State, _record: &ServiceRecord) {
        stop_process(state);
    }

    pub fn uninstall(state: &State, record: &ServiceRecord) -> Result<(), String> {
        stop_process(state);
        match std::fs::remove_file(script_path(&record.name)) {
            Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(error.to_string()),
            _ => Ok(()),
        }
    }

    pub fn status(state: &State, record: &ServiceRecord) -> &'static str {
        if agent_pid(state).is_some_and(alive) {
            "running"
        } else if script_path(&record.name).exists() {
            "stopped"
        } else {
            "not_installed"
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

    pub const DEFAULT_NAME: &str = "pi-env";

    pub fn install(state: &State, name: Option<&str>) -> Result<Installed, String> {
        let name = name.unwrap_or(DEFAULT_NAME).to_string();
        let user = format!(
            "{}\\{}",
            std::env::var("USERDOMAIN").unwrap_or_default(),
            std::env::var("USERNAME").unwrap_or_default()
        );
        let arguments: Vec<String> = agent_args(state).iter().map(|arg| quote(arg)).collect();
        let xml = task_xml(
            &user,
            &state.binary().to_string_lossy(),
            &arguments.join(" "),
        );
        // schtasks reads task XML as UTF-16 with a byte order mark.
        let mut bytes = vec![0xff, 0xfe];
        for unit in xml.encode_utf16() {
            bytes.extend_from_slice(&unit.to_le_bytes());
        }
        let file = state.path("task.xml");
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

    /// The task running `command arguments` at logon of `user`. `Priority` 4 is the normal one: a task without it runs at
    /// 7, below normal with low I/O and memory priority, and every command the agent starts inherits that.
    fn task_xml(user: &str, command: &str, arguments: &str) -> String {
        format!(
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
             <Priority>4</Priority>\
             <RestartOnFailure><Interval>PT1M</Interval><Count>999</Count></RestartOnFailure>\
             <StartWhenAvailable>true</StartWhenAvailable><Hidden>true</Hidden></Settings>\r\n\
             <Actions Context=\"Author\"><Exec><Command>{}</Command><Arguments>{}</Arguments>\
             </Exec></Actions>\r\n</Task>\r\n",
            escape(command),
            escape(arguments),
            user = escape(user),
        )
    }

    pub fn stop(_state: &State, record: &ServiceRecord) {
        let _ = run("schtasks", &["/End", "/TN", &record.name]);
    }

    pub fn uninstall(state: &State, record: &ServiceRecord) -> Result<(), String> {
        let _ = run("schtasks", &["/End", "/TN", &record.name]);
        let _ = std::fs::remove_file(state.path("task.xml"));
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

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn the_task_runs_the_command_at_normal_priority() {
            let xml = task_xml("PC\\ann", "C:\\a & b\\pi-env.exe", "\"agent\"");
            assert!(xml.contains("<UserId>PC\\ann</UserId>"));
            assert!(xml.contains(
                "<Command>C:\\a &amp; b\\pi-env.exe</Command><Arguments>&quot;agent&quot;</Arguments>"
            ));
            assert!(xml.contains("<Priority>4</Priority>"));
        }
    }
}
