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
use std::sync::{Arc, Mutex, OnceLock};

const DEFAULT_GATEWAY: &str = "https://radius.pi.dev";

/// The setup commands and their options; installers look for an option here to learn whether this pi-env has it.
pub const USAGE: &str = "usage:
  pi-env install [--gateway URL] [--code CODE | --code-stdin] [--name NAME] [--state DIR] [--no-service]
                 [--service-name NAME] [--managed-by NAME] [--take-over] [--force]
  pi-env enroll [--gateway URL] [--code CODE | --code-stdin] [--name NAME] [--state DIR]
  pi-env agent [--state DIR] [--managed-by NAME]
  pi-env status [--state DIR]
  pi-env uninstall [--state DIR] [--keep-state] [--keep-registration] [--force]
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
    managed_by: Option<String>,
    /// `install`: let `--managed-by` replace another manager.
    take_over: bool,
    /// `install`: replace the installed binary even with an older or the same version. `uninstall`: go on when the
    /// gateway cannot unregister the machine.
    force: bool,
    keep_registration: bool,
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
                "--managed-by",
                "--take-over",
                "--force",
            ],
            "enroll" => &["--gateway", "--code", "--code-stdin", "--name", "--state"],
            "uninstall" => &["--state", "--keep-state", "--keep-registration", "--force"],
            "paths" => &["--state", "--json"],
            "agent" => &["--state", "--managed-by"],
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
            managed_by: None,
            take_over: false,
            force: false,
            keep_registration: false,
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
                "--managed-by" => {
                    options.managed_by = Some(value()?).filter(|name| !name.trim().is_empty())
                }
                "--take-over" => options.take_over = true,
                "--code-stdin" => code_stdin = true,
                "--no-service" => options.no_service = true,
                "--json" => options.json = true,
                "--force" => options.force = true,
                "--keep-registration" => options.keep_registration = true,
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
    state.clear_status()?;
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
        // The binary and who installed the agent stay what they were.
        service: existing.as_ref().and_then(|config| config.service.clone()),
        managed_by: existing
            .as_ref()
            .and_then(|config| config.managed_by.clone()),
        version: existing.and_then(|config| config.version),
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
    let _lock = options.state.lock()?;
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

/// `install`: enroll, put the binary in place and (re)start the service; nothing at all when the installed agent
/// already is what it would make (`unchanged`).
fn install(options: &Options) -> Result<(), String> {
    let state = &options.state;
    let _lock = state.lock()?;
    let existing = state.agent()?;
    // Enrolling anew (a code, the device flow) is the person's own choice.
    if let Some(manager) = &options.managed_by
        && !options.take_over
        && let Some(kept) = kept(options)?
    {
        let recorded = kept.managed_by.as_deref();
        if recorded != Some(manager.as_str()) {
            return Err(format!(
                "the agent is managed by {}: pass --take-over to manage it as {manager}",
                recorded.unwrap_or("nobody")
            ));
        }
    }
    let setup = setup(options, existing.as_ref())?;
    if let Some(config) = unchanged(options, &setup)? {
        return install_nothing(options, config);
    }
    let previous = existing.as_ref().and_then(|config| config.service.clone());
    // Stopped before enrolling, so it cannot write its old grant over the new one, and before the binary is replaced
    // (on Windows a running binary cannot be).
    let stopped = service::stop_agent(state, previous.as_ref());
    let mut config = match enroll(options) {
        Ok(config) => config,
        Err(error) => {
            // The machine keeps running as it was.
            if let Some(record) = &previous {
                service::restart(state, record);
            }
            return Err(error);
        }
    };
    let binary = copy_binary(state, config.version.as_deref(), options.force)?;
    // A kept binary without a recorded version is this one, run from its installed place.
    if binary == Binary::Replaced || config.version.is_none() {
        config.version = Some(crate::VERSION.into());
    }
    if options.managed_by.is_some() {
        config.managed_by = options.managed_by.clone();
    }
    let mut installed = match &setup {
        Setup::Skipped => {
            // An app's service runs whenever the app is registered, which is always.
            if config.managed_by.as_deref().is_some_and(is_app) {
                config.managed_by = None;
            }
            let installed = service::Installed {
                record: state::ServiceRecord {
                    kind: service::NONE.into(),
                    name: "pi-env".into(),
                },
                notes: service::skipped_notes(state),
                linger: None,
            };
            recorded(state, &mut config, installed)?
        }
        Setup::Own { name } => {
            let installed = service::install(state, Some(name))?;
            recorded(state, &mut config, installed)?
        }
        #[cfg(target_os = "macos")]
        Setup::App { label } => {
            let manager = existing.and_then(|config| config.managed_by);
            install_app(state, &mut config, manager, previous.as_ref(), label)?
        }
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
    let mut line = enrollment_json(&config, Some(&installed.record.kind));
    line["notes"] = json!(installed.notes);
    line["linger"] = json!(installed.linger);
    line["changed"] = json!(true);
    line["binary"] = json!(binary.text());
    println!("{line}");
    Ok(())
}

/// Record the service `install` set up in `agent.json`.
fn recorded(
    state: &State,
    config: &mut AgentConfig,
    installed: service::Installed,
) -> Result<service::Installed, String> {
    config.service = Some(installed.record.clone());
    state.write_agent(config)?;
    Ok(installed)
}

/// Record the app's service and start it. When that fails, `agent.json` names the previous manager and service again,
/// and that service runs again.
#[cfg(target_os = "macos")]
fn install_app(
    state: &State,
    config: &mut AgentConfig,
    previous_manager: Option<String>,
    previous: Option<&state::ServiceRecord>,
    label: &str,
) -> Result<service::Installed, String> {
    let restore = |config: &mut AgentConfig, error: String| {
        config.managed_by = previous_manager.clone();
        config.service = previous.cloned();
        let _ = state.write_agent(config);
        if let Some(record) = previous {
            service::restart(state, record);
        }
        Err(error)
    };
    if let Some(own) =
        previous.filter(|record| record.kind != service::NONE && record.kind != service::APP)
    {
        // Else launchd would start a second agent from pi-env's own service.
        let removed = service::uninstall(state, own);
        if let Err(error) = removed {
            return restore(config, error);
        }
        if service::status(state, own) != "not_installed" {
            return restore(
                config,
                format!("could not unload pi-env's own service {}", own.name),
            );
        }
    }
    config.service = Some(state::ServiceRecord {
        kind: service::APP.into(),
        name: label.into(),
    });
    // Before the start: the agent exits unless agent.json names its manager.
    state.write_agent(config)?;
    match service::start_app(label) {
        Ok(installed) => Ok(installed),
        Err(error) => restore(config, error),
    }
}

/// Whether `manager` is an app (`app:<id>`).
fn is_app(manager: &str) -> bool {
    manager.starts_with("app:")
}

/// The service `install` sets up.
enum Setup {
    Skipped,
    Own {
        name: String,
    },
    #[cfg(target_os = "macos")]
    App {
        label: String,
    },
}

/// An app's service when the manager is `app:<id>` (macOS only), else pi-env's own.
fn setup(options: &Options, existing: Option<&AgentConfig>) -> Result<Setup, String> {
    if options.no_service {
        if let Some(app) = options
            .managed_by
            .as_deref()
            .filter(|manager| is_app(manager))
        {
            return Err(format!("{app} runs the agent's service: drop --no-service"));
        }
        return Ok(Setup::Skipped);
    }
    let recorded = existing.and_then(|config| config.managed_by.as_deref());
    let manager = options.managed_by.as_deref().or(recorded);
    let Some(app) = manager.filter(|manager| is_app(manager)) else {
        let name = options
            .service_name
            .as_deref()
            .unwrap_or(service::default_name());
        return Ok(Setup::Own { name: name.into() });
    };
    #[cfg(not(target_os = "macos"))]
    return Err(format!(
        "the agent is managed by {app}: apps run the agent's service on macOS only"
    ));
    #[cfg(target_os = "macos")]
    {
        // Another app's label is never this app's.
        let label = existing
            .filter(|_| recorded == Some(app))
            .and_then(|config| config.service.as_ref())
            .filter(|record| record.kind == service::APP)
            .map(|record| record.name.clone());
        match options.service_name.clone().or(label) {
            Some(label) => Ok(Setup::App { label }),
            None => Err(format!(
                "the agent is managed by {app}: --service-name must name the launchd label of the app's service"
            )),
        }
    }
}

/// The installed agent when `install` would change nothing: no `--force`, the enrollment is kept (`kept`), the binary
/// too, the name is the same, and the service it would install (same kind and name) runs. Running an installer again
/// then leaves the agent and its sessions alone.
fn unchanged(options: &Options, setup: &Setup) -> Result<Option<AgentConfig>, String> {
    let state = &options.state;
    let Some(config) = kept(options)? else {
        return Ok(None);
    };
    let same_name = options.name.is_none() || options.name == config.name;
    let same_service = config.service.as_ref().is_some_and(|record| {
        let same = match setup {
            Setup::Skipped => record.kind == service::NONE,
            Setup::Own { name } => {
                record.kind != service::NONE && record.kind != service::APP && record.name == *name
            }
            #[cfg(target_os = "macos")]
            Setup::App { label } => record.kind == service::APP && record.name == *label,
        };
        same && service::status(state, record) == "running"
    });
    let same = !options.force
        && same_name
        && same_service
        && !replaces_binary(state, config.version.as_deref(), false);
    Ok(same.then_some(config))
}

/// `install` when nothing changes: only a new `--managed-by` is recorded, which needs no restart.
fn install_nothing(options: &Options, mut config: AgentConfig) -> Result<(), String> {
    if options.managed_by.is_some() && options.managed_by != config.managed_by {
        config.managed_by = options.managed_by.clone();
        options.state.write_agent(&config)?;
    }
    let kind = config.service.as_ref().map(|record| record.kind.as_str());
    let mut line = enrollment_json(&config, kind);
    line["notes"] = json!([]);
    line["linger"] = Value::Null;
    line["changed"] = json!(false);
    line["binary"] = json!(Binary::Kept.text());
    println!("{line}");
    Ok(())
}

/// What `install` did with the binary at `<data>/bin/pi-env`.
#[derive(Clone, Copy, Debug, PartialEq)]
enum Binary {
    Replaced,
    Kept,
}

impl Binary {
    fn text(self) -> &'static str {
        match self {
            Binary::Replaced => "replaced",
            Binary::Kept => "kept",
        }
    }
}

/// Whether `install` replaces the installed binary, whose version is `installed`: when there is none or its version is
/// unknown, when this one is newer, or with `force`. Never with an older or the same version, so two pi-envs on one
/// machine (an app and a checkout, say) do not keep replacing each other's binary; and never by itself.
fn replaces_binary(state: &State, installed: Option<&str>, force: bool) -> bool {
    let target = state.binary();
    let source = match std::env::current_exe() {
        Ok(source) => source,
        // `copy_binary` reports it.
        Err(_) => return true,
    };
    if same_file(&source, &target) {
        return false;
    }
    match installed {
        _ if force || !target.exists() => true,
        Some(installed) => newer(crate::VERSION, installed),
        None => true,
    }
}

fn same_file(a: &std::path::Path, b: &std::path::Path) -> bool {
    match (a.canonicalize(), b.canonicalize()) {
        (Ok(a), Ok(b)) => a == b,
        _ => false,
    }
}

/// Whether version `a` is newer than `b`. The release (`1.10.0`) compares as dotted numbers, a part that is no number
/// counting as 0; of one release, a build of CI's (`1.10.0-build.202612181130`, build.rs), made from the commits after
/// it, is newer than the release, and of two builds the later one. Any other suffix (from a `-` or `+` on) is ignored.
fn newer(a: &str, b: &str) -> bool {
    let (a, b) = (ordered(a), ordered(b));
    for index in 0..a.0.len().max(b.0.len()) {
        let (x, y) = (
            a.0.get(index).copied().unwrap_or(0),
            b.0.get(index).copied().unwrap_or(0),
        );
        if x != y {
            return x > y;
        }
    }
    a.1 > b.1
}

/// A version as `newer` orders it: its release's numbers, then its build (`0` for the release itself).
fn ordered(version: &str) -> (Vec<u64>, u64) {
    let mut parts = version.splitn(2, ['-', '+']);
    let core = parts.next().unwrap_or_default();
    let build = parts
        .next()
        .and_then(|suffix| suffix.strip_prefix("build."))
        .and_then(|build| build.parse().ok())
        .unwrap_or(0);
    let numbers = core
        .split('.')
        .map(|part| part.trim().parse().unwrap_or(0))
        .collect();
    (numbers, build)
}

/// Copy the running binary to `<state>/bin/pi-env` when `replaces_binary` says so, through a new file: a running
/// binary is never written over.
fn copy_binary(state: &State, installed: Option<&str>, force: bool) -> Result<Binary, String> {
    if !replaces_binary(state, installed, force) {
        return Ok(Binary::Kept);
    }
    let source =
        std::env::current_exe().map_err(|error| format!("finding this binary: {error}"))?;
    let target = state.binary();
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
    })?;
    Ok(Binary::Replaced)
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
        "principalId": config.as_ref().map(|config| &config.principal_id),
        "gateway": config.as_ref().map(|config| &config.gateway),
        "name": config.as_ref().and_then(|config| config.name.as_ref()),
        "publicOrigin": config.as_ref().and_then(|config| config.public_origin.as_ref()),
        "service": service,
        "relay": state.status().filter(|relay| {
            config.as_ref().is_some_and(|config| relay["serverId"] == config.server_id.as_str())
        }),
        "managedBy": config.as_ref().and_then(|config| config.managed_by.as_ref()),
        "version": config.as_ref().and_then(|config| config.version.as_ref()),
    })
}

/// `uninstall`: unregister the machine at Radius (unless `--keep-registration`), then stop and remove the service
/// and (unless `--keep-state`) the directories. When the gateway cannot unregister it, nothing is removed unless
/// `--force`.
fn uninstall(options: &Options) -> Result<(), String> {
    let state = &options.state;
    let _lock = state.lock()?;
    let config = state.agent()?;
    let record = config.as_ref().and_then(|config| config.service.clone());
    // Stopped first, so the agent cannot refresh the token while it is revoked.
    service::stop_agent(state, record.as_ref());
    let unregistered = match unregister(options, config.as_ref()) {
        Ok(unregistered) => unregistered,
        Err(error) if options.force => {
            eprintln!(
                "Could not unregister this machine ({error}); it stays listed at Radius: remove it in Radius's Machines view."
            );
            false
        }
        Err(error) => {
            // The machine keeps running as it was.
            if let Some(record) = &record {
                service::restart(state, record);
            }
            return Err(format!(
                "could not unregister this machine ({error}). Nothing was removed; \
                 pass --force to uninstall anyway (the machine then stays listed at Radius)"
            ));
        }
    };
    if let Some(record) = &record {
        service::uninstall(state, record)?;
    }
    if options.keep_state {
        // An app's service runs whenever the app is registered, which is always.
        if let Some(mut config) =
            config.filter(|config| config.managed_by.as_deref().is_some_and(is_app))
        {
            config.managed_by = None;
            state.write_agent(&config)?;
        }
    } else {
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
        json!({
            "uninstalled": true,
            "stateRemoved": !options.keep_state,
            "unregistered": unregistered,
        })
    );
    Ok(())
}

/// Revoke the machine's grant, which removes its registration at Radius; whether it did (`false` with
/// `--keep-registration` or without an enrollment with credentials).
fn unregister(options: &Options, config: Option<&AgentConfig>) -> Result<bool, String> {
    let Some(config) = config.filter(|_| !options.keep_registration) else {
        return Ok(false);
    };
    let Some(credentials) = options.state.credentials()? else {
        return Ok(false);
    };
    oauth::revoke(&Origin::parse(&config.gateway)?, &credentials.refresh_token)?;
    Ok(true)
}

fn run_agent(options: &Options) -> Result<(), String> {
    let state = options.state.clone();
    // First, so that a stop while the agent starts is a successful exit too (an app's launchd job restarts only after
    // a failed one).
    let started = Arc::new(OnceLock::<Arc<Agent>>::new());
    {
        let started = started.clone();
        crate::sys::on_exit_signal(move |signal| match started.get() {
            // Stopping the agent (the service manager's SIGTERM) leaves no command of any session running.
            Some(agent) => relay::exit(agent, &format!("signal {signal}"), 0),
            None => std::process::exit(0),
        });
    }
    let config = state.agent()?;
    if let Some(manager) = &options.managed_by
        && let Some(why) = other_manager(manager, config.as_ref())
    {
        // A former manager's service may still run after a take-over; exit 0 so it isn't restarted.
        log::open(state.state_dir.join("agent.log"));
        log::line(&format!("not starting for {manager}: {why}"));
        return Ok(());
    }
    // Before the agent's threads start: changing the environment is not thread-safe (the signal thread reads none).
    #[cfg(unix)]
    let login = login_env::adopt();
    let config = config.ok_or("not enrolled: run pi-env install or pi-env enroll first")?;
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
    let _ = started.set(agent.clone());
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

/// Why the agent doesn't run for `manager`, if it doesn't.
fn other_manager(manager: &str, config: Option<&AgentConfig>) -> Option<String> {
    let Some(config) = config else {
        return Some("not enrolled".into());
    };
    match config.managed_by.as_deref() {
        Some(recorded) if recorded == manager => None,
        Some(recorded) => Some(format!("the agent is managed by {recorded}")),
        None => Some("the agent is managed by nobody (installed by hand)".into()),
    }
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compares_versions_as_dotted_numbers() {
        assert!(newer("1.10.0", "1.9.9"));
        assert!(newer("2.0", "1.99.99"));
        assert!(newer("1.10.1", "1.10"));
        assert!(!newer("1.10.0", "1.10.0"));
        assert!(!newer("1.10", "1.10.0"));
        assert!(!newer("1.9.0", "1.10.0"));
        assert!(!newer("1.10.0-dev.3", "1.10.0"));
        assert!(!newer("1.10.0", "1.10.0+build.7"));
        assert!(newer("1.10.0", "garbage"));
    }

    #[test]
    fn orders_ci_builds_after_their_release_and_by_their_time() {
        assert!(newer("1.10.0-build.202612181130", "1.10.0"));
        assert!(!newer("1.10.0", "1.10.0-build.202612181130"));
        assert!(newer(
            "1.10.0-build.202612190800",
            "1.10.0-build.202612181130"
        ));
        assert!(!newer(
            "1.10.0-build.202612181130",
            "1.10.0-build.202612181130"
        ));
        assert!(newer("1.11.0", "1.10.0-build.202612181130"));
        assert!(!newer("1.10.0-build.202612181130", "1.11.0"));
    }
}
