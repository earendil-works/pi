//! `pi-env agent` and its setup commands (docs/agent.md): a machine enrolled with Radius that serves pi-env sessions
//! and port forwards to its owner through the relay, kept running by a user service.
//!
//! - `install`: copy this binary into the data directory, enroll, and install and start the service.
//! - `enroll`: enrollment only, by code or through the device flow.
//! - `agent`: the relay host itself, what the service runs.
//! - `status`, `uninstall`, `paths`.

mod channel;
mod forwards;
mod http;
mod log;
#[cfg(unix)]
mod login_env;
mod net;
mod oauth;
mod origin;
mod proxy;
mod relay;
mod service;
mod state;
mod visitors;
mod ws;

pub use forwards::Forwards;

/// `duration` scaled by `PI_ENV_AGENT_TIME_SCALE` (a factor, default 1), read once: the agent's tests set it below 1
/// so the waits they exercise (reconnect retries, the heartbeat's tick, the local connect timeout, a close's wait) take
/// a fraction of their real time. What the waits do is unchanged.
fn scaled(duration: std::time::Duration) -> std::time::Duration {
    static SCALE: std::sync::OnceLock<f64> = std::sync::OnceLock::new();
    let scale = *SCALE.get_or_init(|| {
        std::env::var("PI_ENV_AGENT_TIME_SCALE")
            .ok()
            .and_then(|value| value.parse::<f64>().ok())
            .filter(|value| *value > 0.0)
            .unwrap_or(1.0)
    });
    duration.mul_f64(scale)
}

use net::Origin;
use relay::{Agent, Tokens};
use serde_json::{Value, json};
use state::{AgentConfig, Credentials, State};
use std::io::Read;
use std::sync::{Arc, Mutex};

const DEFAULT_GATEWAY: &str = "https://radius.pi.dev";

const USAGE: &str = "usage:
  pi-env install [--gateway URL] [--code CODE | --code-stdin] [--name NAME] [--state DIR] [--no-service]
                 [--service-name NAME]
  pi-env enroll [--gateway URL] [--code CODE | --code-stdin] [--name NAME] [--state DIR]
  pi-env agent [--state DIR]
  pi-env status [--state DIR]
  pi-env uninstall [--state DIR] [--keep-state]
  pi-env paths [--state DIR] [--json]";

/// Run `pi-env <command> <args>`; returns the exit code.
pub fn main(command: &str, args: &[String]) -> i32 {
    let options = match Options::parse(command, args) {
        Ok(options) => options,
        Err(error) => {
            eprintln!("pi-env {command}: {error}\n{USAGE}");
            return 2;
        }
    };
    // The agent logs them instead: a service's stderr goes nowhere one looks.
    if command != "agent" {
        for warning in ignored_variables(&options.state) {
            eprintln!("pi-env: warning: {warning}");
        }
    }
    let result = match command {
        "agent" => run_agent(&options),
        "install" => install(&options),
        "enroll" => enroll_command(&options),
        "status" => {
            println!("{}", status(&options.state));
            Ok(())
        }
        "paths" => {
            paths(&options);
            Ok(())
        }
        _ => uninstall(&options),
    };
    match result {
        Ok(()) => 0,
        Err(error) => {
            eprintln!("pi-env {command}: {error}");
            1
        }
    }
}

struct Options {
    state: State,
    gateway: Option<String>,
    code: Option<String>,
    name: Option<String>,
    no_service: bool,
    keep_state: bool,
    service_name: Option<String>,
    json: bool,
}

impl Options {
    fn parse(command: &str, args: &[String]) -> Result<Options, String> {
        let allowed: &[&str] = match command {
            "install" => &[
                "--gateway",
                "--code",
                "--code-stdin",
                "--name",
                "--state",
                "--no-service",
                "--service-name",
            ],
            "enroll" => &["--gateway", "--code", "--code-stdin", "--name", "--state"],
            "uninstall" => &["--state", "--keep-state"],
            "paths" => &["--state", "--json"],
            _ => &["--state"],
        };
        let mut state = None;
        let mut options = Options {
            state: State::new(None),
            gateway: None,
            code: None,
            name: None,
            no_service: false,
            keep_state: false,
            service_name: None,
            json: false,
        };
        let mut code_stdin = false;
        let mut rest = args.iter();
        while let Some(arg) = rest.next() {
            if !allowed.contains(&arg.as_str()) {
                return Err(format!("unknown option {arg}"));
            }
            let mut value = || {
                rest.next()
                    .cloned()
                    .ok_or_else(|| format!("{arg} needs a value"))
            };
            match arg.as_str() {
                "--state" => state = Some(value()?),
                "--gateway" => options.gateway = Some(value()?),
                "--code" => options.code = Some(value()?),
                "--name" => options.name = Some(value()?).filter(|name| !name.trim().is_empty()),
                "--service-name" => options.service_name = Some(value()?),
                "--code-stdin" => code_stdin = true,
                "--no-service" => options.no_service = true,
                "--json" => options.json = true,
                _ => options.keep_state = true,
            }
        }
        if code_stdin {
            if options.code.is_some() {
                return Err("--code and --code-stdin exclude each other".into());
            }
            let mut code = String::new();
            std::io::stdin()
                .read_to_string(&mut code)
                .map_err(|error| format!("reading the code from stdin: {error}"))?;
            options.code = Some(code.trim().to_string()).filter(|code| !code.is_empty());
        }
        options.state = State::new(state.as_deref());
        Ok(options)
    }
}

/// Enroll unless already enrolled with this gateway. A code always enrolls anew (see `redeem`); the device flow enrolls
/// a new machine.
fn enroll(options: &Options) -> Result<AgentConfig, String> {
    let state = &options.state;
    let existing = state.agent()?;
    let origin = Origin::parse(&gateway(options, existing.as_ref()))?;
    let gateway = origin.text();
    if let Some(mut config) = kept(options)? {
        if options.name.is_some() && options.name != config.name {
            config.name = options.name.clone();
            state.write_agent(&config)?;
        }
        return Ok(config);
    }
    let name = options
        .name
        .clone()
        .or_else(|| existing.as_ref().and_then(|config| config.name.clone()));
    let known = existing
        .as_ref()
        .filter(|config| config.gateway == gateway)
        .map(|config| config.server_id.clone());
    let (server_id, grant) = match &options.code {
        Some(code) => redeem(&origin, code, known, name.as_deref())?,
        None => {
            let server_id = new_server_id();
            let grant = oauth::device_flow(&origin, &server_id, |url, code| {
                eprintln!(
                    "To register this machine with Radius, open {url} and confirm the code {code}"
                );
            })
            .map_err(|error| format!("enrollment: {error}"))?;
            (server_id, grant)
        }
    };
    let (Some(organization_id), Some(principal_id), Some(refresh_token)) = (
        grant.organization_id.clone(),
        grant.principal_id.clone(),
        grant.refresh_token.clone(),
    ) else {
        return Err("enrollment: the token response lacks the owner or a refresh token".into());
    };
    state.create()?;
    state.write_credentials(&Credentials {
        access_token: grant.access_token.clone(),
        refresh_token,
        expires_at: log::now_ms() + grant.expires_in * 1000,
    })?;
    let config = AgentConfig {
        gateway,
        server_id: grant.server_id.clone().unwrap_or(server_id),
        organization_id,
        principal_id,
        public_origin: grant.public_origin.clone(),
        name,
        service: existing.and_then(|config| config.service),
    };
    state.write_agent(&config)?;
    Ok(config)
}

/// Redeem an enrollment code: with the machine's `known` server ID if it has one, else a new one. A re-enroll code is
/// bound to one machine and names it when the ID differs (`server_id_mismatch`): redeem again with that ID. An
/// ordinary code enrolls new machines only and refuses a known ID (`server_id_claimed`): redeem again with a new one,
/// which makes this a new machine.
fn redeem(
    origin: &Origin,
    code: &str,
    known: Option<String>,
    name: Option<&str>,
) -> Result<(String, oauth::Grant), String> {
    let mut fresh = known.is_none();
    let mut server_id = known.unwrap_or_else(new_server_id);
    // Each answer leads to at most one other ID: a mismatch names the bound one, a claim asks for a new one.
    for _ in 0..3 {
        match oauth::redeem_code(origin, code, &server_id, name) {
            Ok(grant) => return Ok((server_id, grant)),
            Err(oauth::TokenError::Claimed) if !fresh => {
                let new = new_server_id();
                eprintln!(
                    "The code enrolls a new machine: the server ID changes from {server_id} to {new}"
                );
                server_id = new;
                fresh = true;
            }
            Err(oauth::TokenError::Mismatch(bound)) if bound != server_id => server_id = bound,
            Err(error) => return Err(format!("enrollment: {error}")),
        }
    }
    Err("enrollment: the gateway kept refusing the server ID".into())
}

/// The gateway to enroll with: `--gateway`, else the enrolled one, else Radius' own.
fn gateway(options: &Options, existing: Option<&AgentConfig>) -> String {
    options
        .gateway
        .clone()
        .or_else(|| existing.map(|config| config.gateway.clone()))
        .unwrap_or_else(|| DEFAULT_GATEWAY.into())
}

/// The enrollment that stays as it is: enrolled with this gateway, with credentials, and no code given.
fn kept(options: &Options) -> Result<Option<AgentConfig>, String> {
    let state = &options.state;
    let Some(config) = state.agent()? else {
        return Ok(None);
    };
    let gateway = Origin::parse(&gateway(options, Some(&config)))?.text();
    let keep =
        options.code.is_none() && config.gateway == gateway && state.credentials()?.is_some();
    Ok(keep.then_some(config))
}

/// `enroll`: refused while an agent runs on this state, which would later write its old grant over the new one.
fn enroll_command(options: &Options) -> Result<(), String> {
    if kept(options)?.is_none()
        && let Some(pid) = service::running_agent(&options.state)
    {
        return Err(format!(
            "an agent runs with this state (pid {pid}): stop it first, or use pi-env install, which restarts it"
        ));
    }
    let config = enroll(options)?;
    println!("{}", enrollment_json(&config, None));
    Ok(())
}

fn install(options: &Options) -> Result<(), String> {
    let state = &options.state;
    let previous = state.agent()?.and_then(|config| config.service);
    // Stopped before enrolling, so it cannot write its old grant over the new one, and before the binary is replaced
    // (on Windows a running binary cannot be).
    let stopped = service::stop_agent(state, previous.as_ref());
    let mut config = match enroll(options) {
        Ok(config) => config,
        Err(error) => {
            // The machine keeps running as it was.
            if let Some(record) = previous.filter(|record| record.kind != service::NONE) {
                let _ = service::install(state, Some(&record.name));
            }
            return Err(error);
        }
    };
    copy_binary(state)?;
    let mut installed = if options.no_service {
        service::Installed {
            record: state::ServiceRecord {
                kind: service::NONE.into(),
                name: "pi-env".into(),
            },
            notes: service::skipped_notes(state),
            linger: None,
        }
    } else {
        service::install(state, options.service_name.as_deref())?
    };
    if let (Some(pid), service::NONE) = (stopped, installed.record.kind.as_str()) {
        installed.notes.insert(
            0,
            format!("Stopped the running agent (pid {pid}); it was not started again."),
        );
    }
    for note in &installed.notes {
        eprintln!("{note}");
    }
    config.service = Some(installed.record.clone());
    state.write_agent(&config)?;
    let mut line = enrollment_json(&config, Some(&installed.record.kind));
    line["notes"] = json!(installed.notes);
    line["linger"] = json!(installed.linger);
    println!("{line}");
    Ok(())
}

/// Copy the running binary to `<state>/bin/pi-env`, through a new file: a running binary is never written over.
fn copy_binary(state: &State) -> Result<(), String> {
    let source =
        std::env::current_exe().map_err(|error| format!("finding this binary: {error}"))?;
    let target = state.binary();
    let same = |a: &std::path::Path, b: &std::path::Path| match (a.canonicalize(), b.canonicalize())
    {
        (Ok(a), Ok(b)) => a == b,
        _ => false,
    };
    if same(&source, &target) {
        return Ok(());
    }
    let directory = target.parent().unwrap();
    std::fs::create_dir_all(directory)
        .map_err(|error| format!("{}: {error}", directory.display()))?;
    let temporary = target.with_extension("new");
    let copied = std::fs::copy(&source, &temporary).and_then(|_| {
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&temporary, std::fs::Permissions::from_mode(0o755))?;
        }
        std::fs::rename(&temporary, &target)
    });
    copied.map_err(|error| {
        let _ = std::fs::remove_file(&temporary);
        format!("installing {}: {error}", target.display())
    })
}

fn enrollment_json(config: &AgentConfig, service: Option<&str>) -> Value {
    let mut value = json!({
        "server_id": config.server_id,
        "organization_id": config.organization_id,
        "public_origin": config.public_origin,
    });
    if let Some(service) = service {
        value["service"] = json!(service);
    }
    value
}

fn status(state: &State) -> Value {
    let config = state.agent().ok().flatten();
    let enrolled = config.is_some() && state.credentials().ok().flatten().is_some();
    let service = config
        .as_ref()
        .and_then(|config| config.service.as_ref())
        .map(|record| {
            json!({
                "kind": record.kind,
                "name": record.name,
                "state": service::status(state, record),
            })
        });
    json!({
        "enrolled": enrolled,
        "dataDir": state.dir,
        "stateDir": state.state_dir,
        "serverId": config.as_ref().map(|config| &config.server_id),
        "organizationId": config.as_ref().map(|config| &config.organization_id),
        "gateway": config.as_ref().map(|config| &config.gateway),
        "name": config.as_ref().and_then(|config| config.name.as_ref()),
        "publicOrigin": config.as_ref().and_then(|config| config.public_origin.as_ref()),
        "service": service,
        "relay": state.status(),
    })
}

fn uninstall(options: &Options) -> Result<(), String> {
    let state = &options.state;
    if let Some(record) = state.agent()?.and_then(|config| config.service) {
        service::uninstall(state, &record)?;
    }
    if !options.keep_state {
        for dir in [&state.dir, &state.state_dir] {
            match std::fs::remove_dir_all(dir) {
                Err(error) if error.kind() != std::io::ErrorKind::NotFound => {
                    return Err(format!("removing {}: {error}", dir.display()));
                }
                _ => {}
            }
        }
    }
    println!(
        "{}",
        json!({ "uninstalled": true, "stateRemoved": !options.keep_state })
    );
    Ok(())
}

fn run_agent(options: &Options) -> Result<(), String> {
    let state = options.state.clone();
    // First, while no other thread runs: changing the environment is not thread-safe, and threads inherit the
    // signal mask the exit handler sets.
    #[cfg(unix)]
    let login = login_env::adopt();
    let config = state
        .agent()?
        .ok_or("not enrolled: run pi-env install or pi-env enroll first")?;
    let credentials = state
        .credentials()?
        .ok_or("no credentials.json: enroll again")?;
    let agent = Arc::new(Agent {
        gateway: Origin::parse(&config.gateway)?,
        tokens: Tokens::new(state.clone(), Origin::parse(&config.gateway)?, credentials),
        forwards: Arc::new(Forwards::open(
            state.path("forwards.json"),
            config.public_origin.clone(),
        )?),
        sessions: Mutex::new(Vec::new()),
        state: state.clone(),
        config,
    });
    {
        let agent = agent.clone();
        // Stopping the agent (the service manager's SIGTERM) leaves no command of any session running.
        crate::sys::on_exit_signal(move |signal| {
            relay::exit(&agent, &format!("signal {signal}"), 128 + signal)
        });
    }
    log::open(state.state_dir.join("agent.log"));
    log::line(&format!(
        "pi-env agent {} for server {} at {}",
        crate::VERSION,
        agent.config.server_id,
        agent.config.gateway
    ));
    for warning in ignored_variables(&state) {
        log::line(&format!("warning: {warning}"));
    }
    #[cfg(unix)]
    match login {
        Ok(count) => log::line(&format!(
            "adopted {count} variables of the login environment"
        )),
        Err(error) => log::line(&format!("keeping the service environment: {error}")),
    }
    relay::run(agent)
}

/// The warnings for `XDG_*` variables pi-env does not follow (`paths::ignored_variables`), when `state` is the
/// platform's directories: with `--state` or `~/.pi/env` no variable would have placed them.
fn ignored_variables(state: &State) -> Vec<String> {
    if state.one {
        Vec::new()
    } else {
        crate::paths::this_machine_warnings()
    }
}

/// `paths`: the agent's directories and this machine's Tools folder, as lines or (`--json`) one JSON object.
fn paths(options: &Options) {
    let state = &options.state;
    let tools = crate::paths::this_machine().tools;
    if options.json {
        println!(
            "{}",
            json!({ "data": state.dir, "state": state.state_dir, "tools": tools })
        );
        return;
    }
    println!("data   {}", state.dir.display());
    println!("state  {}", state.state_dir.display());
    println!("tools  {tools}");
}

/// A random UUIDv4 for a new server, lowercase.
fn new_server_id() -> String {
    let mut bytes = random_bytes(16);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    let hex: String = bytes.iter().map(|byte| format!("{byte:02x}")).collect();
    format!(
        "{}-{}-{}-{}-{}",
        &hex[0..8],
        &hex[8..12],
        &hex[12..16],
        &hex[16..20],
        &hex[20..32]
    )
}

/// `count` bytes from the system's secure random source.
pub fn random_bytes(count: usize) -> Vec<u8> {
    use aws_lc_rs::rand::SecureRandom;
    let mut bytes = vec![0u8; count];
    aws_lc_rs::rand::SystemRandom::new()
        .fill(&mut bytes)
        .expect("the system random source works");
    bytes
}

/// This machine's host name, the name a machine without a configured one connects with.
pub fn hostname() -> String {
    #[cfg(unix)]
    {
        let mut buffer = [0u8; 256];
        // SAFETY: gethostname writes at most `buffer.len()` bytes into the buffer.
        if unsafe { libc::gethostname(buffer.as_mut_ptr().cast(), buffer.len()) } == 0 {
            let end = buffer
                .iter()
                .position(|byte| *byte == 0)
                .unwrap_or(buffer.len());
            let name = String::from_utf8_lossy(&buffer[..end]).into_owned();
            if !name.is_empty() {
                return name;
            }
        }
    }
    std::env::var("COMPUTERNAME").unwrap_or_else(|_| "pi-env".into())
}
