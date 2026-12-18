//! The pseudo-terminal on Windows: a pseudo-console of the bundled console host (`conpty.rs`), the program started
//! attached to it in a job of its own (`sys::spawn_in_console`), and its input and output as overlapped pipes.

use super::conpty::{ConsoleHost, console_host};
use super::{Foreground, PtyRequest, Started};
use crate::errors::Failure;
use crate::profiles;
use crate::sys::{self, Flow, Launch, PipeWriter};
use serde_json::Value;
use std::io;
use windows_sys::Win32::System::Console::HPCON;

/// The pseudo-console, closed when dropped.
pub struct Pty {
    console: HPCON,
    host: &'static ConsoleHost,
}

/// Start the request's program attached to a new pseudo-console of its size.
pub fn spawn(request: &PtyRequest) -> Result<Started, Failure> {
    let host = console_host()?;
    let start = program(request)?;
    let failed = |error: io::Error| Failure::new("spawn_error", error.to_string());
    let (input, console_input) = sys::pipe(Flow::ToChild).map_err(failed)?;
    let input = PipeWriter::new(input).map_err(failed)?;
    let (output, console_output) = sys::pipe(Flow::FromChild).map_err(failed)?;
    let console = host
        .create(request.cols, request.rows, &console_input, &console_output)
        .map_err(failed)?;
    // The console host has its own copies; ours would keep the output open after it ended.
    drop((console_input, console_output));
    let pty = Pty { console, host };
    let mut env = request.env.clone();
    for (name, value) in start.env {
        env.insert((*name).into(), Value::String((*value).into()));
    }
    let launch = Launch {
        cwd: &request.cwd,
        env: &env,
        inherit_env: request.inherit_env,
        verbatim: None,
    };
    let (child, group) =
        sys::spawn_in_console(&start.program, &start.args, &launch, console).map_err(failed)?;
    host.release(console).map_err(failed)?;
    Ok(Started {
        pty,
        reader: output,
        writer: input,
        child,
        group,
    })
}

impl Pty {
    /// Change the console's size; the program sees a buffer size event, or `SIGWINCH` under a POSIX layer.
    pub fn resize(&self, cols: u16, rows: u16) -> Result<(), Failure> {
        self.host
            .resize(self.console, cols, rows)
            .map_err(|error| Failure::io(&error, "resize", "pty"))
    }

    /// Always unknown: Windows has no process groups, so nothing tells whether a job is in front of the shell. A later
    /// version may guess from the processes in the program's job (the newest one attached to the console that is not
    /// the shell).
    pub fn foreground(&self) -> Result<Foreground, Failure> {
        Ok(Foreground::Unknown)
    }
}

impl Drop for Pty {
    fn drop(&mut self) {
        self.host.close(self.console);
    }
}

/// The program, its arguments and the variables added for it: `argv`, found as an `exec` argv command is, or the
/// profile's (else the default profile's) shell, started as `profiles::interactive` says.
fn program(request: &PtyRequest) -> Result<profiles::Start, Failure> {
    if let Some(argv) = &request.argv {
        return Ok(profiles::Start {
            program: sys::resolve_program(&argv[0], &request.cwd, &request.env)?,
            args: argv[1..].to_vec(),
            arg0: None,
            env: &[],
        });
    }
    Ok(match &request.profile {
        Some(profile) => profiles::interactive(profile),
        None => profiles::interactive(&profiles::default_interactive(&request.env)),
    })
}
